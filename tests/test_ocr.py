"""Integration tests against real Tesseract models, with image-only PDFs."""

import json
import unittest
from unittest.mock import patch

import pymupdf as fitz
from PIL import Image, ImageChops, ImageOps, ImageStat

from ocr_local import _paper_edges, _paper_patch, erase, recognize


def _scan(rotation=0):
    with fitz.open() as source:
        p = source.new_page(width=480, height=250)
        p.draw_rect(p.rect, fill=(.94, .96, .99), color=None)
        p.insert_text((40, 60), "Informe de clasificación", fontsize=24,
                      color=(.2, .3, .5))
        p.insert_text((40, 105), "El año 2026 comienza en España.", fontsize=14)
        p.insert_text((40, 150), "The quick brown fox jumped over the lazy dog.", fontsize=14)
        pixmap = p.get_pixmap(dpi=216)
    doc = fitz.open()
    w, h = (480, 250) if rotation % 180 == 0 else (250, 480)
    p = doc.new_page(width=w, height=h)
    p.insert_image(p.rect, pixmap=pixmap, rotate=rotation)
    p.set_rotation(rotation)
    return doc


def _shaded_scan(rotation):
    size = (1440, 750)
    ramp = Image.linear_gradient("L")
    x = ramp.transpose(Image.Transpose.ROTATE_90).resize(size)
    y = ramp.resize(size)
    paper = Image.blend(ImageOps.colorize(x, (250, 238, 198), (135, 190, 254)),
                        ImageOps.colorize(y, (135, 195, 252), (245, 245, 215)), .37)
    backdrop = fitz.Pixmap(fitz.csRGB, *size, paper.tobytes(), False)
    with fitz.open() as original:
        p = original.new_page(width=480, height=250)
        p.insert_image(p.rect, pixmap=backdrop)
        p.insert_text((40, 80), "Informe de enero", fontsize=38, fontname="hebo",
                      color=(.11, .18, .28))
        p.insert_text((40, 148), "Vecino intacto", fontsize=18)
        scan = p.get_pixmap(dpi=216)
    doc = fitz.open()
    w, h = (250, 480) if rotation % 180 else (480, 250)
    p = doc.new_page(width=w + 33, height=h + 55)
    p.set_cropbox((12, 20, w + 12, h + 20))
    p.insert_image(p.rect, pixmap=scan, rotate=rotation)
    p.set_rotation(rotation)
    return doc, paper


def _render(page):
    pix = page.get_pixmap(dpi=216)
    return Image.frombytes("RGB", (pix.width, pix.height), pix.samples)


class TestOCR(unittest.TestCase):
    def test_offline_bilingual(self):
        with _scan() as doc, patch("subprocess.run", side_effect=AssertionError):
            page = doc[0]
            self.assertEqual(page.get_text(), "")
            lines = recognize(page)
            self.assertEqual(len(lines), 3)
            self.assertIn("clasificación", lines[0]["text"])
            self.assertIn("España", lines[1]["text"])
            self.assertIn("brown fox", lines[2]["text"])
            self.assertTrue(all(line["ocr"] for line in lines))
            self.assertEqual(len({line["id"] for line in lines}), 3)
            self.assertAlmostEqual(lines[0]["x"], 40, delta=1)
            self.assertAlmostEqual(lines[0]["size"], 24, delta=1)
            self.assertEqual(lines[0]["color"], "#334c7f")
            self.assertEqual(page.get_text(), "")

    def test_only_changed_words_are_masked_even_on_rotated_pages(self):
        above = fitz.Rect(30, 30, 320, 73)
        below = fitz.Rect(30, 86, 370, 160)
        for rotation in (0, 90, 180, 270):
            with self.subTest(rotation=rotation), _scan(rotation) as doc:
                page = doc[0]
                old = page.get_pixmap(dpi=216, clip=below).samples
                self.assertGreater(page.get_pixmap(dpi=216, clip=above).color_count(), 1)
                title = recognize(page, "spa")[0]
                self.assertFalse(title["_backgrounds"])
                count = len(page.get_images())
                erase(page, json.loads(json.dumps([title])))
                with fitz.open("pdf", doc.tobytes()) as saved:
                    edited = saved[0]
                    self.assertEqual(edited.get_pixmap(dpi=216, clip=above).color_count(), 1)
                    self.assertEqual(edited.get_pixmap(dpi=216, clip=below).samples, old)
                    self.assertEqual(len(edited.get_images()), count)

    def test_reconstruct_shaded_paper_across_rotated_cropboxes(self):
        for angle in (0, 90, 180, 270):
            doc, paper = _shaded_scan(angle)
            with self.subTest(angle=angle), doc:
                p = doc[0]
                previous = _render(p)
                title = recognize(p, "spa")[0]
                self.assertIn("Informe", title["text"])
                self.assertTrue(title["_backgrounds"])
                self.assertTrue(all(len(mask) == 2 for mask in title["_masks"]))
                erase(p, json.loads(json.dumps([title])))
                with fitz.open(stream=doc.tobytes(garbage=4, deflate=True)) as saved:
                    self.assertEqual(saved[0].rotation, angle)
                    after = _render(saved[0])
                    diff = ImageChops.difference(previous, after)
                    self.assertIsNone(diff.crop((0, 325, 1440, 750)).getbbox())
                    error = ImageChops.difference(after, paper).crop((100, 110, 1110, 295))
                    self.assertLess(max(ImageStat.Stat(error).mean), 1)
                    self.assertLess(max(hi for _, hi in error.getextrema()), 6)

    def test_contour_data_bounded_at_page_edges_and_legacy_masks(self):
        ramp = Image.linear_gradient("L").resize((3100, 1100))
        scan = ImageOps.colorize(ramp, (10, 30, 55), (65, 110, 145))
        _, edges = _paper_edges(scan, fitz.IRect(0, 0, *scan.size))
        self.assertLessEqual(len(edges[-1]), 1536)
        patch = _paper_patch(edges)
        self.assertLessEqual(patch.width * patch.height, 8192)
        self.assertLess(patch.getpixel((35, 0))[0], patch.getpixel((35, 52))[0])
        with fitz.open() as doc:
            p = doc.new_page(width=80, height=60)
            erase(p, [{"_masks": [((10, 10, 30, 20), (110, 120, 130))]}])
            self.assertEqual(p.get_pixmap().pixel(15, 14), (110, 120, 130))
            self.assertFalse(p.get_images())

    def test_empty_and_invalid(self):
        with fitz.open() as doc:
            page = doc.new_page(width=240, height=150)
            self.assertEqual(recognize(page, "eng"), [])
            with self.assertRaises(ValueError):
                recognize(page, "../another-model")


if __name__ == "__main__":
    unittest.main()
