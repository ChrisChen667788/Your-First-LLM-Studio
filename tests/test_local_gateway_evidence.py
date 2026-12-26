import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from scripts import local_model_gateway as gateway


class GatewayEvidenceTests(unittest.TestCase):
    def test_weight_and_tokenizer_fingerprints_follow_content(self):
        self.assertIsNone(gateway.tokenizer_fingerprint(object()))
        backend = SimpleNamespace(to_str=lambda: "v1")
        tokenizer = SimpleNamespace(_tokenizer=SimpleNamespace(backend_tokenizer=backend))
        before = gateway.tokenizer_fingerprint(tokenizer)
        self.assertEqual(len(before), 64)
        backend.to_str = lambda: "v2"
        self.assertNotEqual(before, gateway.tokenizer_fingerprint(tokenizer))
        with tempfile.TemporaryDirectory() as directory:
            def identify():
                return gateway.benchmark_weight_digest(directory, gateway.model_directory_stamp(directory))
            self.assertIsNone(identify())
            weight = Path(directory, "model.safetensors")
            weight.write_bytes(b"v1")
            first = identify()
            self.assertEqual(len(first), 64)
            weight.write_bytes(b"v2")
            self.assertNotEqual(first, identify())
            Path(directory, "second.safetensors").write_bytes(b"v1")
            self.assertNotEqual(first, identify())

    def test_registry_and_loaded_mixed_precision_do_not_infer_qat_from_names(self):
        with tempfile.TemporaryDirectory(prefix="example-qat-4bit") as root:
            config = Path(root, "config.json")
            for spec, label in [
                ({"bits": 4}, "4-bit"),
                ({"bits": 4, "x": {"bits": 8}, "y": {"bits": 8}}, "4-bit + 8-bit"),
                ({"bits": 8, "x": {"bits": 4}}, "8-bit + 4-bit"),
                ({"bits": 4, "x": {"bits": False}}, None),
                ({}, None),
            ]:
                config.write_text(json.dumps({"quantization": spec}))
                with patch.object(gateway, "refresh_model_repos"), patch.object(
                    gateway, "MODEL_METADATA", {"test-qat-4bit": {"source_path": root}}
                ):
                    self.assertEqual(gateway.list_models()["data"][0]["quantization"], label)
                self.assertEqual(gateway.describe_loaded_weights(root, None, None).get("quantization"), label)

    def test_text_context_ceiling_excludes_vision_and_invalid_values(self):
        with tempfile.TemporaryDirectory() as directory:
            for flat, nested, expected in [(None, 262144, 262144), (8192, 4096, 4096), (True, -1, None)]:
                Path(directory, "config.json").write_text(json.dumps({
                    "max_position_embeddings": flat,
                    "text_config": {"max_position_embeddings": nested},
                    "vision_config": {"max_position_embeddings": 4},
                }))
                evidence = gateway.describe_loaded_weights(directory, None, None)
                self.assertEqual(evidence.get("model_context_limit"), expected)

    def test_qwen35_targets_keep_their_own_identities_and_thinking_is_opt_in(self):
        self.assertNotIn("local-qwen3-0.6b", gateway.BASE_MODEL_REPOS)
        self.assertNotIn("local-qwen3-4b-4bit", gateway.BASE_MODEL_REPOS)
        for alias in ("local-qwen35-0.8b-4bit", "local-qwen35-4b-4bit"):
            self.assertIn(alias, gateway.BASE_MODEL_REPOS)
            request = gateway.ChatCompletionsRequest(model=alias, messages=[])
            self.assertEqual(gateway.extract_chat_template_kwargs(request), {"enable_thinking": False})
            request.extra_body = {"chat_template_kwargs": {"enable_thinking": True}}
            self.assertEqual(gateway.extract_chat_template_kwargs(request), {"enable_thinking": True})

    def test_runtime_adapter_inherits_qwen35_template_only_for_matching_bases(self):
        with patch.dict(gateway.MODEL_METADATA, {
            "local-ft-probe": {"base_alias": "local-qwen35-0.8b-4bit"},
            "local-ft-other": {"base_alias": "local-unrelated-model"},
        }):
            self.assertEqual(gateway.default_chat_template_kwargs("local-ft-probe"), {"enable_thinking": False})
            self.assertEqual(gateway.default_chat_template_kwargs("local-ft-other"), {})

    def test_gemma_e4b_is_discovered_from_an_installed_mlx_directory(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            model = root / "mlx-community" / "gemma-4-E4B-it-qat-4bit"
            model.mkdir(parents=True)
            for name in ("config.json", "tokenizer.json", "model.safetensors"):
                (model / name).touch()
            with patch.object(gateway, "list_local_model_scan_roots", return_value=[root]):
                aliases = gateway.discover_local_installed_model_paths()
            alias = "local-gemma-4-e4b-it-qat-4bit"
            self.assertEqual(aliases[alias]["repo"], str(model))
            request = gateway.ChatCompletionsRequest(model=alias, messages=[])
            self.assertEqual(gateway.extract_chat_template_kwargs(request), {"enable_thinking": False})
            request.extra_body = {"chat_template_kwargs": {"enable_thinking": True}}
            self.assertEqual(gateway.extract_chat_template_kwargs(request), {"enable_thinking": True})

    def test_adapter_uses_the_same_cached_base_as_plain_generation(self):
        with tempfile.TemporaryDirectory() as d:
            manifest = Path(d) / "runtime-attachments.json"
            manifest.write_text(json.dumps([{
                "alias": "local-lora-check", "adapterPath": d,
                "baseModelRef": "example/Model-MLX",
            }]))
            with patch.object(gateway, "RUNTIME_ATTACHMENTS_FILE", manifest), patch.object(
                gateway, "find_cached_repo_snapshot", return_value=Path(d)
            ):
                entry, = gateway.discover_attached_adapter_runtimes().values()
                self.assertEqual(entry["repo"], d)

    def test_visible_deltas_match_for_every_delimiter_boundary(self):
        self.assertEqual(gateway.default_chat_template_kwargs("local-gemma-4-e4b-it-qat-4bit"), {"enable_thinking": False})
        raw = "开<think>甲</think><thinking>乙</thinking><|channel>thought丙<channel|>尾<3"
        self.assertEqual(gateway.finalize_visible_content("<think>未结束"), "")
        self.assertEqual(gateway.finalize_visible_content(raw), "开尾<3")
        for cut in range(len(raw) + 1):
            stream = gateway.VisibleAnswerStream()
            self.assertEqual(stream.push(raw[:cut]) + stream.push(raw[cut:]) + stream.finish(), "开尾<3")
        stream = gateway.VisibleAnswerStream()
        self.assertEqual("".join(stream.push(c) for c in raw) + stream.finish(), "开尾<3")

    def test_personal_evaluation_keeps_an_empty_visible_answer_with_its_stop_reason(self):
        tokenizer = SimpleNamespace(apply_chat_template=lambda *a, **kw: "题", encode=list)
        events = [SimpleNamespace(text=part, generation_tokens=i + 1, finish_reason=None)
                  for i, part in enumerate(["<thi", "nk>", "隐藏内容"])]
        events[-1].finish_reason = "length"
        with patch.object(gateway, "get_mlx_runtime", return_value=(None, None, lambda *a, **kw: events)), patch.object(
            gateway, "generate_with_usage", side_effect=AssertionError("Unexpected second generation")
        ):
            output = [json.loads(line) for line in gateway.stream_plain_completion(
                object(), tokenizer, "model", "repo", [], 3, personal_benchmark=True)]
        self.assertEqual([e["type"] for e in output], ["done"])
        self.assertEqual((output[0]["content"], output[0]["finish_reason"]), ("", "length"))
        self.assertEqual(output[0]["usage"]["completion_tokens"], 3)

    def test_failed_model_load_does_not_leave_a_queued_stream(self):
        request = gateway.ChatCompletionsRequest.from_payload({"model": "missing", "messages": [{"role": "user", "content": "题"}]})
        with patch.object(gateway, "queued_requests", 0), patch.object(
            gateway, "get_loaded_runtime", side_effect=RuntimeError("unavailable")
        ):
            with self.assertRaises(RuntimeError):
                gateway.chat_completions_stream(request)
            self.assertEqual(gateway.queued_requests, 0)

    def test_large_output_is_opt_in_on_the_managed_personal_benchmark_stream(self):
        payload = {"model": "fixture", "messages": [{"role": "user", "content": "测试"}], "max_tokens": 16384}
        with self.assertRaises(gateway.HTTPException):
            gateway.ChatCompletionsRequest.from_payload(payload, managed_stream=True)
        payload["personal_benchmark"] = True
        with self.assertRaises(gateway.HTTPException):
            gateway.ChatCompletionsRequest.from_payload(payload)
        self.assertEqual(gateway.ChatCompletionsRequest.from_payload(payload, managed_stream=True).max_tokens, 16384)
        payload["max_tokens"] = 16385
        with self.assertRaises(gateway.HTTPException):
            gateway.ChatCompletionsRequest.from_payload(payload, managed_stream=True)
        payload["max_tokens"] = 2048
        self.assertEqual(gateway.ChatCompletionsRequest.from_payload(payload).max_tokens, 2048)

    def test_discovery_binds_the_installed_snapshot_in_a_secondary_cache(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            cache = root / "models--example--Test-MLX"
            snapshot = cache / "snapshots" / "installed"
            snapshot.mkdir(parents=True)
            for name in ("config.json", "tokenizer.json", "model.safetensors"):
                (snapshot / name).touch()
            (cache / "snapshots" / "partial").mkdir()
            with patch.object(gateway, "list_huggingface_cache_roots", return_value=[root]):
                entry, = gateway.discover_cached_model_repos().values()
            self.assertEqual(entry["repo"], str(snapshot))
            self.assertEqual(entry["repo_id"], "example/Test-MLX")

    def test_stream_identifies_the_bound_model_and_reports_observed_termination(self):
        for reason in ("stop", "length", None):
            with self.subTest(reason=reason):
                response = SimpleNamespace(text="上海", prompt_tokens=8, generation_tps=21.75, generation_tokens=1, finish_reason=reason)
                tokenizer = SimpleNamespace(apply_chat_template=lambda *a, **kw: "题", encode=list)
                with patch.object(gateway, "loaded_alias", "another-model"), patch.object(
                    gateway, "get_mlx_runtime", return_value=(None, None, lambda *a, **kw: [response])
                ):
                    events = [json.loads(line) for line in gateway.stream_plain_completion(
                        object(), tokenizer, "requested-model", "repo/snapshot-A", [], 1
                    )]
                self.assertTrue(all(event["model"] == "requested-model" for event in events))
                self.assertEqual(events[-1]["repo"], "repo/snapshot-A")
                self.assertEqual(events[-1]["content"], "上海")
                self.assertEqual(events[-1]["finish_reason"], reason)
                self.assertEqual(events[-1]["measurement"]["input_tokens"], 8)
                self.assertEqual(events[-1]["measurement"]["native_decode_tps"], 21.75)
                self.assertIsNone(events[-1]["measurement"]["mlx_peak_bytes"])

    def test_shard_and_adapter_sizes_include_only_complete_weight_sets(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            (root / "config.json").write_text('{"num_active_parameters": 3000000000}')
            (root / "model.safetensors.index.json").write_text(json.dumps({"weight_map": {
                "gate": "one.safetensors", "shared": "one.safetensors", "experts": "two.safetensors",
            }}))
            (root / "one.safetensors").write_bytes(b"abc")
            adapter = root / "lora"
            adapter.mkdir()
            (adapter / "adapters.safetensors").write_bytes(b"x")
            partial = gateway.describe_loaded_weights(root, object(), adapter)
            self.assertNotIn("weight_file_bytes", partial)
            self.assertEqual(partial["active_parameters"], 3000000000)
            (root / "two.safetensors").write_bytes(b"12345")
            measured = gateway.describe_loaded_weights(root, object(), adapter)
            self.assertEqual(measured["weight_file_bytes"], 9)
            self.assertNotIn("total_parameters", measured)

    def test_personal_context_is_enforced_and_inert_template_switch_remains_unknown(self):
        model = object()
        tokenizer = SimpleNamespace(apply_chat_template=lambda *a, **kw: "abc", encode=lambda s, **kw: [1, 2, 3])
        chunk = SimpleNamespace(text="答", generation_tokens=1, prompt_tokens=3, finish_reason="stop")
        with patch.multiple(gateway, loaded_model=model, loaded_metrics={"model_context_limit": 8}), patch.object(
            gateway, "get_mlx_runtime", return_value=(None, None, lambda *a, **kw: [chunk])
        ):
            final = [json.loads(v) for v in gateway.stream_plain_completion(
                model, tokenizer, "base", "repo", [], 4, {"enable_thinking": False}, True, 64)][-1]
            self.assertEqual(final["effective_context_window"], 8)
            self.assertIsNone(final["effective_thinking_mode"])
            with self.assertRaisesRegex(gateway.HTTPException, "effective context window"):
                gateway.stream_plain_completion(model, tokenizer, "base", "repo", [], 6, None, True, 64)

    def test_same_adapter_directory_changed_bytes_force_reload(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            (root / "adapter_config.json").write_text("{}")
            weight = root / "adapters.safetensors"
            weight.write_bytes(b"first")
            loads = []
            def load(*args, **kwargs):
                loads.append(kwargs["adapter_path"])
                return object(), object()
            with patch.object(gateway, "refresh_model_repos"), patch.object(
                gateway, "get_mlx_runtime", return_value=(None, load, None)
            ), patch.multiple(gateway, loaded_alias=None, loaded_artifact=None, loaded_model=None, loaded_tokenizer=None,
                              MODEL_REPOS={"a": "repo"}, MODEL_METADATA={"a":{"adapter_path":str(root), "adapter_job_id":"training"}}):
                gateway.get_loaded_runtime("a")
                first = gateway.loaded_metrics["adapter_digest"]
                weight.write_bytes(b"other")
                gateway.get_loaded_runtime("a")
                self.assertNotEqual(first,gateway.loaded_metrics["adapter_digest"])
                self.assertEqual(len(loads), 2)

    def test_rebinding_an_alias_loads_the_new_weights_once(self):
        loads = []

        def load(repo, **kwargs):
            loads.append((repo, kwargs.get("adapter_path")))
            return object(), object()

        with patch.object(gateway, "refresh_model_repos"), patch.object(
            gateway, "get_mlx_runtime", return_value=(None, load, None)
        ), patch.multiple(
            gateway, loaded_alias=None, loaded_artifact=None, loaded_model=None, loaded_tokenizer=None,
            MODEL_REPOS={"candidate": "repo/Q4"}, MODEL_METADATA={"candidate": {}},
        ):
            first = gateway.get_loaded_runtime("candidate")
            self.assertEqual(first, gateway.get_loaded_runtime("candidate"))
            gateway.MODEL_REPOS["candidate"] = "repo/Q5"
            second = gateway.get_loaded_runtime("candidate")
            gateway.MODEL_METADATA["candidate"]["adapter_path"] = "adapter/snapshot-B"
            third = gateway.get_loaded_runtime("candidate")
            self.assertIsNot(first[1], second[1])
            self.assertIsNot(second[1], third[1])
            self.assertEqual(loads, [("repo/Q4", None), ("repo/Q5", None), ("repo/Q5", "adapter/snapshot-B")])
