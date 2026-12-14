"""Local segmentation and repair of printed captions on photographic scans."""

from base64 import b64encode
from dataclasses import dataclass
import math

import cv2 as cv
import numpy as np
import pymupdf as fitz


@dataclass
class Caption:
    box: tuple
    rgb: tuple
    strokes: np.ndarray
    text: str = ""


def _thumbnail(image, side):
    scale = min(1, side / max(image.size))
    if scale < 1:
        image = image.resize((max(1, round(image.width * scale)), max(1, round(image.height * scale))))
    return np.asarray(image)


def textured(image):
    """Distinguish photos from single colors and smoothly shaded paper."""
    rgb = _thumbnail(image, 640)
    gray = cv.cvtColor(rgb, cv.COLOR_RGB2GRAY)
    delta = cv.absdiff(gray, cv.blur(gray, (7, 7)))
    midtones = (gray > 24) & (gray < 232)
    return np.mean(midtones) > .19 and np.mean((delta > 5) & midtones) > .045


def _inks(rgb):
    """Look for shades repeated on the inside of high-contrast strokes."""
    gray = cv.cvtColor(rgb, cv.COLOR_RGB2GRAY)
    span = cv.morphologyEx(gray, cv.MORPH_GRADIENT, np.ones((3, 3), np.uint8))
    kernel = np.ones((31, 31), np.uint8)
    peak = cv.max(cv.subtract(gray, cv.erode(gray, kernel)), cv.subtract(cv.dilate(gray, kernel), gray))
    samples = rgb[(span <= 9) & (peak > 40)]
    if not len(samples):
        return []
    bins = (samples >> 4).astype(np.int32) @ np.array([256, 16, 1], np.int32)
    counts = np.bincount(bins, minlength=4096)
    # A nearby light wall or dark wood can outnumber pure black/white ink in
    # a histogram bin. Test the endpoints separately when they are present.
    colors = [np.full(3, n, np.int32) for n in (0, 255)
              if np.count_nonzero(np.max(np.abs(samples.astype(np.int16) - n), axis=1) < 3) >= 50]
    for index in np.argsort(-counts)[:16]:
        if counts[index] < 50 or len(colors) == 6:
            break
        cluster = samples[bins == index]
        color = np.median(cluster, axis=0).astype(np.int32)
        # Text ink tends to form a narrow peak even over a textured background.
        if np.mean(np.max(np.abs(cluster - color), axis=1) <= 4) < .37:
            continue
        if not any(np.max(np.abs(c - color)) < 18 for c in colors):
            colors.append(color)
    return colors


def _groups(stats):
    """Group components on a common baseline, excluding isolated photo details."""
    x, y, w, h, area = stats.T
    valid = ((h >= 7) & (w >= 2) & (w <= h * 1.65) & (h <= w * 7.5) &
             (area >= 12) & (area >= .13 * w * h) & ((area < .95 * w * h) | (w < .5 * h)))
    valid[0] = False
    indices = np.flatnonzero(valid)
    if len(indices) > 1800:
        indices = indices[np.argsort(-area[indices])[:1800]]
    groups, active = [], []
    for i in indices[np.argsort(x[indices])]:
        match, best = None, 3
        # A group more than three glyph heights to the left cannot qualify.
        active = [g for g in active if x[i] <= x[g[-1]] + w[g[-1]] + 3.1 * h[g[-1]]]
        for group in active:
            j = group[-1]
            size = max(h[i], h[j])
            gap = (x[i] - x[j] - w[j]) / size
            baseline = abs(y[i] + h[i] - y[j] - h[j]) / size
            if -.18 <= gap <= 1.48 and baseline < .32 and min(h[i], h[j]) > size * .49:
                score = abs(gap) + 2 * baseline
                if score < best:
                    match, best = group, score
        if match is None:
            groups.append([i])
            active.append(groups[-1])
        else:
            match.append(i)
    return [g for g in groups if len(g) >= 3]


def _runs(rgb, color):
    limit = 5 if max(color) <= 4 or min(color) >= 251 else 11
    mask = cv.inRange(rgb, color - limit, color + limit)
    # Digital lettering can have a precise color. Prefer that peak if it is
    # strong enough to prevent nearby walls and shadows joining the strokes.
    exact = cv.inRange(rgb, color, color)
    ratio = cv.countNonZero(exact) / max(1, cv.countNonZero(mask))
    if ratio >= .18:
        yield from _components(rgb, color, exact)
    if ratio < .58:
        yield from _components(rgb, color, mask)


