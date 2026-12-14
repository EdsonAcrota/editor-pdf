"""Pruebas con formularios en memoria. sample() genera el PDF para pruebas del editor."""

import unittest

import pymupdf as fitz

import forms_pdf as forms


def _widget(page, name, label, box, kind, value="", flags=0, choices=None, limit=0):
    obj = fitz.Widget()
    obj.field_name = name
    obj.field_label = label
    obj.field_type = kind
    obj.field_flags = flags
    obj.field_value = value
    obj.text_maxlen = limit
    obj.choice_values = choices
    obj.rect = fitz.Rect(box)
    obj.text_fontsize = 11
    obj.fill_color = (.965, .975, .993)
    obj.text_color = (.08, .13, .25)
    obj.border_width = .8
    obj.border_color = (.64, .72, .82)
    return page.add_widget(obj).xref


def _radios(page):
    """Dos botones bajo un único campo terminal, con estados de exportación propios."""
    doc = page.parent
    group = doc.get_new_xref()
    doc.update_object(group, "<<>>")
    refs = []
    for x, state in ((44, "Presencial"), (185, "Virtual")):
        ref = _widget(page, state, state, (x, 418, x + 16, 434), fitz.PDF_WIDGET_TYPE_CHECKBOX)
        refs.append(ref)
        off = doc.xref_get_key(ref, "AP/N/Off")[1]
        active = doc.xref_get_key(ref, "AP/N/Yes")[1]
        doc.xref_set_key(ref, "AP", f"<</N <</Off {off} /{state} {active}>>>>")
        doc.xref_set_key(ref, "Parent", f"{group} 0 R")
        node = fitz.mupdf.pdf_load_object(fitz._as_pdf_document(doc), ref)
        for key in ("T", "TU", "V", "FT", "Ff"):
            fitz.mupdf.pdf_dict_dels(node, key)
        page.insert_text((x + 23, 430), state, fontsize=11)
    kids = " ".join(f"{ref} 0 R" for ref in refs)
    doc.update_object(group, f"<< /FT /Btn /Ff 32768 /T (modalidad) /TU (Modalidad) /V /Off /Kids [{kids}] >>")
    return group


def sample() -> bytes:
    with fitz.open() as doc:
        page = doc.new_page(width=595, height=842)
        ink, blue = (.08, .14, .26), (.13, .32, .76)
        page.draw_rect(fitz.Rect(0, 0, 595, 8), fill=blue, color=None)

        def label(x, y, text, size=11, color=ink, bold=False):
            page.insert_text((x, y), text, fontsize=size, color=color, fontname="hebo" if bold else "helv")

        label(44, 46, "ENCUENTROS DE DISEÑO     /     FORMULARIO DE EJEMPLO", 9, blue, True)
        label(44, 88, "Registro de participantes", 26, ink, True)
        label(44, 111, "Completa los campos y guarda una copia. Los campos con asterisco son obligatorios.")
        refs = []

        def add(name, title, box, kind=fitz.PDF_WIDGET_TYPE_TEXT, value="", flags=0, choices=None, limit=0):
            refs.append(_widget(page, name, title, box, kind, value, flags, choices, limit))

        label(44, 151, "Nombre completo *", bold=True)
        label(417, 151, "Código", bold=True)
        add("nombre", "Nombre completo", (44, 160, 396, 190), flags=fitz.PDF_FIELD_IS_REQUIRED, limit=64)
        add("codigo", "Código", (417, 160, 550, 190), value="EV-2026", flags=fitz.PDF_FIELD_IS_READ_ONLY)
        label(44, 219, "Correo electrónico", bold=True)
        add("correo", "Correo electrónico", (44, 228, 550, 258), limit=96)
        label(44, 292, "Ciudad", bold=True)
        label(305, 292, "Área de interés", bold=True)
        add("ciudad", "Ciudad", (44, 301, 284, 331), fitz.PDF_WIDGET_TYPE_COMBOBOX,
            "Bogotá", choices=["Bogotá", "Medellín", "Mocoa", "Cali"])
        add("area", "Área de interés", (305, 301, 550, 367), fitz.PDF_WIDGET_TYPE_LISTBOX,
            choices=[("ARQ", "Arquitectura"), ("DIS", "Diseño"), ("URB", "Urbanismo")])
        label(44, 402, "Modalidad", bold=True)
        refs.append(_radios(page))
        label(44, 475, "Observaciones", bold=True)
        add("notas", "Observaciones", (44, 484, 550, 574), flags=fitz.PDF_TX_FIELD_IS_MULTILINE, limit=260)
        add("acepta", "Recibir información", (44, 607, 60, 623), fitz.PDF_WIDGET_TYPE_CHECKBOX, "Off")
        label(68, 619, "Deseo recibir información sobre los próximos encuentros.")
        page.draw_line((44, 768), (550, 768), width=.8, color=(.78, .82, .88))
        label(44, 792, "Documento ficticio para probar el editor de formularios de Pliego.", 9)
        fields = " ".join(f"{ref} 0 R" for ref in refs)
        doc.xref_set_key(doc.pdf_catalog(), "AcroForm/Fields", f"[{fields}]")
        forms._resources(doc, fitz._as_pdf_document(doc))
        return doc.tobytes(garbage=4, deflate=True)


