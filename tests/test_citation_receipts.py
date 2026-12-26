import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from scripts import local_model_gateway as gateway


class CitationReceiptTests(unittest.TestCase):
    def test_submitted_and_evaluated_tokens_come_from_same_render(self):
        ids = [41, 42, 43]
        tokenizer = SimpleNamespace(apply_chat_template=lambda *a, **k: "题面",
                                    encode=lambda *a, **k: ids, bos_token=None)
        for observed, truncated in [(2, True), (3, False), (4, None), (None, None)]:
            def generate(*args, **kwargs):
                self.assertEqual(kwargs["prompt"], ids)
                yield SimpleNamespace(text="答", prompt_tokens=observed, finish_reason="stop")

            with self.subTest(observed=observed), patch.object(gateway, "get_mlx_runtime",
                                                               return_value=(None, None, generate)):
                rows = list(gateway.stream_plain_completion(object(), tokenizer, "fixture", "fixture", [], 8,
                                                            personal_benchmark=True))
                metric = json.loads(rows[-1])["measurement"]
                self.assertEqual(metric["submitted_input_tokens"], 3)
                self.assertIs(metric["input_truncated"], truncated)

    def test_fixed_mode_requires_bound_weight_template_and_no_adapter(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp) / "models--example"
            snap = root / "snapshots" / "pin"
            snap.mkdir(parents=True)
            blobs = root / "blobs"
            blobs.mkdir()
            checksum = hashlib.sha256(b"fixture").hexdigest()
            weight = blobs / checksum
            weight.write_bytes(b"fixture")
            (snap / "model.safetensors").symlink_to(weight)
            tokenizer = SimpleNamespace(chat_template="fixture")
            receipt = {("models--example", "pin"): (checksum, checksum)}
            with patch.object(gateway, "FIXED_STANDARD_SNAPSHOTS", receipt):
                self.assertTrue(gateway.fixed_standard_mode(snap, tokenizer, None))
                self.assertFalse(gateway.fixed_standard_mode(snap, tokenizer, "different adapter"))
                self.assertFalse(gateway.fixed_standard_mode(snap, SimpleNamespace(chat_template="x"), None))
                weight.write_bytes(b"altered")
                self.assertFalse(gateway.fixed_standard_mode(snap, tokenizer, None))
                (snap / "model.safetensors").unlink()
                self.assertFalse(gateway.fixed_standard_mode(snap, tokenizer, None))
