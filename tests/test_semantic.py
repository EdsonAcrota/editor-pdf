import unittest
from unittest.mock import patch

import semantic


class LocalSearch(unittest.TestCase):
    @patch("ai_engine.ollama_request")
    @patch("semantic.models", return_value=["local"])
    def test_rank(self, models, post):
        post.side_effect = [{"capabilities": ["embedding"]},
                            {"embeddings": [[0, 2], [1, 0], [0, 5], [1, 1]]}]
        results = semantic.search("local", "casa", ["sillas", "vivienda", "ventana"])
        self.assertEqual([r["index"] for r in results], [1, 2, 0])
        self.assertEqual(results[0]["score"], 1)

    @patch("ai_engine.ollama_request")
    @patch("semantic.models", return_value=["alias"])
    def test_no_remote_inference(self, models, post):
        post.return_value = {"capabilities": ["embedding"], "remote_host": "https://ollama.com"}
        with self.assertRaises(ValueError):
            semantic.search("alias", "consulta", ["documento privado"])
        self.assertEqual(post.call_count, 1)
        self.assertNotIn("privado", str(post.call_args))
        with self.assertRaises(ValueError):
            semantic.search("otro", "consulta", ["privado"])
        self.assertEqual(post.call_count, 1)