def by_name(page):
    return {item["name"]: item for item in forms.extract(page)}


def set_values(page, **changes):
    names = by_name(page)
    forms.apply(page, {names[key]["id"]: value for key, value in changes.items()})


class FormTests(unittest.TestCase):
    def test_field_types_values_and_positions(self):
        with fitz.open("pdf", sample()) as doc:
            data = by_name(doc[0])
            self.assertEqual(len(data), 8)
            self.assertEqual(len({field["id"] for field in data.values()}), 8)
            self.assertEqual(data["nombre"]["maxLength"], 64)
            self.assertTrue(data["nombre"]["required"])
            self.assertTrue(data["notas"]["multiline"])
            self.assertTrue(data["codigo"]["readOnly"])
            self.assertEqual(data["codigo"]["value"], "EV-2026")
            self.assertEqual(data["ciudad"]["kind"], "combo")
            self.assertEqual(data["ciudad"]["value"], "Bogotá")
            self.assertEqual(data["area"]["kind"], "list")
            self.assertEqual(data["area"]["options"], ["Arquitectura", "Diseño", "Urbanismo"])
            self.assertEqual(data["modalidad"]["kind"], "radio")
            self.assertEqual(data["modalidad"]["options"], ["Presencial", "Virtual"])
            self.assertEqual([box["x"] for box in data["modalidad"]["boxes"]], [44, 185])
            self.assertEqual(data["acepta"]["value"], "Off")
            self.assertFalse(doc.is_dirty)

    def test_edit_save_reopen_logical_values_and_visual_appearances(self):
        changes = dict(nombre="Ángela Díaz", correo="prueba@example.org", ciudad="Mocoa",
                       area="Diseño", modalidad="Virtual", notas="Taller\nMañana", acepta="Yes")
        with fitz.open("pdf", sample()) as doc:
            p = doc[0]
            before = p.get_pixmap().samples
            set_values(p, **changes)
            preview = p.get_pixmap().samples
            self.assertNotEqual(preview, before)
            saved = doc.tobytes(garbage=4, deflate=True)
        with fitz.open("pdf", saved) as doc:
            p = doc[0]
            self.assertEqual(p.get_pixmap().samples, preview)
            self.assertEqual(doc.is_form_pdf, 8)
            self.assertEqual(len(list(p.widgets())), 9)
            values = by_name(p)
            for name, expected in changes.items():
                self.assertEqual(values[name]["value"], expected)
            self.assertIn("Ángela Díaz", p.get_text())
            self.assertIn("Mocoa", p.get_text())
            self.assertNotIn("Bogotá", p.get_text())
            self.assertIn("Taller\nMañana", p.get_text())
            self.assertLess(p.get_pixmap().pixel(500, 310)[0], 220)
            for widget in p.widgets():
                if widget.field_name == "modalidad":
                    ref = widget.rb_parent
                    self.assertEqual(doc.xref_get_key(ref, "V"), ("name", "/Virtual"))
                    state = "Off" if widget.rect.x0 == 44 else "Virtual"
                    self.assertEqual(doc.xref_get_key(widget.xref, "AS"), ("name", "/" + state))
                    path = "AP/N/" + state
                elif widget.field_name == "acepta":
                    self.assertEqual(doc.xref_get_key(widget.xref, "V"), ("name", "/Yes"))
                    self.assertEqual(doc.xref_get_key(widget.xref, "AS"), ("name", "/Yes"))
                    path = "AP/N/Yes"
                else:
                    expected = {"codigo": "EV-2026", **changes, "area": "DIS"}[widget.field_name]
                    self.assertEqual(doc.xref_get_key(widget.xref, "V"), ("string", expected))
                    if widget.field_name == "area":
                        self.assertEqual(doc.xref_get_key(widget.xref, "I"), ("array", "[1]"))
                    path = "AP/N"
                typ, ref = doc.xref_get_key(widget.xref, path)
                self.assertEqual(typ, "xref")
                self.assertTrue(doc.xref_stream(int(ref.split()[0])))
            set_values(p, nombre="", notas="", ciudad="", area="", modalidad="Presencial", acepta="Off")
            with fitz.open("pdf", doc.tobytes()) as reopened:
                values = by_name(reopened[0])
                for name in ("nombre", "notas", "ciudad", "area"):
                    self.assertEqual(values[name]["value"], "")
                self.assertEqual(values["acepta"]["value"], "Off")
                self.assertEqual(values["modalidad"]["value"], "Presencial")
                self.assertNotIn("Ángela Díaz", reopened[0].get_text())

    def test_reject_invalid_batch_before_mutation(self):
        with fitz.open("pdf", sample()) as doc:
            p = doc[0]
            for name, bad in (("nombre", "T" * 65), ("acepta", True), ("codigo", "Otro"),
                              ("nombre", "Línea\nDos"), ("modalidad", "Otro"), ("ciudad", "Roma"),
                              ("area", "DIS"), ("acepta", "On"), ("nombre", "x\0y")):
                with self.subTest(name=name, bad=bad), self.assertRaises(ValueError):
                    set_values(p, correo="No debe quedar guardado", **{name: bad})
                self.assertEqual(by_name(p)["correo"]["value"], "")
            with self.assertRaises(ValueError):
                forms.apply(p, {"otro-id": "valor"})
            with self.assertRaises(ValueError):
                forms.apply(p, [])
            self.assertFalse(doc.is_dirty)

    def test_page_reordering_and_garbage_collection(self):
        with fitz.open("pdf", sample()) as doc:
            key = by_name(doc[0])["nombre"]["id"]
            doc.new_page()
            doc.move_page(1, 0)
            self.assertEqual(forms.extract(doc[0]), [])
            self.assertEqual(by_name(doc[1])["nombre"]["id"], key)
            forms.apply(doc[1], {key: "Marta"})
            with fitz.open("pdf", doc.tobytes(garbage=4)) as reopened:
                field = by_name(reopened[1])["nombre"]
                self.assertEqual((field["id"], field["value"]), (key, "Marta"))

    def test_create_in_rotated_cropped_and_scaled_coordinates(self):
        for angle in (0, 90, 180, 270):
            with self.subTest(angle=angle), fitz.open() as source:
                p = source.new_page(width=520, height=450)
                p.set_cropbox(fitz.Rect(17, 24, 500, 410))
                source.xref_set_key(p.xref, "UserUnit", "2")
                p = source.reload_page(p)
                p.set_rotation(angle)
                new = [
                    dict(name="Persona", kind="text", value="Nicolás", required=True, x=30, y=80, w=220, h=38),
                    dict(name="Check", kind="checkbox", value="Yes", x=40, y=138, w=18, h=18),
                    dict(name="Notas", kind="text", multiline=True, value="A\nB", x=30, y=190, w=220, h=84),
                ]
                forms.create(p, new)
                with fitz.open("pdf", source.tobytes(garbage=4)) as doc:
                    page = doc[0]
                    self.assertEqual(page.rotation, angle)
                    fields = by_name(page)
                    self.assertEqual(doc.xref_get_key(doc.pdf_catalog(), "AcroForm/DR/Font/Helv")[0], "xref")
                    self.assertTrue(fields["Persona"]["required"])
                    self.assertTrue(fields["Notas"]["multiline"])
                    self.assertIn("Nicolás", page.get_text())
                    for item in new:
                        for key in ("value", "x", "y", "w", "h", "kind"):
                            self.assertEqual(item[key], fields[item["name"]][key])
                    set_values(page, Persona="Tomás", Check="Off")
                    self.assertIn("Tomás", page.get_text())
                    self.assertEqual(by_name(page)["Check"]["value"], "Off")

    def test_create_validates_names_in_whole_pdf_and_coordinates(self):
        with fitz.open("pdf", sample()) as doc:
            page = doc.new_page()
            valid = dict(kind="text", name="Nuevo", x=50, y=50, w=150, h=25)
            for params in ({"name": "Correo"}, {"name": "Nuevo"}, {"name": "   "}, {"name": "x.y"},
                           {"x": -5}, {"h": 2}, {"y": 838}, {"w": float("nan")}, {"kind": "signature"},
                           {"kind": "checkbox", "multiline": True}, {"value": "A\nB"}):
                invalid = {**valid, "name": "Segundo", **params}
                with self.subTest(params=params), self.assertRaises(ValueError):
                    forms.create(page, [valid, invalid])
                self.assertEqual(forms.extract(page), [])

    def test_choice_codes_combo_editable_and_script_not_executed(self):
        with fitz.open() as source:
            p = source.new_page()
            choices = [("CO", "Colombia"), ("MX", "México")]
            ref = _widget(p, "pais", "País", (15, 24, 250, 55), fitz.PDF_WIDGET_TYPE_COMBOBOX,
                          value="CO", flags=fitz.PDF_CH_FIELD_IS_EDIT, choices=choices)
            source.xref_set_key(ref, "AA", "<</V <</S /JavaScript /JS (event.rc = false;)>>>>")
            data = source.tobytes()
        with fitz.open("pdf", data) as doc:
            page = doc[0]
            field = by_name(page)["pais"]
            self.assertTrue(field["editable"])
            self.assertEqual(field["value"], "Colombia")
            set_values(page, pais="México")
            self.assertEqual(doc.xref_get_key(ref, "V"), ("string", "MX"))
            self.assertIn("México", page.get_text())
            self.assertEqual(doc.xref_get_key(ref, "AA/V/JS"), ("string", "event.rc = false;"))
            set_values(page, pais="Perú")
            self.assertEqual(doc.xref_get_key(ref, "V"), ("string", "Perú"))
            self.assertEqual(doc.xref_get_key(ref, "I")[0], "null")
            self.assertIn("Perú", page.get_text())

    def test_value_belongs_to_parent_when_widget_is_separate(self):
        with fitz.open() as source:
            page = source.new_page()
            ref = _widget(page, "persona", "Persona", (10, 40, 200, 70), fitz.PDF_WIDGET_TYPE_TEXT)
            parent = source.get_new_xref()
            source.update_object(parent, f"<< /T (nombre) /FT /Tx /V (Laura) /Kids [{ref} 0 R] >>")
            source.xref_set_key(ref, "Parent", f"{parent} 0 R")
            node = fitz.mupdf.pdf_load_object(fitz._as_pdf_document(source), ref)
            for key in ("T", "FT", "V"):
                fitz.mupdf.pdf_dict_dels(node, key)
            source.xref_set_key(source.pdf_catalog(), "AcroForm/Fields", f"[{parent} 0 R]")
            data = source.tobytes()
        with fitz.open("pdf", data) as doc:
            page = doc[0]
            self.assertEqual(by_name(page)["nombre"]["value"], "Laura")
            set_values(page, nombre="Julia")
            self.assertEqual(doc.xref_get_key(parent, "V"), ("string", "Julia"))
            self.assertEqual(doc.xref_get_key(ref, "V")[0], "null")
            self.assertIn("Julia", page.get_text())

    def test_orphan_duplicate_and_password_fields_do_not_leak_values(self):
        with fitz.open() as source:
            p = source.new_page()
            refs = [_widget(p, name, name, (20, 30 + i * 40, 180, 58 + i * 40), fitz.PDF_WIDGET_TYPE_TEXT,
                            value="Oculto") for i, name in enumerate(("A", "B", "C", "D"))]
            source.xref_set_key(refs[1], "T", "(A)")
            source.xref_set_key(refs[2], "Ff", str(fitz.PDF_TX_FIELD_IS_PASSWORD))
            source.xref_set_key(source.pdf_catalog(), "AcroForm/Fields",
                                "[" + " ".join(f"{ref} 0 R" for ref in refs[:3]) + "]")
            data = source.tobytes()
        with fitz.open("pdf", data) as doc:
            p = doc[0]
            fields = forms.extract(p)
            self.assertEqual(len(fields), 3)
            for field in fields:
                self.assertEqual(field["kind"], "unsupported")
                self.assertTrue(field["readOnly"])
                self.assertEqual(field["value"], "")
                with self.assertRaises(ValueError):
                    forms.apply(p, {field["id"]: "otro"})

    def test_xfa_and_multiselect(self):
        with fitz.open() as doc:
            p = doc.new_page()
            _widget(p, "m", "Lista", (20, 50, 120, 130), fitz.PDF_WIDGET_TYPE_LISTBOX,
                    flags=fitz.PDF_CH_FIELD_IS_MULTI_SELECT, choices=["A", "B"])
            self.assertEqual(by_name(p)["m"]["kind"], "unsupported")
            doc.xref_set_key(doc.pdf_catalog(), "AcroForm/XFA", "[]")
            with self.assertRaisesRegex(ValueError, "XFA"):
                forms.create(p, [dict(kind="text", name="Ejemplo", x=20, y=150, w=180, h=22)])
            self.assertIn("XFA", by_name(p)["m"]["reason"])


if __name__ == "__main__":
    unittest.main()
