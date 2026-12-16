import io
import unittest
from pathlib import Path

import pymupdf as fitz
from PIL import Image

import page_tools
from pdf_tools import process


def sample():
    with fitz.open() as doc:
        p = doc.new_page(width=842, height=595)
        p.insert_text((30, 50), "Izquierda")
        p.insert_text((500, 50), "Derecha")
        p.draw_rect((20, 130, 190, 155))
        p.draw_rect((230, 130, 244, 144))
        p.draw_line((300, 150), (410, 150))
        p = doc.new_page(width=595, height=842)
        p.set_cropbox(fitz.Rect(25, 30, 570, 810))
        p.insert_text((50, 50), "Arriba")
        p.insert_text((50, 480), "Abajo")
        p.set_rotation(90)
        return doc.tobytes()


class PageTools(unittest.TestCase):
    def test_split(self):
        with fitz.open("pdf", process(sample(), "split", {})) as doc:
            self.assertEqual([p.get_text().strip() for p in doc], ["Izquierda", "Derecha", "Abajo", "Arriba"])
            for p in doc:
                self.assertEqual(p.rect, fitz.Rect(0, 0, 595, 842))

    def test_resize(self):
        for paper in ("A3", "A4", "A5"):
            with fitz.open("pdf", process(sample(), "resize", {"paper": paper})) as doc:
                for page in doc:
                    self.assertEqual((page.rect.height, page.rect.width), fitz.paper_size(paper))
                self.assertIn("Derecha", doc[0].get_text())
                self.assertIn("Arriba", doc[1].get_text())
                self.assertIn("Abajo", doc[1].get_text())
        with self.assertRaises(ValueError):
            process(sample(), "resize", {"paper": "X"})

    def test_interactive(self):
        data = Path("assets/estructura.pdf").read_bytes()
        with fitz.open("pdf", process(data, "resize", {"paper": "A5"})) as doc:
            fields = list(doc[2].widgets())
            self.assertTrue(any(w.field_name == 'responsable' for w in fields))
            self.assertTrue(all(doc[2].rect.contains(w.rect) for w in fields))
        with self.assertRaises(ValueError):
            process(data, 'split', {})
        with fitz.open("pdf", process(data, 'split', {"flatten": True, "range": "1"})) as doc:
            self.assertEqual(len(doc), 5)
            self.assertFalse(doc.is_form_pdf)

    def test_crop(self):
        with fitz.open("pdf", process(sample(), "crop", {"box": [0, 0, .5, 1]})) as doc:
            self.assertEqual([p.get_text().strip() for p in doc], ['Izquierda', 'Abajo'])
        with self.assertRaises(ValueError):
            process(sample(), "crop", {"box": [.9, 0, .2, 1]})

    def test_form_detection(self):
        with fitz.open("pdf", sample()) as doc:
            p = doc[0]
            self.assertCountEqual([f['kind'] for f in page_tools.detect(p)], ['text', 'text', 'checkbox'])
            scan = p.get_pixmap(matrix=fitz.Matrix(2, 2))
            q = doc.new_page(width=842, height=595)
            q.insert_image(q.rect, pixmap=scan)
            self.assertCountEqual([f['kind'] for f in page_tools.detect(q)], ['text', 'text', 'checkbox'])

    def test_mm(self):
        png = io.BytesIO()
        Image.new("RGBA", (80, 40), "blue").save(png, format="PNG")
        result = process(sample(), "stamp", {"dx": 2.54, "dy": -12.7, "anchor": 4}, png.getvalue())
        with fitz.open("pdf", result) as doc:
            for p in doc:
                box = fitz.Rect(p.get_image_info()[0]["bbox"]) * p.rotation_matrix
                self.assertAlmostEqual((box.x0 + box.x1 - p.rect.width)/2, 7.2, places=3)
                self.assertAlmostEqual((box.y0 + box.y1 - p.rect.height)/2, -36, places=3)
