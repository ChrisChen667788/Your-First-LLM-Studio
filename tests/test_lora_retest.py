import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from scripts.lora_retest import CASES, audit_cases


class HoldoutAudit(unittest.TestCase):
    def test_multilingual_holdout_audits_translations_and_rejects_invalid_language_labels(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "train.jsonl").write_text(json.dumps({"sourceGroupId": "translated-dispatch"}))
            sample = Path(__file__).resolve().parents[1] / "docs/examples/lora-multilingual.json"
            rows = json.loads(sample.read_text(encoding="utf8"))
            self.assertEqual(audit_cases(rows, root, None)["overlap"], ["dispatch-en", "dispatch-zh"])
            for language in ["zh_CN", "EN", "ja\n", "und", "zxx", "mul", "", None]:
                with self.assertRaisesRegex(ValueError, "Invalid holdout"):
                    audit_cases([dict(rows[0], language=language)], root, None)

    def test_training_text_and_selection_group_overlap_are_both_detected(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "train.jsonl").write_text(json.dumps({"prompt": CASES[0]["material"].replace("110", "１１０")}))
            (root / "valid.jsonl").write_text(json.dumps({"prompt": "different", "meta": {"sourceGroupId": CASES[2]["source"]}}))
            result = audit_cases(CASES, root, None)
            self.assertEqual(result, {"train": 1, "validation": 1, "overlap": ["refund", "repair"]})

    def test_normalized_duplicate_material_is_rejected_before_loading_weights(self):
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            audit_cases([*CASES, {**CASES[0], "id": "repeated"}], Path("."), None)

    def test_translation_and_normalized_groups_are_not_independent(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "train.jsonl").write_text(json.dumps({"prompt":"translation", "meta":{"originalSourceGroupId": "  "+CASES[0]["source"]+"  "}}))
            (root / "valid.jsonl").write_text(json.dumps({"prompt":"other", "sourceGroupId":" "+CASES[1]["source"]+" "}))
            self.assertEqual(audit_cases(CASES, root, None)["overlap"], sorted(c["id"] for c in CASES[:2]))

    def test_source_aliases_and_quoted_messages_contaminate_the_whole_group(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            cases = [
                {**CASES[0], "material": '她说："请退款"\n商品编号 001'},
                {**CASES[1], "originalSourceGroupId": CASES[0]["source"]},
                CASES[2],
            ]
            train = root / "train.jsonl"
            for row in [
                {"messages": [{"role": "user", "content": "问题：" + cases[0]["material"]}]},
                {"sourceGroupId": cases[1]["source"]},
                {"sourceGroupId": "different", "meta": {"sourceGroupId": cases[0]["source"]}},
            ]:
                train.write_text(json.dumps(row), encoding="utf-8")
                self.assertEqual(audit_cases(cases, root, None)["overlap"], ["pickup", "refund"])
            train.write_text('{"sourceGroupId":"a","sourceGroupId":"b"}', encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "Duplicate"):
                audit_cases(cases, root, None)

    def test_input_tokens_match_bos_policy_and_observed_generation_counts(self):
        from types import SimpleNamespace
        from scripts.lora_retest import decode_record, digest_json, encode_prompt

        tok = SimpleNamespace(bos_token="<bos>", encode=lambda _, add_special_tokens: [1, 2] if add_special_tokens else [2])
        self.assertEqual(encode_prompt(tok, "<bos>hi"), [2])
        tokens = encode_prompt(tok, "hi")
        self.assertEqual(tokens, [1, 2])
        part = SimpleNamespace(prompt_tokens=2, generation_tokens=8)
        self.assertEqual(decode_record(tokens, part, .3, 80)["inputSha256"], digest_json(tokens))
        for count, length in [(1, 8), (2, 0), (2, 81)]:
            with self.assertRaises(ValueError):
                decode_record(tokens, SimpleNamespace(prompt_tokens=count, generation_tokens=length), .3, 80)
