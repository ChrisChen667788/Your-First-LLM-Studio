"""No model weights, network requests or gateway server needed."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from scripts import local_model_gateway as gateway


class GatewayToolApprovalTest(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        for name, value in (("WORKSPACE_ROOT", self.root), ("pending_confirmations", {})):
            change = patch.object(gateway, name, value)
            change.start()
            self.addCleanup(change.stop)
        self.request = gateway.ChatCompletionsRequest(
            model="offline", messages=[gateway.ChatMessage(role="user", content="Write a note.")]
        )
        self.arguments = {"path": "notes/test.txt", "content": "one", "mode": "append"}
        self.action = {"type": "tool", "tool_name": "write_file", "arguments": self.arguments}
        self.usage = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}

    def test_model_loop_stops_before_sending_confirmation_back_to_model(self):
        with patch.object(gateway, "generate_with_usage", return_value=(json.dumps(self.action), self.usage)) as generate, \
                patch.object(gateway, "append_tool_result") as send:
            _, runs, _, _ = gateway.run_local_tool_loop("offline", None, None, self.request)
            self.assertEqual(generate.call_count, 1)
            send.assert_not_called()
        proposal = json.loads(runs[0]["output"])
        self.assertEqual(proposal["status"], "confirmation_required")
        self.assertFalse((self.root / "notes").exists())
        self.arguments["confirmationToken"] = proposal["confirmationToken"]
        with patch.object(gateway, "generate_with_usage", return_value=(json.dumps(self.action), self.usage)):
            with self.assertRaisesRegex(ValueError, "operator"):
                gateway.run_local_tool_loop("offline", None, None, self.request)
        self.assertFalse((self.root / "notes").exists())
        request = gateway.DirectToolRequest("write_file", self.arguments)
        receipt = gateway.run_direct_tool(request)
        self.assertEqual(json.loads(receipt["output"])["status"], "written")
        self.assertNotIn("confirmationToken", receipt["input"])
        self.assertEqual(json.loads(gateway.run_direct_tool(request)["output"])["status"], "error")
        self.assertEqual((self.root / self.arguments["path"]).read_text(), "one")

    def test_forced_action_stops_and_rejection_never_claims_success_twice(self):
        with patch.object(gateway, "FORCED_TOOL_MODELS", {"offline"}), \
                patch.object(gateway, "infer_forced_tool_action", return_value=self.action), \
                patch.object(gateway, "generate_with_usage") as generate:
            _, runs, _, _ = gateway.run_local_tool_loop("offline", None, None, self.request)
            generate.assert_not_called()
        token = json.loads(runs[0]["output"])["confirmationToken"]
        request = gateway.RejectConfirmationRequest(token)
        for expected in ("rejected_by_user", "unknown"):
            receipt = gateway.reject_direct_confirmation(request)
            self.assertEqual(json.loads(receipt["output"])["status"], expected)
            self.assertNotIn(token, json.dumps(receipt))
        self.assertFalse((self.root / "notes").exists())

    def test_changed_arguments_and_file_contents_are_not_approved(self):
        token = json.loads(gateway.tool_write_file(self.arguments))["confirmationToken"]
        with self.assertRaisesRegex(ValueError, "does not match"):
            gateway.tool_write_file({**self.arguments, "confirmationToken": token, "createDirectories": False})
        self.assertFalse((self.root / "notes").exists())
        (self.root / "notes").mkdir()
        path = self.root / self.arguments["path"]
        path.write_text("external")
        with self.assertRaisesRegex(ValueError, "does not match"):
            gateway.tool_write_file({**self.arguments, "confirmationToken": token})
        self.assertEqual(path.read_text(), "external")

    def test_failed_preview_only_writes_the_reviewed_repair(self):
        path = self.root / "file.txt"
        path.write_text("old\n")
        args = {"patch": "--- a/file.txt\n+++ b/file.txt\n@@ -1,99 +1,99 @@\n-old\n+new\n"}
        with patch.object(gateway, "run_patch_command", return_value={"ok": False}) as preview:
            disabled = json.loads(gateway.tool_apply_patch({**args, "attemptAutoRepair": False}))
            self.assertEqual(disabled["status"], "dry_run_failed")
            proposal = json.loads(gateway.tool_apply_patch(args))
            self.assertIn("+new", proposal["repairPatch"])
            self.assertEqual(path.read_text(), "old\n")
            receipt = json.loads(gateway.tool_apply_patch({**args, "confirmationToken": proposal["confirmationToken"]}))
            self.assertEqual(receipt["status"], "patched_after_repair")
            self.assertEqual(path.read_text(), "new\n")
            self.assertTrue(all(call.args[2] is True for call in preview.call_args_list))

    def test_write_flags_in_inspection_commands_require_an_operator(self):
        for command in ("sed -i -e s/red/blue/ task.txt", "eslint src --fix", "git branch example"):
            self.assertTrue(gateway.classify_command(command).get("requiresConfirmation"))
