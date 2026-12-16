import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from app import app, translation_chunks


class TranslationTests(unittest.TestCase):
    def test_chunks_prefer_sentences_and_preserve_unicode(self):
        text = "First sentence. Next sentence. " + "é" * 24
        chunks = list(translation_chunks(text, limit=21))
        self.assertEqual(chunks[:2], ["First sentence.", "Next sentence."])
        self.assertEqual("".join(chunks[2:]), "é" * 24)
        self.assertTrue(all(len(part.encode()) <= 21 for part in chunks))

    @patch("app.lookup")
    @patch("app.HTTPSConnection")
    def test_only_selection_sent_in_order(self, https, lookup):
        conn = https.return_value
        response = conn.getresponse.return_value
        response.status = 200
        response.read.side_effect = [b'[[["Uno."],[" Dos."]]]', b'[[["Tres."]]]']
        first = "Water " * 182 + "flows."
        payload = {"key": "private", "text": first + " Three."}
        result = app.test_client().post("/api/translate", headers={"X-Pliego": "1"}, json=payload)
        lookup.assert_called_once_with("private")
        self.assertEqual(result.json, {"text": "Uno. Dos. Tres."})
        urls = [call.args[1] for call in conn.request.call_args_list]
        self.assertEqual([parse_qs(urlsplit(url).query)["q"][0] for url in urls], [first, "Three."])
        self.assertNotIn("private", "".join(urls))
        conn.close.assert_called_once()

    @patch("app.lookup")
    @patch("app.HTTPSConnection")
    def test_connection_failure(self, https, lookup):
        https.return_value.request.side_effect = TimeoutError()
        result = app.test_client().post("/api/translate", headers={"X-Pliego": "1"}, json={"key": "test", "text": "Rain."})
        self.assertEqual(result.status_code, 502)
        https.return_value.close.assert_called_once()

    @patch("app.sys.platform", "win32")
    @patch("app.subprocess.CREATE_NO_WINDOW", 0, create=True)
    @patch.dict("app.os.environ", {"SystemRoot": "C:/Windows"})
    @patch("app.lookup")
    @patch("app.HTTPSConnection", side_effect=FileNotFoundError)
    @patch("app.subprocess.run")
    def test_windows_fallback_keeps_selection_out_of_command(self, run, https, lookup):
        run.return_value.stdout = b'[[["validado"]]]'
        result = app.test_client().post("/api/translate", headers={"X-Pliego": "1"},
                                        json={"key": "test", "text": "validated"})
        self.assertEqual(result.json, {"text": "validado"})
        self.assertNotIn("validated", str(run.call_args.args))
        self.assertIn(b"q=validated", run.call_args.kwargs["input"])
