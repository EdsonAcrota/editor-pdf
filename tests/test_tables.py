"""Tablas sintéticas sin archivos externos. sample() sirve para probar el editor."""
import unittest
from pathlib import Path

import pymupdf as fitz

import motor
import ocr_local
import tables_pdf



ROWS = [
    ("Concepto", "Cantidad", "Importe"),
    ("Diseño", "2", "800"),
    ("Planos", "3", ""),
    ("Visitas", "1", "120"),
]
XS = (48, 260, 394, 547)
YS = (132, 168, 204, 240, 276)


def _grid(page, xs=XS, ys=YS):
    for x in xs:
        page.draw_line((x, ys[0]), (x, ys[-1]), color=(.25, .35, .43), width=.9)
    for y in ys:
        page.draw_line((xs[0], y), (xs[-1], y), color=(.25, .35, .43), width=.9)


def _values(page, rows=ROWS, xs=XS, ys=YS):
    for r, row in enumerate(rows):
        for c, value in enumerate(row):
            if value:
                page.insert_text((xs[c] + 12, (ys[r] + ys[r+1]) / 2 + 4), value,
                                 fontsize=12, fontname="hebo" if r == 0 else "helv",
                                 color=(.1, .15, .23))


def sample():
    """Una página A4 con una celda vacía y texto ajeno a la tabla."""
    with fitz.open() as doc:
        page = doc.new_page(width=595, height=842)
        page.insert_text((48, 66), "Presupuesto de diseño", fontname="hebo", fontsize=25)
        page.insert_text((48, 96), "Servicios de arquitectura", fontsize=13)
        page.draw_rect((XS[0], YS[0], XS[-1], YS[1]), fill=(.89, .93, .97), color=None)
        _grid(page)
        _values(page)
        page.insert_text((48, 315), "Valores de ejemplo.", fontsize=11)
        return doc.tobytes(garbage=4, deflate=True)


