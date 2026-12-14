"""OCR for images of pages. Masks are visual edits, never secure redactions."""

from base64 import b64decode, b64encode
from functools import lru_cache
import math
from pathlib import Path
from statistics import median

import pymupdf as fitz
from PIL import Image, ImageChops, ImageFilter, ImageStat

import motor
import photo_ocr
from tables_pdf import clean_scan


_MODELS = Path(__file__).resolve().parent / "assets" / "ocr"
_LEADING = 1.15
_EDGE_WIDTH = 128
_EDGE_HEIGHT = 64
_MAX_CORRECTIONS = 6 * 1024 * 1024


def _paper_edges(image, box):
    """Sample clean pixels along the four edges of the padded word rectangle."""
    x0, y0, x1, y1 = box
    width = min(_EDGE_WIDTH, max(3, math.ceil(box.width / 3)))
    height = min(_EDGE_HEIGHT, max(3, math.ceil(box.height / 3)))

    def strip(x, y, w, h, size):
        # Avoid crossing into ink. Only use the outermost pixel inside the
        # padded word and one additional pixel just outside, where available.
        area = (max(0, x), max(0, y), min(image.width, x + w), min(image.height, y + h))
        band = image.crop(area).resize(size, Image.Resampling.BOX)
        return band.filter(ImageFilter.MedianFilter(3)).tobytes()

    data = b"".join((
        strip(x0, y0 - 1, box.width, 2, (width, 1)),
        strip(x0, y1 - 1, box.width, 2, (width, 1)),
        strip(x0 - 1, y0, 2, box.height, (1, height)),
        strip(x1 - 1, y0, 2, box.height, (1, height)),
    ))
    channels = [sorted(data[k::3]) for k in range(3)]
    mid = len(channels[0]) // 2
    trim = len(channels[0]) // 20
    paper = tuple(c[mid] for c in channels)
    if all(c[-1 - trim] - c[trim] <= 3 for c in channels):
        return paper, None
    # Store the contour only, never a full crop of the underlying scan.
    return paper, (width, height, b64encode(data).decode("ascii"))


@lru_cache(maxsize=48)
def _edge_weights(width, height):
    """Top/bottom dominate near those edges, left/right near the sides."""
    def weights(n):
        return bytes(round(255 * i / (n - 1)) for i in range(n))

    size = (width, height)
    across = Image.frombytes("L", (width, 1), weights(width)).resize(size)
    down = Image.frombytes("L", (1, height), weights(height)).resize(size)
    dx = [min(i, width - 1 - i) for i in range(width)]
    dy = [min(i, height - 1 - i) for i in range(height)]
    data = bytes(round(255 * x / (x + y)) if x + y else 128 for y in dy for x in dx)
    return across, down, Image.frombytes("L", size, data)


def _paper_patch(edges):
    """Interpolate both pairs of opposite edges, keeping all four sides continuous."""
    width, height, data = edges
    if not (3 <= width <= _EDGE_WIDTH and 3 <= height <= _EDGE_HEIGHT):
        raise ValueError("Muestras de fondo fuera de rango.")
    raw = b64decode(data, validate=True)
    size = (width, height)
    top = Image.frombytes("RGB", (width, 1), raw[:3*width])
    bottom = Image.frombytes("RGB", (width, 1), raw[3*width:6*width])
    left = Image.frombytes("RGB", (1, height), raw[6*width:6*width+3*height])
    right = Image.frombytes("RGB", (1, height), raw[6*width+3*height:])
    across, down, mix = _edge_weights(width, height)
    vertical = Image.composite(bottom.resize(size), top.resize(size), down)
    horizontal = Image.composite(right.resize(size), left.resize(size), across)
    return Image.composite(vertical, horizontal, mix)


def _colors(image, rect, scale):
    """Estimate paper and ink for one word, allowing light-on-dark scans."""
    box = (rect * scale).irect & fitz.IRect(0, 0, *image.size)
    patch = image.resize((min(box.width, 140), min(box.height, 60)),
                         Image.Resampling.NEAREST, box=tuple(box))
    paper, edges = _paper_edges(image, box)
    contrast = ImageChops.difference(patch, Image.new("RGB", patch.size, paper)).convert("L")
    threshold = max(18, int(contrast.getextrema()[1] * .72))
    ink_mask = contrast.point(lambda n: 255 if n >= threshold else 0)
    ink = ImageStat.Stat(patch, ink_mask).median if ink_mask.getbbox() else [0, 0, 0]
    return paper, ink, edges