def _components(rgb, color, mask):
    mask = cv.medianBlur(mask, 3)
    _, labels, stats, _ = cv.connectedComponentsWithStats(mask, 8)
    for group in _groups(stats):
        x, y, w, h, area = stats[group].T
        if np.median(area / (w * h)) > .85:
            continue
        size = float(np.median(h))
        if np.max(x[1:] - x[:-1] - w[:-1]) > 1.2 * size:
            continue
        left, right = int(min(x)), int(max(x + w))
        top, bottom = max(0, int(min(y) - .44 * size)), int(max(y + h))
        patch = labels[top:bottom, left:right]
        # A detached dot or accent above a glyph belongs to this caption.
        extra = np.unique(patch[:max(1, int(.49 * size))])
        extra = extra[(stats[extra, 3] < .39 * size) & (stats[extra, 2] < .48 * size) &
                      (stats[extra, 4] > .003 * size**2)]
        strokes = np.isin(patch, [*group, *extra]).astype(np.uint8) * 255
        _, inset, _, height = cv.boundingRect(strokes)
        top += inset
        if right - left < .95 * height or height > 260:
            continue
        selected = strokes[inset:inset + height]
        pixels = rgb[top:top + height, left:right][selected != 0]
        if np.mean(np.max(np.abs(pixels - color), axis=1) <= 4) < .39:
            continue
        yield Caption((left, top, right, top + height), tuple(map(int, color)), selected.copy())


def _read(captions, lang, models):
    """Recognize the isolated runs together, on white with margins for Tesseract."""
    if not captions:
        return
    stride = 96
    sizes = [(min(1940, round(58 * c.strokes.shape[1] / c.strokes.shape[0])), 58) for c in captions]
    width = max(w for w, _ in sizes) + 48
    montage = np.full((len(captions) * stride, width), 255, np.uint8)
    for i, (candidate, (w, h)) in enumerate(zip(captions, sizes)):
        y = i * stride + 19
        montage[y:y+h, 24:24+w] = 255 - cv.resize(candidate.strokes, (w, h), interpolation=cv.INTER_AREA)
    pix = fitz.Pixmap(fitz.csRGB, width, len(montage), cv.cvtColor(montage, cv.COLOR_GRAY2RGB).tobytes(), False)
    pix.set_dpi(252, 252)
    data = pix.pdfocr_tobytes(compress=False, language=lang, tessdata=str(models))
    with fitz.open("pdf", data) as doc:
        page = doc[0]
        for _, y0, _, y1, text, *_ in page.get_text("words"):
            i = int((y0 + y1) * len(captions) / (2 * page.rect.height))
            if 0 <= i < len(captions):
                captions[i].text = (captions[i].text + " " + text).strip()


def candidates(image, lang, models):
    rgb = _thumbnail(image, 1900)
    choices = []
    for ink in _inks(rgb):
        choices.extend(_runs(rgb, ink))
    choices.sort(key=lambda c: cv.countNonZero(c.strokes), reverse=True)
    choices = choices[:40]
    for start in range(0, len(choices), 16):
        _read(choices[start:start + 16], lang, models)
    for c in choices:
        letters = sum(ch.isalnum() for ch in c.text)
        if letters < 3 or letters < len(c.text) * .6:
            continue
        w, h = c.strokes.shape[1], c.strokes.shape[0]
        if (not (.4 if letters == 3 else .14) < w / (letters * h) < 1.75 or
                cv.countNonZero(c.strokes) / c.strokes.size < (.16 if letters <= 5 else .115)):
            continue
        c.box = tuple(round(n * factor) for n, factor in zip(
            c.box, (image.width / rgb.shape[1], image.height / rgb.shape[0]) * 2))
        yield c


def restore(image, caption):
    """Encode a local colour repair and a separate soft mask for the PDF."""
    x0, y0, x1, y1 = caption.box
    pad = max(16, min(40, round((y1 - y0) * .24)))
    left, top = max(0, x0 - pad), max(0, y0 - pad)
    right, bottom = min(image.width, x1 + pad), min(image.height, y1 + pad)
    if (right - left) * (bottom - top) > 1_600_000:
        return None
    src = np.asarray(image.crop((left, top, right, bottom)))
    mask = np.zeros(src.shape[:2], np.uint8)
    mask[y0-top:y1-top, x0-left:x1-left] = cv.resize(
        caption.strokes, (x1 - x0, y1 - y0), interpolation=cv.INTER_NEAREST)
    grow = min(5, max(2, math.ceil((y1 - y0) * .032)))
    mask = cv.dilate(mask, cv.getStructuringElement(cv.MORPH_ELLIPSE, (2 * grow + 1,) * 2))
    repair = cv.inpaint(src, mask, 3, cv.INPAINT_TELEA)
    # PDF readers may downsample the underlying photo, RGB patch and alpha
    # independently. Preserve real background colours beyond the strokes and
    # blend farther out, where the photo and repair are already identical.
    alpha = cv.dilate(mask, cv.getStructuringElement(cv.MORPH_ELLIPSE, (17, 17)))
    alpha = cv.GaussianBlur(alpha, (9, 9), 1.7)
    options = [cv.IMWRITE_PNG_COMPRESSION, 4]
    ok, png = cv.imencode(".png", cv.cvtColor(repair, cv.COLOR_RGB2BGR), options)
    ok_alpha, matte = cv.imencode(".png", alpha, options)
    if ok and ok_alpha:
        return ((left, top, right, bottom), b64encode(png).decode("ascii"),
                b64encode(matte).decode("ascii"))
    return None
