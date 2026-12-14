"""Image placement and complete-document round trips on synthetic PDFs."""

import io
import unittest
import zipfile

from docx import Document
from openpyxl import load_workbook
from PIL import Image
import pymupdf as f

import conversions
import embedded

buff = io.BytesIO()
Image.new("RGBA", (20, 30), (225, 0, 0, 160)).save(buff, format="PNG")


def getdoc(mode):
    d = f.open()
    p = d.new_page(width=500, height=600)
    p.insert_text((60, 60), "Informe")
    if mode == "inline":
        ref = d.get_new_xref()
        d.update_object(ref, "<<>>")
        d.update_stream(ref, b"q 90 0 0 60 55 400 cm BI /W 1 /H 1 /BPC 8 /CS /RGB ID \xff\x00\x00 EI Q")
        p.set_contents(ref)
    else:
        xref = p.insert_image((50, 90, 100, 165), stream=buff.getvalue())
        p.insert_image((210, 90, 260, 165), xref=xref)
    if mode == "form":
        dst = f.open()
        p = dst.new_page(width=500, height=1200)
        p.show_pdf_page(f.Rect(0, 0, 500, 600), d, 0)
        p.show_pdf_page(f.Rect(0, 600, 500, 1200), d, 0)
        d = dst
    if mode == "crop":
        p.set_cropbox((25, 30, 480, 505))
    d.fullcopy_page(0)
    return d


def check(mode, rotation, remove):
    d = getdoc(mode)
    p = d[0]
    p.set_rotation(rotation)
    base = embedded.placements(p)
    other = embedded.placements(d[1])
    box = [20, 250, 120, 125]
    embedded.edit(p, [dict(id="im0", box=None if remove else box)])
    with f.open("pdf", d.tobytes(garbage=4, deflate=True)) as out:
        after = embedded.placements(out[0])
        assert other == embedded.placements(out[1])
        if mode == "form" and not remove and rotation in (90, 180):
            after.insert(0, after.pop())
        assert [a["pixels"] for a in after] == [a["pixels"] for a in base[int(remove) :]]
        if not remove:
            assert all(abs(after[0][k] - v) < 0.01 for k, v in zip("xywh", box)), after[0]
            assert out[0].get_pixmap().pixel(90, 300)[1] < 240
        for a, b in zip(after[1 - int(remove) :], base[1:]):
            assert all(abs(a[k] - b[k]) < 0.01 for k in "xywh")


class Placements(unittest.TestCase):
    def test_isolated_crop_follows_photo(self):
        with f.open("assets/estructura.pdf") as doc:
            p = doc[0]
            self.assertAlmostEqual(embedded.placements(p)[0]["h"], 197, places=2)
            embedded.edit(p, [{"id": "im0", "box": [80, 520, 260, 100]}])
            with f.open("pdf", doc.tobytes()) as result:
                image = embedded.placements(result[0])[0]
                for k, v in zip("xywh", [80, 520, 260, 100]):
                    self.assertAlmostEqual(image[k], v, places=2)

    def test_separate_placements_and_copied_page(self):
        for mode in ("shared", "form", "inline", "crop"):
            for rotation in (0, 90, 180, 270):
                for remove in (True, False):
                    with self.subTest(mode=mode, rotation=rotation, remove=remove):
                        check(mode, rotation, remove)

    def test_whole_document(self):
        with f.open() as doc:
            for text in ["=1+2", "Segunda hoja", ""]:
                page = doc.new_page(width=360, height=150)
                if text:
                    page.insert_text((15, 65), text, fontsize=22)

            def convert(kind, **options):
                return io.BytesIO(
                    conversions.convert(doc, dict(format=kind, content=[[], [], []], **options))[0]
                )

            for kind in ("png", "jpg"):
                with zipfile.ZipFile(convert(kind)) as z:
                    self.assertEqual(z.namelist(), [f"Pagina-{i:04d}.{kind}" for i in (1, 2, 3)])
                    for name in z.namelist():
                        Image.open(io.BytesIO(z.read(name))).verify()
            book = load_workbook(convert("xlsx"))
            self.assertEqual(book.sheetnames, ["Página 1", "Página 2", "Página 3"])
            self.assertEqual(book.worksheets[0]["A1"].data_type, "s")
            self.assertEqual(book.worksheets[1]["A1"].value, "Segunda hoja")
            self.assertTrue(all(len(sheet._images) == 1 for sheet in book))
            self.assertEqual(len(Document(convert("docx", wordView="layout")).inline_shapes), 3)
            word = Document(convert("docx"))
            self.assertIn("Segunda hoja", [p.text for p in word.paragraphs])
            plain = convert("txt").getvalue().decode("utf-8-sig")
            self.assertIn("Página 3\n\n[Sin texto reconocido]", plain)
            self.assertLess(plain.index("=1+2"), plain.index("Segunda hoja"))
            self.assertEqual(
                load_workbook(convert("xlsx", range="3,1")).sheetnames, ["Página 3", "Página 1"]
            )
            selected = Document(convert("docx", range="2", wordView="layout"))
            self.assertEqual(len(selected.inline_shapes), 1)
            self.assertFalse(selected.paragraphs[0].paragraph_format.page_break_before)
            self.assertEqual(
                convert("txt", range="2").getvalue().decode("utf-8-sig"), "Página 2\n\nSegunda hoja"
            )
            self.assertEqual(Image.open(convert("jpg", range="2")).format, "JPEG")
            with self.assertRaises(ValueError):
                convert("txt", range="4")

    def test_scanned_page_with_digital_footer(self):
        with f.open() as doc, f.open() as scan:
            doc.new_page().insert_text((40, 80), "Primera hoja")
            original = scan.new_page(width=380, height=160)
            original.insert_text((15, 70), "Informe de enero", fontsize=32)
            second = doc.new_page(width=380, height=200)
            second.insert_image(
                original.rect, stream=original.get_pixmap(matrix=f.Matrix(2, 2)).tobytes()
            )
            second.insert_text((15, 190), "Pie de pagina", fontsize=12)
            data, _ = conversions.convert(doc, dict(format="txt", content=[[], []]))
            plain = data.decode("utf-8-sig")
            self.assertIn("Primera hoja", plain)
            self.assertIn("Informe de enero", plain)
            self.assertEqual(plain.count("Pie de pagina"), 1)