def _line(words, index, font, bounds, image, scale):
    text = " ".join(word for _, word in words)
    area = fitz.Rect()
    masks, inks, backgrounds = [], [], {}
    for rect, _ in words:
        area |= rect
        # Tesseract estimates ink bounds to within a few pixels. Include the
        # antialias fringe but preserve spaces and unrelated parts of the scan.
        pad = min(1.5, max(.75, rect.height * .085))
        box = (rect + (-pad, -pad, pad, pad)) & bounds
        paper, ink, edges = _colors(image, box, scale)
        if edges:
            backgrounds[str(len(masks))] = edges
        masks.append((tuple(box), paper))
        inks.append(ink)
    color = "#%02x%02x%02x" % tuple(int(median(c)) for c in zip(*inks))

    # The invisible OCR PDF uses GlyphLessFont. Infer a close Arial size and
    # baseline from the visible bounds instead of copying its synthetic metrics.
    glyphs = [font.glyph_bbox(ord(c)) for c in set(text) if not c.isspace()]
    top = max(g.y1 for g in glyphs)
    bottom = min(g.y0 for g in glyphs)
    metric_h = max(.45, top - bottom)
    size_by_height = area.height / metric_h
    left = font.glyph_bbox(ord(text[0])).x0
    right = font.glyph_advance(ord(text[-1])) - font.glyph_bbox(ord(text[-1])).x1
    width = font.text_length(text, fontsize=1)
    size_by_width = area.width / max(.1, width - left - right)
    size = max(2, min(size_by_height * 1.15, max(size_by_height * .85, size_by_width)))
    x = max(0, area.x0 - size * left)
    baseline = (area.y0 + area.y1 + (top + bottom) * size) / 2
    y = max(0, baseline - size * (_LEADING / 2 + .35))
    w = min(bounds.width - x, max(area.width, width * size) + .35 * size)
    return {
        "id": f"ocr-{index}", "ocr": True, "text": text,
        "x": round(x, 3), "y": round(y, 3),
        "w": round(w, 3), "h": round(size * _LEADING, 3),
        "font": "Arial", "size": round(size, 3), "bold": False, "italic": False,
        "underline": False, "strike": False, "color": color, "align": "left",
        "lineHeight": _LEADING, "originalFont": "OCR", "_masks": masks,
        "_backgrounds": backgrounds,
    }


def _overlap(a, b):
    return (a & b).get_area() > .25 * min(a.get_area(), b.get_area())


