import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import pymupdf as fitz

import app
import pdf_notes
from desktop import Desktop


class TestNotes(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.file = self.root / "Práctica.pdf"
        self.md = self.file.with_suffix(".notas.md")
        with fitz.open() as pdf:
            p = pdf.new_page()
            p.insert_text((80, 100), "Original")
            p.add_text_annot((40, 40), "Externo")
            p.set_rotation(90)
            pdf.new_page()
            pdf.save(self.file)
        env = patch.object(app, "desktop", Desktop(self.root))
        env.start()
        self.addCleanup(env.stop)
        self.client = app.app.test_client()
        self.note = dict(page="0", text="Medición ñ", quote="Original", id="abc", color="blue",
                         boxes=[dict(x=.2, y=.25, w=.1, h=.03)])
        self.open()

    def open(self):
        self.key = app.register_pdf(self.file.read_bytes(), self.file.name, "")["key"]
        self.addCleanup(app.documents.pop, self.key)
        session = app.documents[self.key]
        app.desktop.bind(session, app.desktop.remember([self.file])[0]["id"])
        self.pages = [dict(src=i, items=[], hidden=[]) for i in range(2)]

    def call(self, action, status=200, **args):
        response = self.client.post("/api/desktop/" + action, headers={
            "X-Pliego": "1", "X-Pliego-Desktop": app.desktop.token
        }, json=dict(key=self.key, pages=self.pages, page=0, **args))
        self.assertEqual(response.status_code, status, response.json)
        return response.json

    def test_roundtrip(self):
        point = dict(self.note, id="pin", page="1", boxes=[dict(x=.7, y=.5, w=0, h=0)])
        self.call("notes", notes=[self.note, point])
        self.assertIn("Medición ñ", self.md.read_text("utf8"))
        self.call("save")
        self.call("save")
        with fitz.open(self.file) as pdf:
            self.assertEqual([a.type[1] for p in pdf for a in p.annots()], ["Text", "Highlight", "Text"])
        app.desktop = Desktop(self.root / "fresh")
        self.open()
        self.assertEqual(self.call("reading")["notes"], [self.note, point])
        self.call("notes", notes=[])
        self.call("save")
        with fitz.open(self.file) as pdf:
            self.assertEqual([a.info["content"] for p in pdf for a in p.annots()], ["Externo"])

    def test_conflicts(self):
        self.call("notes", notes=[self.note])
        self.md.write_text("Otro editor")
        self.assertTrue(self.call("notes", notes=[])["warning"])
        self.assertEqual(self.md.read_text(), "Otro editor")
        self.file.write_bytes(b"cambio")
        self.call("save", 422)
        self.assertEqual(self.file.read_bytes(), b"cambio")

    def test_signed_copy(self):
        signed = self.file.read_bytes() + b"\n% /ByteRange [0 123 456 12]\n"
        self.file.write_bytes(signed)
        self.open()
        self.call("notes", notes=[self.note])
        self.call("save", 403)
        copy = self.root / "copia.pdf"
        with patch("desktop.choose_files", return_value=[copy]):
            self.call("save", confirmed=True)
        self.assertEqual(self.file.read_bytes(), signed)
        self.assertTrue(copy.with_suffix(".notas.md").exists())
        with fitz.open(copy) as pdf:
            self.assertEqual([n for p in pdf for _, n in pdf_notes.owned(p)], [self.note])

    def test_copy_order(self):
        before = self.file.read_bytes()
        self.call("notes", notes=[self.note])
        self.pages.reverse()
        copy = self.root / "copia.pdf"
        with patch("desktop.choose_files", return_value=[copy]):
            self.call("save", asCopy=True)
        self.assertEqual(before, self.file.read_bytes())
        self.assertEqual(self.call("reading")["notes"], [self.note])
        self.assertIn("Página 2", copy.with_suffix(".notas.md").read_text("utf8"))
        with fitz.open(copy) as pdf:
            self.assertEqual([n["page"] for p in pdf for _, n in pdf_notes.owned(p)], ["1"])
