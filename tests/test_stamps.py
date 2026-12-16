"""Sellos y encabezados en el PDF final, incluidas páginas recortadas y giradas."""
import io
import unittest

import pymupdf as fitz
from PIL import Image, ImageDraw

import stamps
from pdf_tools import process


def sample():
    with fitz.open() as doc:
        for angle in (0, 90, 180, 270):
            p = doc.new_page(width=460, height=320)
            p.set_cropbox(fitz.Rect(15, 25, 415, 305))
            p.draw_rect(p.rect, fill=(1, .8, .6))
            p.set_rotation(angle)
        return doc.tobytes()


def photo(blank=False):
    image = Image.new("RGB", (500, 300), "#f6f4ef")
    if not blank:
        pen = ImageDraw.Draw(image)
        pen.rectangle((100, 75, 399, 224), outline="#153592", width=12)
        pen.rectangle((100, 75, 180, 150), fill="#153592")
    stream = io.BytesIO()
    image.save(stream, "JPEG", quality=93)
    return stream.getvalue()


class TestStamps(unittest.TestCase):
    def test_clean(self):
        result = stamps.clean(photo())
        with Image.open(io.BytesIO(result)) as png:
            self.assertEqual((png.format, png.mode), ("PNG", "RGBA"))
            self.assertAlmostEqual(png.width, 300, delta=10)
            self.assertAlmostEqual(png.height, 150, delta=10)
            self.assertEqual(png.getpixel((150, 75))[3], 0)
            r, _, b, a = png.getpixel((25, 25))
            self.assertGreater(b, r + 60)
            self.assertGreater(a, 240)
        for invalid in (photo(True), b"not an image", b""):
            with self.assertRaises(ValueError):
                stamps.clean(invalid)

    def test_placement_and_alpha(self):
        png = stamps.clean(photo())
        result = process(sample(), "stamp", {"width": 40, "anchor": 8, "opacity": .5}, png)
        with fitz.open("pdf", result) as doc:
            refs = set()
            for page in doc:
                refs.add(page.get_images()[0][0])
                rect = fitz.Rect(page.get_image_info()[0]["bbox"]) * page.rotation_matrix
                self.assertAlmostEqual(rect.width, page.rect.width * .4, delta=.1)
                self.assertAlmostEqual(rect.x1, page.rect.width * .95, delta=.1)
                self.assertAlmostEqual(rect.y1, page.rect.height * .95, delta=.1)
                pix = page.get_pixmap()
                def pixel(x, y):
                    return pix.pixel(int(rect.x0 + rect.width * x), int(rect.y0 + rect.height * y))
                self.assertEqual(pixel(.5, .5), pix.pixel(20, 20))
                self.assertTrue(120 <= pixel(.12, .22)[0] <= 155)
                self.assertEqual(pixel(.88, .78), pix.pixel(20, 20))
            self.assertEqual(len(refs), 1)

    def test_selected_pages_and_validation(self):
        png = stamps.clean(photo())
        result = process(sample(), "stamp", {"range": "2,4,2"}, png)
        with fitz.open("pdf", result) as doc:
            self.assertEqual([len(p.get_image_info()) for p in doc], [0, 1, 0, 1])
        for opts in ({"opacity": 2}, {"anchor": -1}, {"width": 400}, {"range": "0"}):
            with self.assertRaises(ValueError):
                process(sample(), "stamp", opts, png)
        with self.assertRaises(ValueError):
            process(sample(), "stamp", {}, photo())

    def test_header_and_horizontal_watermark(self):
        opts = {"text": "Revisión {página} de {total}", "position": "right", "size": 14}
        result = process(sample(), "header", opts)
        result = process(result, "watermark", {"angle": 0, "text": "INTERNO", "range": "1-3"})
        with fitz.open("pdf", result) as doc:
            for i, p in enumerate(doc, 1):
                box = p.search_for(f"Revisión {i} de 4")[0] * p.rotation_matrix
                self.assertTrue(p.rect.contains(box))
                self.assertLess(box.y0, 20)
                self.assertAlmostEqual(box.x1, p.rect.width * .94, delta=1)
                if i == 4:
                    self.assertFalse(p.search_for("INTERNO"))
                else:
                    mark = p.search_for("INTERNO")[0] * p.rotation_matrix
                    self.assertAlmostEqual(mark.x0 + mark.x1, p.rect.width, delta=1)
                    self.assertGreater(mark.width, mark.height * 2)