def _on_paper(line):
    """Keep ordinary paragraphs around photographs, dropping OCR noise on textures."""
    letters = sum(c.isalnum() for c in line["text"])
    # Window frames, foliage and reflections tend to produce tiny, isolated
    # alphabetic fragments. Only filter the ordinary OCR fallback on photos.
    # Short numeric labels in a list or table should remain available.
    if not letters or (len(line["_masks"]) == 1 and letters <= 3 and line["size"] < 7
                       and not any(c.isdigit() for c in line["text"])):
        return False
    if line["_backgrounds"]:
        ink = bytes.fromhex(line["color"][1:])
        contrast = median(max(abs(c - d) for c, d in zip(ink, bg)) for _, bg in line["_masks"])
        density = sum(fitz.Rect(box).width / fitz.Rect(box).height for box, _ in line["_masks"])
        if letters < 3 or contrast < 45 or not .16 < density / letters < 1.6:
            return False
    noisy = 0
    for _, _, encoded in line["_backgrounds"].values():
        edges = b64decode(encoded)
        channels = (sorted(edges[i::3]) for i in range(3))
        if any(c[-1 - len(c) // 10] - c[len(c) // 10] > 40 for c in channels):
            noisy += 1
    return noisy < .5 * len(line["_masks"])


def _photo_lines(lines, lang, font, bounds, image, scale):
    enhanced, accepted = [], []
    budget = _MAX_CORRECTIONS
    for caption in photo_ocr.candidates(image, lang, _MODELS):
        box = fitz.Rect(caption.box) * ~scale
        if any(_overlap(box, other) for other in accepted):
            continue
        patch = photo_ocr.restore(image, caption)
        if not patch or len(patch[1]) + len(patch[2]) > budget:
            continue
        budget -= len(patch[1]) + len(patch[2])
        line = _line([(box, caption.text)], len(enhanced), font, bounds, image, scale)
        line.update(backgroundMode="foto", color="#%02x%02x%02x" % caption.rgb,
                    bold=bool(caption.strokes.mean() > 75),
                    _repair=(tuple(fitz.Rect(patch[0]) * ~scale), patch[1], patch[2]))
        enhanced.append(line)
        accepted.append(box)
    for line in lines:
        if _on_paper(line) and not any(_overlap(fitz.Rect(mask), box)
                                       for mask, _ in line["_masks"] for box in accepted):
            enhanced.append(line)
    enhanced.sort(key=lambda line: (line["y"], line["x"]))
    for i, line in enumerate(enhanced):
        line["id"] = f"ocr-{i}"
    return enhanced


def mixed_scan(page, blocks, originals):
    """In a hybrid PDF, keep only raster words clear of existing PDF text."""
    images = [fitz.Rect(img["bbox"]) * motor._rotation(page) for img in page.get_image_info()]
    existing = []
    for item in originals:
        x, y = item["x"], item["y"]
        area = fitz.Rect(0, 0, item["w"], item["h"]) * fitz.Matrix(item.get("angle", 0))
        existing.append(area + (x, y, x, y))
    def valid(line):
        for box, _ in line["_masks"]:
            word = fitz.Rect(box)
            if not any((word & rect).get_area() > .7 * word.get_area() for rect in images):
                return False
            if any(word.intersects(rect) for rect in existing):
                return False
        return True
    return [b for b in blocks if valid(b)]


def recognize(page, lang="spa+eng", mode="auto"):
    """Return editable scan lines in displayed PDF points, including /Rotate."""
    if lang not in {"spa+eng", "eng+spa", "spa", "eng"}:
        raise ValueError("El OCR admite español e inglés.")
    if mode not in {"auto", "foto", "papel"}:
        raise ValueError("Usa el modo de fondo auto, foto o papel.")
    if not all((_MODELS / f"{key}.traineddata").is_file() for key in lang.split("+")):
        raise RuntimeError("Faltan archivos de idioma en assets/ocr.")

    bounds = page.rect
    # Bound both dimensions and total memory on large plans. Work in the
    # displayed orientation throughout, including on cropped and rotated pages.
    factor = min(3.5, 5500 / max(bounds.width, bounds.height),
                 math.sqrt(9_000_000 / bounds.get_area()))
    pix = page.get_pixmap(matrix=fitz.Matrix(factor, factor), annots=False, alpha=False)
    pix.set_dpi(252, 252)
    cleaned = clean_scan(pix)
    has_table = cleaned is not pix
    data = cleaned.pdfocr_tobytes(compress=False, language=lang, tessdata=str(_MODELS))
    del cleaned
    with fitz.open("pdf", data) as result:
        scan = result[0]
        to_points = scan.rect.torect(bounds)
        rows = scan.get_text("words")
    del data
    image = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    scale = bounds.torect(fitz.Rect(0, 0, pix.width, pix.height))
    del pix
    font = fitz.Font("helv")
    result, words = [], []
    last_line = None
    for x0, y0, x1, y1, text, block, line, _ in rows:
        rect = (fitz.Rect(x0, y0, x1, y1) * to_points) & bounds
        if rect.is_empty or not text.strip():
            continue
        # Preserve column gaps even if the OCR engine merged two cells.
        if words and ((block, line) != last_line or
                      rect.x0 - words[-1][0].x1 > 2 * rect.height):
            result.append(_line(words, len(result), font, bounds, image, scale))
            words = []
        words.append((rect, text.strip()))
        last_line = (block, line)
    if words:
        result.append(_line(words, len(result), font, bounds, image, scale))
    for line in result:
        line["backgroundMode"] = "papel"
    if mode == "foto" or (mode == "auto" and not has_table and photo_ocr.textured(image)):
        return _photo_lines(result, lang, font, bounds, image, scale)
    return result


def erase(page, originals):
    """Visually cover changed scan words. The embedded source image remains."""
    if not originals:
        return
    rotation = page.rotation
    transform = page.rotation_matrix
    if rotation in (90, 180):
        transform.e = page.rect.width
    if rotation in (180, 270):
        transform.f = page.rect.height
    # PyMuPDF evaluates the CropBox offset differently for image insertion
    # on a rotated page. Use native coordinates for both types of mask.
    if rotation:
        page.set_rotation(0)
    try:
        _paint_masks(page, originals, ~transform, rotation)
    finally:
        if rotation:
            page.set_rotation(rotation)


def _paint_masks(page, originals, inverse, rotation):
    shape = page.new_shape()
    for original in originals:
        if original.get("_repair"):
            box, encoded, matte = original["_repair"]
            xref = page.insert_image(fitz.Rect(box) * inverse, stream=b64decode(encoded, validate=True),
                                     mask=b64decode(matte, validate=True), rotate=rotation, keep_proportion=False)
            # Our 8-bit opacity PNG is coverage, not color. PyMuPDF tags it
            # ICCBased by default, which makes Poppler skip the entire image.
            kind, ref = page.parent.xref_get_key(xref, "SMask")
            if kind != "xref":
                raise ValueError("No se pudo conservar la transparencia del fondo fotográfico.")
            page.parent.xref_set_key(int(ref.split()[0]), "ColorSpace", "/DeviceGray")
            continue
        backgrounds = original.get("_backgrounds", {})
        for i, (box, paper) in enumerate(original["_masks"]):
            rect = fitz.Rect(box) * inverse
            edges = backgrounds.get(str(i))
            if edges:
                patch = _paper_patch(edges)
                pixmap = fitz.Pixmap(fitz.csRGB, patch.width, patch.height, patch.tobytes(), False)
                first = page.parent.xref_length()
                xref = page.insert_image(rect, pixmap=pixmap, rotate=rotation, keep_proportion=False)
                if xref >= first:
                    page.parent.xref_set_key(xref, "Interpolate", "true")
                continue
            shape.draw_rect(rect)
            shape.finish(color=None, fill=tuple(c / 255 for c in paper), width=0)
    shape.commit(overlay=True)