class TableDetection(unittest.TestCase):
    def setUp(self):
        self.doc = self.enterContext(fitz.open())
        self.page = self.doc.new_page(width=595, height=842)

    def detect(self):
        return tables_pdf.detect(self.page, motor.extract(self.page))

    def assert_grid(self, table, method):
        self.assertEqual((table["id"], table["rows"], table["cols"], table["method"]),
                         ("table-0", 4, 3, method))
        self.assertEqual(len(table["cells"]), 12)
        self.assertEqual([cell["text"] for cell in table["cells"]], [word for row in ROWS for word in row])
        self.assertFalse(any(cell.get("locked") for cell in table["cells"]))
        self.assertEqual(table["cells"][8]["ids"], [])
        ids = [item for cell in table["cells"] for item in cell["ids"]]
        self.assertEqual(len(set(ids)), 11)
        self.assertEqual(len(ids), 11)

    def test_sample_and_round_trip(self):
        with fitz.open(stream=sample(), filetype="pdf") as doc:
            page = doc[0]
            blocks = motor.extract(page)
            table, = tables_pdf.detect(page, blocks)
            self.assert_grid(table, "lines")
            self.assertEqual((table["x"], table["y"], table["w"], table["h"]), (48, 132, 499, 144))
            number = next(b for b in blocks if b["id"] == table["cells"][5]["ids"][0])
            blank = table["cells"][8]
            motor.remove(page, [number])
            motor.draw(page, [dict(number, text="950"),
                              dict(number, text="375", x=blank["x"]+12, y=blank["y"]+10)])
            data = doc.tobytes(garbage=4)
        with fitz.open(stream=data, filetype="pdf") as doc:
            page = doc[0]
            text = page.get_text()
            self.assertNotIn("800", text)
            self.assertIn("Valores de ejemplo.", text)
            table, = tables_pdf.detect(page, motor.extract(page))
            self.assertEqual([table["cells"][i]["text"] for i in (5, 8, 11)], ["950", "375", "120"])

    def test_blank_rectangles_and_decorative_fill(self):
        for left, right in zip(XS, XS[1:]):
            for top, bottom in zip(YS, YS[1:]):
                self.page.draw_rect((left, top, right, bottom))
        self.page.draw_rect((50, 450, 480, 480), color=None, fill=(.95, .95, .95))
        table, = self.detect()
        self.assertEqual(len(table["cells"]), 12)
        self.assertTrue(all(not cell["ids"] for cell in table["cells"]))

    def test_spans_and_multiple_blocks(self):
        p = self.page
        p.draw_rect((40, 80, 400, 200))
        p.draw_line((40, 120), (400, 120))
        p.draw_line((160, 160), (400, 160))
        p.draw_line((160, 120), (160, 200))
        p.draw_line((280, 80), (280, 200))
        p.insert_text((50, 105), "Equipo")
        p.insert_text((52, 140), "Dos", fontname="hebo")
        p.insert_text((52, 175), "partidas")
        p.insert_text((170, 140), "A")
        p.insert_text((215, 140), "B")
        table, = self.detect()
        self.assertEqual((table["rows"], table["cols"]), (3, 3))
        cells = table["cells"]
        self.assertEqual(len(cells), 7)
        self.assertEqual((cells[0]["colSpan"], cells[0]["text"]), (2, "Equipo"))
        self.assertEqual((cells[2]["rowSpan"], cells[2]["text"]), (2, "Dos\npartidas"))
        self.assertEqual((len(cells[3]["ids"]), cells[3]["text"]), (2, "A B"))

    def test_ambiguous_block_locks_only_cells_it_touches(self):
        _grid(self.page)
        block = dict(id="clave", x=60, y=179, w=270, h=15, text="Cadena que incluye dos celdas")
        table, = tables_pdf.detect(self.page, [block])
        self.assertEqual([i for i, cell in enumerate(table["cells"]) if cell.get("locked")], [3, 4])
        self.assertTrue(all("clave" not in cell["ids"] for cell in table["cells"]))

    def test_two_same_height_and_two_same_width(self):
        for x, y in [(35, 80), (280, 80), (35, 350)]:
            _grid(self.page, [x, x+85, x+175], [y, y+32, y+67])
        self.assertEqual([(tab["x"], tab["y"]) for tab in self.detect()],
                         [(35, 80), (280, 80), (35, 350)])

    def test_visual_coordinates_on_rotated_pages(self):
        _grid(self.page)
        _values(self.page)
        for rotation in (90, 180, 270):
            self.page.set_rotation(rotation)
            old_stream = self.page.read_contents()
            table, = self.detect()
            expected = fitz.Rect(48, 132, 547, 276) * self.page.rotation_matrix
            self.assertEqual((table["x"], table["y"]), (expected.x0, expected.y0))
            self.assertEqual((table["w"], table["h"]), (expected.width, expected.height))
            self.assertEqual(self.page.rotation, rotation)
            self.assertEqual(self.page.read_contents(), old_stream)
            self.assertEqual(sorted(c["text"] for c in table["cells"]), sorted(w for row in ROWS for w in row))

    def test_borderless_table(self):
        _values(self.page)
        table, = self.detect()
        self.assert_grid(table, "text")

    def test_borderless_missing_amount(self):
        _values(self.page, rows=[("Concepto", "Cantidad"), ("Diseño", "2"),
                                 ("Planos", ""), ("Visitas", "3")])
        self.page.insert_text((60, 295), "Pie de tabla", fontsize=12)
        table, = self.detect()
        self.assertEqual((table["rows"], table["cols"]), (4, 2))
        self.assertEqual(table["cells"][5]["text"], "")
        self.assertEqual(table["cells"][7]["text"], "3")

    def test_right_aligned_amounts_and_ocr_boxes(self):
        data = []
        for i, (name, amount) in enumerate([("Nombre", "Saldo"), ("Ana", "5"), ("Pablo", "31.000"),
                                             ("Iván", "420"), ("Jazmín", "3.045,50")]):
            for x, text in ((44, name), (430 - 6.5 * len(amount), amount)):
                data.append(dict(id=f"ocr-{len(data)}", text=text, x=x, y=50 + i*28,
                                 w=6.5*len(text), h=14, ocr=True))
        table, = tables_pdf.detect(self.page, data)
        self.assertEqual(table["method"], "ocr")
        self.assertEqual([c["text"] for c in table["cells"] if c["col"] == 1],
                         ["Saldo", "5", "31.000", "420", "3.045,50"])

    def test_avoid_spurious_paragraphs_and_portfolio(self):
        _values(self.page, rows=[("Dos columnas de prosa", "Un texto al lado"),
                                 ("Otro fragmento", "Un párrafo breve"),
                                 ("Otro distinto", "Sigue sin ser una tabla")])
        self.assertFalse(self.detect())
        with fitz.open(Path(tables_pdf.__file__).parent / "assets" / "demo.pdf") as doc:
            for page in doc:
                self.assertFalse(tables_pdf.detect(page, motor.extract(page)))

    def test_clean_scan_shares_original_if_not_needed(self):
        self.page.insert_text((24, 65), "Una hoja de prueba sin tabla")
        pix = self.page.get_pixmap(matrix=fitz.Matrix(2, 2))
        self.assertIs(tables_pdf.clean_scan(pix), pix)

    def test_real_scan(self):
        with fitz.open(stream=sample(), filetype="pdf") as original:
            pix = original[0].get_pixmap(matrix=fitz.Matrix(3, 3))
        pix.set_dpi(216, 216)
        before = pix.digest
        cleaned = tables_pdf.clean_scan(pix)
        self.assertNotEqual(before, cleaned.digest)
        self.assertEqual(before, pix.digest)
        self.assertEqual((cleaned.xres, cleaned.yres), (216, 216))
        self.page.insert_image(self.page.rect, pixmap=pix)
        self.assertFalse(self.page.get_text().strip())
        blocks = ocr_local.recognize(self.page)
        table, = tables_pdf.detect(self.page, blocks)
        self.assert_grid(table, "ocr")
        self.assertAlmostEqual(table["x"], XS[0], delta=.5)
        self.assertAlmostEqual(table["h"], YS[-1]-YS[0], delta=.5)


if __name__ == "__main__":
    unittest.main()
