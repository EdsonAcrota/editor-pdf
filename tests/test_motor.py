"""Round trips on in-memory PDFs, including re-opening the serialized file."""

import json
from pathlib import Path
import unittest

import pymupdf as fitz

import motor
import ocr_local


def edit(**props):
    return dict({
        "x": 32, "y": 30, "w": 256, "size": 16, "font": "Arial", "color": "#19569d",
        "text": "Modificación del año 2026", "align": "left", "lineHeight": 1.25,
    }, **props)


def saved(doc):
    doc.subset_fonts()
    return fitz.open(stream=doc.tobytes(garbage=4, deflate=True), filetype="pdf")


class DigitalText(unittest.TestCase):
    def test_supplementary_characters_are_encoded_as_utf16(self):
        with fitz.open() as doc:
            p = doc.new_page()
            font = motor._font("Arial", False, False)
            text = "Año 2026"
            if font.has_glyph(0x10780):
                text += " " + chr(0x10780)
            motor.draw(p, [edit(text=text)])
            for xref, *_ in p.get_fonts():
                kind, value = doc.xref_get_key(xref, "ToUnicode")
                if kind == "xref":
                    self.assertNotRegex(doc.xref_stream(int(value.split()[0])), rb"<[0-9a-f]{5,6}>")
            with saved(doc) as result:
                self.assertEqual(result[0].get_text().strip(), text)

    def test_remove_preserves_image_vectors_and_adjacent_lines(self):
        with fitz.open() as doc:
            p = doc.new_page(width=330, height=190)
            pix = fitz.Pixmap(fitz.csRGB, fitz.IRect(0, 0, 12, 12), False)
            pix.clear_with(206)
            p.insert_image(p.rect, pixmap=pix, keep_proportion=False)
            p.draw_rect((60, 50, 200, 130), fill=(.45, .81, .9), color=None)
            p.draw_line((0, 87), (330, 87), width=1.5, color=(.7, .05, .1))
            p.insert_text((30, 74), "Vecino superior", fontsize=16)
            p.insert_text((30, 106), "Vecino inferior", fontsize=16)
            expected = p.get_pixmap(dpi=144).samples
            p.insert_text((30, 90), "Nombre anterior", fontname="hebo", fontsize=16)
            original = next(b for b in motor.extract(p) if b["text"] == "Nombre anterior")
            motor.remove(p, json.loads(json.dumps([original])))
            with saved(doc) as final:
                self.assertEqual(final[0].get_text().splitlines(), ["Vecino superior", "Vecino inferior"])
                self.assertEqual(final[0].get_pixmap(dpi=144).samples, expected)

    def test_cropped_and_rotated_pages(self):
        for angle in (0, 90, 180, 270):
            with self.subTest(angle=angle), fitz.open() as doc:
                p = doc.new_page(width=500, height=400)
                p.set_cropbox((17, 23, 430, 377))
                p.set_rotation(angle)
                p.insert_text(fitz.Point(31, 85) * p.derotation_matrix, "Original", rotate=angle)
                p.insert_text(fitz.Point(31, 290) * p.derotation_matrix, "Vertical",
                              rotate=(angle + 90) % 360)
                originals = motor.extract(p)
                self.assertEqual([e["text"] for e in originals], ["Original", "Vertical"])
                self.assertEqual(originals[1]["angle"], -90)
                self.assertEqual(originals[1]["id"], "r0")
                self.assertAlmostEqual(originals[0]["x"], 31, places=2)
                motor.remove(p, originals[:1])
                motor.draw(p, [edit(underline=True, strike=True, bold=True, italic=True)])
                with saved(doc) as final:
                    page = final[0]
                    self.assertEqual(page.rotation, angle)
                    self.assertIn("Vertical", page.get_text())
                    self.assertNotIn("Original", page.get_text())
                    self.assertIn(edit()["text"], page.get_text())
                    vertical, b = motor.extract(page)
                    self.assertEqual(vertical["text"], "Vertical")
                    self.assertEqual(vertical["angle"], -90)
                    self.assertTrue(b["bold"] and b["italic"])
                    self.assertEqual(b["color"], "#19569d")
                    self.assertAlmostEqual(b["x"], 32, places=2)
                    self.assertAlmostEqual(b["y"] + b["size"] * .95, 45.6, places=2)
                    decor = [d["rect"] * page.rotation_matrix for d in page.get_drawings()]
                    self.assertEqual(len(decor), 2)
                    self.assertAlmostEqual(decor[0].x0, 32, places=2)
                    self.assertAlmostEqual(decor[0].y0, 47.2, places=2)

    def test_angling_multiline_blocks_and_decorations_on_rotated_pages(self):
        text = "Un título\nOtra línea"
        for angle in (90, -90, 180, -32.5, 44.7, 135, -160):
            for rotation in (0, 90, 180, 270):
                with self.subTest(angle=angle, rotation=rotation), fitz.open() as doc:
                    p = doc.new_page(width=550, height=480)
                    p.set_cropbox((17, 13, 505, 439))
                    p.set_rotation(rotation)
                    motor.draw(p, [edit(x=208, y=225, angle=angle, text=text, w=150,
                                        underline=True, strike=True, letterSpacing=.4)])
                    with saved(doc) as first:
                        p = first[0]
                        b, = motor.extract(p)
                        self.assertAlmostEqual(b["x"], 208, delta=.03)
                        self.assertAlmostEqual(b["y"], 225, delta=.03)
                        self.assertAlmostEqual(b["angle"], angle, delta=.01)
                        self.assertAlmostEqual(b["h"], 40, delta=.05)
                        self.assertAlmostEqual(b["letterSpacing"], .4, delta=.02)
                        self.assertEqual(b["text"], text)
                        start = p.get_drawings()[0]["items"][0][1] * p.rotation_matrix
                        expected = fitz.Point(0, 17.2) * fitz.Matrix(angle) + fitz.Point(208, 225)
                        self.assertLess(abs(start - expected), .02)
                        motor.remove(p, [b])
                        self.assertEqual(p.get_text().strip(), "")

    def test_edit_foreign_slanted_text_without_deleting_adjacent_words(self):
        with fitz.open() as doc:
            p = doc.new_page(width=500, height=400)
            p.draw_rect(p.rect, fill=(.45, .75, .82))
            origin = fitz.Point(60, 80)
            p.insert_text(origin, "Original con ángulo", fontsize=20, morph=(origin, fitz.Matrix(-35)))
            p.insert_text((68, 150), "Vecino", fontsize=14)
            with saved(doc) as first:
                page = first[0]
                before, adjacent = motor.extract(page)
                self.assertAlmostEqual(before["angle"], 35, delta=.01)
                self.assertEqual(adjacent["id"], "t0")
                motor.remove(page, [before])
                motor.draw(page, [dict(before, text="Edición en ángulo")])
                with saved(first) as final:
                    expected = ["Vecino", "Edición en ángulo"]
                    self.assertEqual(final[0].get_text().splitlines(), expected)
                    after = motor.extract(final[0])[-1]
                    self.assertAlmostEqual(after["angle"], 35, delta=.01)
                    self.assertAlmostEqual(after["x"], before["x"], delta=.02)
                    self.assertAlmostEqual(after["y"], before["y"], delta=.02)

    def test_all_fonts_selectable_on_reopen(self):
        text = "El niño (año 2026) - ¡qué día! · 5 €"
        for bold, italic in ((False, False), (True, False), (False, True), (True, True)):
            with self.subTest(bold=bold, italic=italic), fitz.open() as doc:
                p = doc.new_page(height=57 * len(motor.FONT_FAMILIES) + 20)
                motor.draw(p, [edit(y=10 + 57*i, font=face, text=text, bold=bold, italic=italic)
                               for i, face in enumerate(motor.FONT_FAMILIES)])
                with saved(doc) as final:
                    self.assertEqual(final[0].get_text().splitlines(), [text] * len(motor.FONT_FAMILIES))
                    # Algunas fuentes delegan el punto medio en Noto Serif. Comprobar
                    # la familia y las variantes de cada frase, con o sin ese corte.
                    primary = [b for b in motor.extract(final[0]) if b["text"].startswith("El niño")]
                    self.assertEqual([b["font"] for b in primary], motor.FONT_FAMILIES)
                    self.assertTrue(all(b["bold"] == bold and b["italic"] == italic for b in primary))

    def test_interpunct_and_multiplication_are_distinct(self):
        for face in motor.FONT_FAMILIES:
            font = motor._font(face, False, False)
            if font.has_glyph(183) and font.has_glyph(183) == font.has_glyph(0x22C5):
                with self.subTest(family=face), fitz.open() as doc:
                    text = "Parte A · a ⋅ b"
                    motor.draw(doc.new_page(), [edit(font=face, text=text)])
                    with saved(doc) as result:
                        self.assertEqual(result[0].get_text().strip(), text)

    def test_installed_fonts_allow_editable_embedding_and_subsetting(self):
        for family, paths in motor._FACES.items():
            with self.subTest(family=family):
                self.assertEqual(len(paths), 4)
                for path in paths:
                    with motor.TTFont(path, lazy=True) as font:
                        self.assertIn(font["OS/2"].fsType, (0, 8))
                        self.assertTrue(motor._SPANISH.issubset(font.getBestCmap()))
        self.assertEqual(motor._font("../fuente.ttf", False, False).name,
                         motor._font("Arial", False, False).name)

    def test_scaled_user_units_on_rotated_page(self):
        with fitz.open() as doc:
            p = doc.new_page(width=480, height=380)
            p.set_cropbox((30, 25, 410, 340))
            p.set_rotation(90)
            doc.xref_set_key(p.xref, "UserUnit", "2")
            p = doc.reload_page(p)
            motor.draw(p, [edit(text="Prueba")])
            self.assertGreater(p.get_pixmap(clip=(31, 30, 96, 50)).color_count(), 1)
            block, = motor.extract(p)
            self.assertAlmostEqual(block["x"], 32, places=2)
            motor.remove(p, [block])
            self.assertEqual(p.get_text(), "")

    def test_wide_tracking_is_not_extracted_as_word_spaces(self):
        with fitz.open() as doc:
            p = doc.new_page()
            motor.draw(p, [edit(text="ARQUITECTURA", size=10, letterSpacing=2)])
            block, = motor.extract(p)
            self.assertEqual(block["text"], "ARQUITECTURA")
            self.assertAlmostEqual(block["letterSpacing"], 2, delta=.01)
            motor.remove(p, [block])
            self.assertEqual(p.get_text(), "")

    def test_mixed_runs_keep_neighbour(self):
        with fitz.open() as doc:
            p = doc.new_page()
            p.insert_text((15, 60), "Valor", fontsize=12)
            start = 15 + fitz.get_text_length("Valor", fontsize=12)
            p.insert_text((start, 60), "total", fontsize=12, fontname="hebo")
            plain, strong = motor.extract(p)
            self.assertFalse(plain["bold"])
            self.assertTrue(strong["bold"])
            motor.remove(p, [strong])
            self.assertEqual(p.get_text().strip(), "Valor")

    def test_reedit_after_subsetting(self):
        with fitz.open() as doc:
            p = doc.new_page()
            motor.draw(p, [edit(text="1\n2", lines=["1", "2"])])
            with saved(doc) as first:
                p = first[0]
                b, = motor.extract(p)
                self.assertEqual(b["text"], "1\n2")
                self.assertAlmostEqual(b["lineHeight"], 1.25, places=3)
                motor.remove(p, [b])
                motor.draw(p, [edit()])
                with saved(first) as second:
                    self.assertEqual(second[0].get_text().strip(), edit()["text"])

    def test_alignment_wrapping_spacing(self):
        with fitz.open() as doc:
            p = doc.new_page()
            motor.draw(p, [
                edit(y=30, text="Centrado", align="center"),
                edit(y=60, text="Derecha", align="right"),
                edit(y=90, text="Espacio", letterSpacing=1),
                edit(y=120, text="tres palabras más\nfinal", align="justify",
                     lines=["tres palabras", "más", "final"], w=165),
            ])
            words = {w[4]: w for w in p.get_text("words")}
            self.assertAlmostEqual((words["Centrado"][0] + words["Centrado"][2]) / 2, 160, delta=.2)
            self.assertAlmostEqual(words["Derecha"][2], 288, delta=.2)
            self.assertAlmostEqual(words["palabras"][2], 197, delta=.2)
            self.assertAlmostEqual(words["más"][0], 32, delta=.2)
            self.assertAlmostEqual(words["final"][0], 32, delta=.2)
            b = next(b for b in motor.extract(p) if b["text"] == "Espacio")
            self.assertAlmostEqual(b["letterSpacing"], 1, delta=.02)

    def test_reimport_centered_and_right_paragraphs(self):
        with fitz.open() as doc:
            p = doc.new_page()
            text = "Titular de dos líneas\nSegunda línea"
            motor.draw(p, [edit(y=40, text=text, align="center"),
                           edit(y=120, text=text, align="right")])
            centered, right = motor.extract(p)
            self.assertEqual(centered["text"], text)
            self.assertEqual(centered["align"], "center")
            self.assertEqual(right["align"], "right")
            self.assertAlmostEqual(centered["x"] + centered["w"] * .5, 160, delta=.15)
            self.assertAlmostEqual(right["x"] + right["w"], 288, delta=.2)

    def test_keep_link_and_refuse_pending_redactions(self):
        with fitz.open() as doc:
            p = doc.new_page()
            p.insert_text((35, 50), "Origen", fontsize=13)
            p.insert_link({"kind": fitz.LINK_URI, "from": fitz.Rect(30, 30, 140, 63),
                           "uri": "https://example.org/"})
            p = doc.reload_page(p)
            b, = motor.extract(p)
            motor.remove(p, [b])
            motor.draw(p, [edit(text="Destino")])
            with saved(doc) as first:
                p = first[0]
                self.assertEqual(p.get_links()[0]["uri"], "https://example.org/")
                p.add_redact_annot((12, 12, 31, 31))
                with self.assertRaisesRegex(ValueError, "censura"):
                    motor.remove(p, motor.extract(p))
                self.assertIn("Destino", p.get_text())

    def test_overlapping_content_is_not_silently_lost(self):
        with fitz.open() as doc:
            p = doc.new_page()
            p.insert_text((32, 64), "Fondo")
            p.insert_text((34, 65), "Frente", fontname="hebo")
            with self.assertRaisesRegex(ValueError, "superpone"):
                motor.remove(p, [motor.extract(p)[0]])


