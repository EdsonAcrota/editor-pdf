import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from PIL import Image
import app
from desktop import Desktop


class TestDesktop(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.file = Path("assets/demo.pdf").absolute()
        current = Desktop(self.root, [self.file])
        change = patch.object(app, "desktop", current)
        change.start()
        self.addCleanup(change.stop)
        self.client = app.app.test_client()

    def call(self, route, status=200, **kw):
        response = self.client.post("/api/desktop/" + route, headers={
            "X-Pliego": "1", "X-Pliego-Desktop": app.desktop.token
        }, **kw)
        self.assertEqual(response.status_code, status, response.get_json(silent=True))
        return response

    def test_local_access(self):
        result = self.client.post("/api/desktop/home", headers={"X-Pliego": "1"})
        self.assertEqual(result.status_code, 403)
        home = self.call("home").json
        key = home["start"][0]["id"]
        self.call("file", 404, json={"id": str(self.file)})
        self.assertEqual(self.call("file",json={"id":key}).data, self.file.read_bytes())
        self.call("forget",json={"id":key})
        self.assertFalse(self.call("home").json["recent"])
        self.assertTrue(self.file.exists())

    def test_stamps_survive_restart(self):
        buf = io.BytesIO()
        Image.new("RGBA",(5,5),"blue").save(buf,"PNG")
        buf.seek(0)
        entries = self.call("library", data={"id":"stamp","name":"Azul","png":(buf,"sello.png")}).json
        app.desktop = Desktop(self.root)
        self.assertEqual(self.call("library").json,entries)
        self.assertEqual(self.call("library",json={"remove":"stamp"}).json,[])

    def test_signed_recovery_disabled(self):
        raw = self.file.read_bytes()+b"\n% /ByteRange [0 123 456 12]\n"
        key = app.register_pdf(raw, "signed.pdf", "")["key"]
        self.addCleanup(app.documents.pop,key)
        self.call("snapshot",403,json={"key":key,"id":"draft"})
        self.assertFalse(self.call("home").json["drafts"])
