"""Photo caption detection and local reconstruction against a known clean image."""
from base64 import b64decode
from io import BytesIO
from pathlib import Path
import unittest

import numpy as np
from PIL import Image
import pymupdf as fitz

import ocr_local


ASSETS = Path(__file__).resolve().parents[1] / "assets"
TITLE = "Casa del Valle"
CASES = [("sala", 0), ("villa", 90), ("cocina", 180)]
INK = (.06, .14, .24)


def _pixels(pix):
    return np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 3)


def _scan(name, angle, color):
    """Synthetic overprint on a real photo, then flattened into an image-only PDF."""
    with fitz.open() as src:
        page = src.new_page(width=480, height=300)
        page.insert_image(page.rect, filename=str(ASSETS / "fotos" / (name + ".jpg")),
                          keep_proportion=False)
        original = _pixels(page.get_pixmap(dpi=216))
        page.insert_text((41, 125), TITLE, fontname="hebo", fontsize=36, color=color)
        painted = page.get_pixmap(dpi=216)
    doc = fitz.open()
    w, h = (300, 480) if angle % 180 else (480, 300)
    page = doc.new_page(width=w + 32, height=h + 36)
    page.set_cropbox((11, 15, w + 11, h + 15))
    page.insert_image(page.rect, pixmap=painted, rotate=angle)
    page.set_rotation(angle)
    return doc, original


def _error(image, original):
    # Same fixed region on every image, independent of OCR's estimated boxes.
    region = np.s_[270:405, 110:860]
    return float(np.abs(image[region].astype(np.int16) - original[region]).mean())


def measure(name, angle, color=INK, mode="auto"):
    source, clean = _scan(name, angle, color)
    with source:
        before = _pixels(source[0].get_pixmap(dpi=216))
        lines = ocr_local.recognize(source[0], mode=mode)
        matches = [b for b in lines if b["text"] == TITLE and b["backgroundMode"] == "foto"]
        if len(matches) != 1:
            raise AssertionError([(b["text"], b["backgroundMode"]) for b in lines])
        line, = matches
        with Image.open(BytesIO(b64decode(line["_repair"][2]))) as patch:
            if patch.mode != "L" or patch.getextrema() != (0, 255):
                raise AssertionError("Se esperaba una máscara parcial, no una cobertura opaca.")
        ocr_local.erase(source[0], [line])
        data = source.tobytes(garbage=4, deflate=True)
    with fitz.open("pdf", data) as reopened:
        if reopened[0].rotation != angle:
            raise AssertionError("Cambió la rotación de la página.")
        after = _pixels(reopened[0].get_pixmap(dpi=216))
    if not (np.array_equal(before[:215], after[:215]) and np.array_equal(before[460:], after[460:])
            and np.array_equal(before[:, 940:], after[:, 940:])):
        raise AssertionError("Se alteraron píxeles fuera de la zona de edición.")
    return _error(before, clean), _error(after, clean)


class TestPhotoOCR(unittest.TestCase):
    def test_three_photographs(self):
        for name, angle in CASES:
            with self.subTest(name=name, angle=angle):
                before, after = measure(name, angle)
                self.assertLess(after, .35 * before)

    def test_white_ink_and_forced_mode(self):
        before, after = measure("villa", 270, (1, 1, 1), "foto")
        self.assertLess(after, .35 * before)

    def test_example_is_detected_without_small_texture_fragments(self):
        with fitz.open(ASSETS / "estructura.pdf") as doc:
            lines = ocr_local.recognize(doc[3])
            self.assertEqual([(b["text"], b["backgroundMode"]) for b in lines], [(TITLE, "foto")])
            ocr_local.erase(doc[3], lines)
            data = doc.tobytes(garbage=4, deflate=True)
        # A premultiplied black RGB fringe used to trace the whole old title
        # at normal zoom even when the full-resolution result looked clean.
        with fitz.open("pdf", data) as doc:
            masks = [mask for _, mask, *_ in doc[3].get_images() if mask]
            self.assertEqual(len(masks), 1)
            self.assertEqual(doc.xref_get_key(masks[0], "ColorSpace"), ("name", "/DeviceGray"))
            for scale in (1, 2, 3.5):
                with self.subTest(scale=scale):
                    pix = doc[3].get_pixmap(matrix=fitz.Matrix(scale, scale), clip=(24, 56, 388, 130))
                    self.assertLess(np.count_nonzero(_pixels(pix)[:, :, 0] < 51), 4)

    def test_mode_validation(self):
        with fitz.open() as doc:
            page = doc.new_page()
            with self.assertRaises(ValueError):
                ocr_local.recognize(page, mode="no-disponible")


if __name__ == "__main__":
    unittest.main()