class HiddenOCR(unittest.TestCase):
    def test_existing_tesseract_layer_does_not_retain_old_phrase(self):
        with fitz.open() as source:
            p = source.new_page(width=480, height=220)
            p.insert_text((40, 60), "Informe de enero", fontsize=26)
            p.insert_text((40, 125), "Texto vecino", fontsize=24)
            models = Path(__file__).resolve().parents[1] / "assets" / "ocr"
            data = p.get_pixmap(dpi=216).pdfocr_tobytes(language="spa", tessdata=str(models))
        with fitz.open(stream=data) as doc:
            p = doc[0]
            self.assertIn("Informe de enero", p.get_text())
            self.assertEqual(motor.extract(p), [])
            title = ocr_local.recognize(p, "spa")[0]
            original_pixels = p.get_pixmap().samples
            motor.remove_invisible(p, [title])
            self.assertEqual(p.get_pixmap().samples, original_pixels)
            ocr_local.erase(p, [title])
            motor.draw(p, [dict(title, text="Informe de febrero")])
            with saved(doc) as result:
                text = result[0].get_text()
                self.assertNotIn("enero", text)
                self.assertEqual(text.count("Texto vecino"), 1)
                self.assertEqual(text.count("Informe de febrero"), 1)

    def test_ocr_layer_is_searchable_with_identical_pixels(self):
        for angle in (0, 90, 180, 270):
            with self.subTest(angle=angle), fitz.open() as doc:
                p = doc.new_page(width=400, height=300)
                p.set_rotation(angle)
                p.draw_rect((20, 20, 280, 190), fill=(.8, .9, 1), color=None)
                original = p.get_pixmap().samples
                motor.draw(p, [edit(underline=True, strike=True), edit(text="Vecino", y=100)],
                           invisible=True)
                with saved(doc) as result:
                    page = result[0]
                    self.assertEqual(page.get_pixmap().samples, original)
                    self.assertEqual(motor.extract(page), [])
                    self.assertIn(edit()["text"], page.get_text())
                    motor.remove_invisible(page, [{"_masks": [((30, 28, 270, 51), None)]}])
                    self.assertEqual(page.get_text().strip(), "Vecino")
                    self.assertEqual(page.get_pixmap().samples, original)

    def test_no_hidden_text_does_not_change_contents(self):
        with fitz.open() as doc:
            p = doc.new_page()
            p.insert_text((30, 42), "Visible")
            original = p.read_contents()
            count = doc.xref_length()
            motor.remove_invisible(p, [{"_masks": [((26, 26, 155, 46), None)]}])
            self.assertEqual(p.read_contents(), original)
            self.assertEqual(doc.xref_length(), count)

    def test_preserve_neighbours_in_same_span_and_visible_text(self):
        with fitz.open() as doc:
            p = doc.new_page()
            p.insert_text((30, 42), "Uno Dos Tres", render_mode=3)
            p.insert_text((30, 56), "Visible")
            box = p.search_for("Dos")[0]
            motor.remove_invisible(p, [{"_masks": [(tuple(box), None)]}])
            self.assertEqual(p.get_text().split(), ["Uno", "Tres", "Visible"])

    def test_refuse_intersecting_visible_text_without_mutation(self):
        with fitz.open() as doc:
            p = doc.new_page()
            p.insert_text((30, 42), "Original", render_mode=3)
            p.insert_text((30, 42), "Visible")
            original = p.read_contents()
            with self.assertRaisesRegex(ValueError, "visible"):
                motor.remove_invisible(p, [{"_masks": [((30, 26, 155, 47), None)]}])
            self.assertEqual(original, p.read_contents())


if __name__ == "__main__":
    unittest.main()
