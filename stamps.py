"""Preparación local y colocación de sellos sobre las páginas visibles."""

from io import BytesIO

import cv2
import numpy as np
import pymupdf as fitz
from PIL import Image, ImageOps


def _read(data, photo):
    if not data or len(data) > 20 * 1024**2:
        raise ValueError("Selecciona una imagen de hasta 20 MB.")
    try:
        with Image.open(BytesIO(data), formats=["JPEG", "PNG", "WEBP"] if photo else ["PNG"]) as src:
            if src.width * src.height > (36_000_000 if photo else 1600**2):
                raise ValueError("La imagen es demasiado grande. Usa una foto de hasta 36 megapíxeles.")
            if photo:
                src.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
            return ImageOps.exif_transpose(src).convert("RGBA")
    except (OSError, Image.DecompressionBombError) as exc:
        raise ValueError("No se pudo leer la imagen del sello.") from exc


def _png(image):
    buffer = BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def clean(data):
    image = _read(data, True)
    rgba = np.asarray(image)
    rgb = rgba[:, :, :3].astype(np.float32)
    alpha = rgba[:, :, 3:4].astype(np.float32) / 255
    # Estimar el papel en zonas pequeñas para compensar sombras suaves. El
    # límite inferior conserva la tinta en zonas de color sólido.
    white = rgb * alpha + 255 * (1 - alpha)
    w, h = image.size
    small = cv2.resize(white, (min(w, 96), min(h, 96)), interpolation=cv2.INTER_AREA)
    paper = cv2.dilate(small, np.ones((7, 7), np.uint8))
    paper = cv2.resize(paper, (w, h), interpolation=cv2.INTER_LINEAR).clip(185, 255)
    normalized = (rgb / paper).clip(0, 1)
    # Desmezclar el blanco de los bordes para que no haya halos sobre el PDF.
    ink = 1 - normalized.min(axis=2, keepdims=True)
    coverage = ((ink - .085) / .75).clip(0, 1)
    color = 1 - (1 - normalized) / np.maximum(coverage, .001)
    pixels = np.concatenate([color.clip(0, 1), alpha * coverage], axis=2)
    result = (pixels * 255).round().astype(np.uint8)
    # Ignorar puntos aislados de la cámara al recortar, sin comerse el
    # suavizado de los trazos que quedan dentro del sello.
    _, _, stats, _ = cv2.connectedComponentsWithStats((result[:, :, 3] > 20).astype(np.uint8))
    boxes = stats[1:][stats[1:, cv2.CC_STAT_AREA] >= max(3, w * h // 150000)]
    if not len(boxes):
        raise ValueError("No se detectó tinta. Prueba con una foto más nítida sobre papel blanco.")
    x, y = boxes[:, :2].min(axis=0)
    right, bottom = (boxes[:, :2] + boxes[:, 2:4]).max(axis=0)
    return _png(Image.fromarray(result).crop((max(0, x-2), max(0, y-2), min(w, right+2), min(h, bottom+2))))


def place(doc, indices, data, options):
    opacity = options.get("opacity", 1)
    width = options.get("width", 25)
    anchor = options.get("anchor", 8)
    dx, dy = options.get("dx", 0), options.get("dy", 0)
    if any(type(n) not in (int, float) or not -10000 <= n <= 10000 for n in (dx, dy)):
        raise ValueError("Indica el desplazamiento en milímetros.")
    if (type(opacity) not in (float, int) or not .05 <= opacity <= 1 or
            type(width) not in (float, int) or not 5 <= width <= 90 or
            type(anchor) is not int or not 0 <= anchor <= 8):
        raise ValueError("Revisa la opacidad, el tamaño y la posición del sello.")
    image = _read(data, False)
    image.putalpha(image.getchannel("A").point(lambda a: round(a * opacity)))
    stream = _png(image)
    xref = 0
    for i in indices:
        page = doc[i]
        w, h = page.rect.width, page.rect.height
        scale = min(w * width / 100 / image.width, h * .90 / image.height)
        sw, sh = image.width * scale, image.height * scale
        x = (w * .05, (w - sw) / 2, w * .95 - sw)[anchor % 3]
        y = (h * .05, (h - sh) / 2, h * .95 - sh)[anchor // 3]
        x += dx * 72 / 25.4
        y += dy * 72 / 25.4
        if x < 0 or y < 0 or x + sw > w or y + sh > h:
            raise ValueError(f"El sello sale de la página {i+1}. Reduce el desplazamiento o el tamaño.")
        rect = fitz.Rect(x, y, x + sw, y + sh) * page.derotation_matrix
        # En MuPDF 1.26 insert_image omite el desplazamiento del CropBox
        # si la página conserva una rotación durante la inserción.
        rotation = page.rotation
        if rotation:
            page.set_rotation(0)
        try:
            page.wrap_contents()
            xref = page.insert_image(rect, stream=stream if not xref else None, xref=xref,
                                     rotate=rotation, keep_proportion=False)
        finally:
            if rotation:
                page.set_rotation(rotation)
