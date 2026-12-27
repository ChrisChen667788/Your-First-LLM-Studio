"""Offline paired replay of an existing Studio MLX checkpoint. Never starts a server or trains."""
import argparse
import contextlib
import sys
import hashlib
import importlib.metadata
import json
import re
import os
import time
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

if __package__:
    from .finetune_worker import assert_pinned_launch, digest_json, sha256_file
else:
    from finetune_worker import assert_pinned_launch, digest_json, sha256_file


# Independently authored after selecting the checkpoint. Never used for checkpoint selection.
CASES = [
    {"id": "refund", "source": "dec16-refund", "material": "蓝槐店退款单：原订单 235 元，顾客退回其中一件，实际退款 110 元。",
     "instruction": "只输出 JSON 对象，字段 refund 为实际退款金额，类型为数字。", "expected": {"refund": 110}},
    {"id": "pickup", "source": "dec16-pickup", "material": "包裹抵达西街驿站，柜号 82，取件码 003718，请于周五前取件。",
     "instruction": "仅返回 JSON 对象，字段 code 为原样保留前导零的取件码字符串。", "expected": {"code": "003718"}},
    {"id": "repair", "source": "dec16-repair", "material": "茶室投影仪维修单：已预约周三上门，目前故障尚未解决。",
     "instruction": "输出 JSON 对象，只有一个布尔字段 resolved 表示是否已修好，不要解释。", "expected": {"resolved": False}},
]
SEEDS = [17, 43, 91]
SENTINEL = "只输出下面这个词：白鹭"
TEMPERATURE = 0.3
LIMIT = 80


def unique_fields(entries):
    obj = dict(entries)
    if len(entries) != len(obj):
        raise ValueError("Duplicate JSON key.")
    return obj


def read(path):
    return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique_fields)


def encode_prompt(tokenizer, text):
    # Match mlx_lm.stream_generate's BOS rule once and pass this exact token
    # sequence to every arm. Re-encoding the rendered string may insert two BOS.
    bos = tokenizer.bos_token
    tokens = tokenizer.encode(text, add_special_tokens=bos is None or not text.startswith(bos))
    if not tokens:
        raise ValueError("Empty encoded prompt.")
    return tokens


def decode_record(tokens, part, temperature, limit):
    if (part is None or part.prompt_tokens != len(tokens)
            or not 0 < part.generation_tokens <= limit):
        raise ValueError("Generated token counts do not match the request.")
    return {"inputSha256": digest_json(tokens), "promptTokens": len(tokens),
            "outputTokens": int(part.generation_tokens), "temperature": temperature, "limit": limit}


def adapter_digest(adapter):
    # Keep the same order and binary hash composition as the Studio gateway.
    return hashlib.sha256(b"".join(bytes.fromhex(sha256_file(adapter / f))
                                   for f in ("adapter_config.json", "adapters.safetensors"))).hexdigest()


def valid_task_language(value):
    # Keep this portable subset identical to the web and receipt readers.
    return (isinstance(value, str)
            and re.fullmatch(r"[a-z]{2,3}(?:-[A-Z][a-z]{3})?(?:-(?:[A-Z]{2}|[0-9]{3}))?", value) is not None
            and value.split("-")[0] not in {"und", "mul", "zxx"})


def audit_cases(cases, dataset, source):
    def norm(value):
        return "".join(unicodedata.normalize("NFKC", value).split()).casefold()

    if not isinstance(cases, list) or not 1 <= len(cases) <= 100:
        raise ValueError("Expected 1–100 holdout cases.")
    ids, materials = set(), set()
    origins, aliases = {}, {}
    by_source = {}
    for item in cases:
        if (not isinstance(item, dict)
                or set(item) - {"id", "source", "material", "instruction", "expected", "originalSourceGroupId", "language"}
                or ("language" in item and not valid_task_language(item["language"]))
                or not all(isinstance(item.get(k), str) and item[k].strip() and len(item[k]) <= n
                    for k, n in (("id", 96), ("source", 96), ("material", 800), ("instruction", 400)))
                or not isinstance(item.get("expected"), dict) or not 1 <= len(item["expected"]) <= 10
                or not all(k and (isinstance(v, (str, bool)) or type(v) is int and abs(v) < 2 ** 53)
                           for k, v in item["expected"].items())):
            raise ValueError("Invalid holdout case or reference.")
        if item["id"].strip() in ids or norm(item["material"]) in materials:
            raise ValueError("Duplicate case or material.")
        ids.add(item["id"].strip())
        materials.add(norm(item["material"]))
        origin = item.get("originalSourceGroupId", item["source"])
        if not isinstance(origin, str) or not origin.strip() or len(origin) > 96:
            raise ValueError("Invalid source group.")
        original, alias = norm(origin), norm(item["source"])
        if origins.setdefault(alias, original) != original or origins.setdefault(original, original) != original:
            raise ValueError("Conflicting source groups.")
        aliases[item["id"]] = original
        by_source.setdefault(original, set()).add(item["id"])

    def row_sources(row):
        # Preserve both the translated source and the source of the original.
        # Manifests can provide top-level metadata as well as nested metadata.
        pending, groups, texts = [row], set(), []
        while pending:
            field = pending.pop()
            if isinstance(field, dict):
                for key in ("sourceGroupId", "originalSourceGroupId"):
                    if field.get(key):
                        groups.add(norm(str(field[key])))
                pending.extend(field.values())
            elif isinstance(field, list):
                pending.extend(field)
            elif isinstance(field, str):
                texts.append(field)
        return groups, texts

    normalized = [(item["id"], norm(item["material"])) for item in cases]
    files = [dataset / "train.jsonl"]
    if (dataset / "valid.jsonl").is_file():
        files.append(dataset / "valid.jsonl")
    if source:
        files.append(Path(source))
    overlap, counts = set(), []
    for path in files:
        count = 0
        with path.open(encoding="utf-8") as handle:
            for line in handle:
                if not line.strip():
                    continue
                row = json.loads(line, object_pairs_hook=unique_fields)
                groups, texts = row_sources(row)
                # Use decoded strings so quoted text and escaped line breaks
                # cannot conceal an exact material match inside messages.
                text = "\0".join(norm(value) for value in texts)
                for group in groups:
                    overlap.update(by_source.get(origins.get(group, group), ()))
                for item_id, material in normalized:
                    if material in text:
                        overlap.update(by_source[aliases[item_id]])
                count += 1
        counts.append(count)
    return {"overlap": sorted(overlap), "train": counts[0],
            "validation": counts[1] if (dataset / "valid.jsonl").is_file() else 0}


def replay(adapter, cases, custom):
    adapter = adapter.resolve(strict=True)
    job = adapter.parent if adapter.name == "artifacts" else adapter.parent.parent
    bundle_file = job / "job-bundle.json"
    bundle = read(bundle_file)
    config = read(adapter / "adapter_config.json")
    plan = bundle["plan"]
    if (config["model"] != plan["modelRef"] or config["data"] != plan["datasetDir"]
            or config.get("fine_tune_type", "lora") != "lora"
            or read(job / "state.json")["status"] != "completed"):
        raise ValueError("A completed, matching Studio LoRA job is required.")
    # Reuse the launcher's model, data (including selection), recipe and environment checks.
    assert_pinned_launch(bundle_file, bundle)
    identity = read(job / "execution-provenance.json")["identity"]
    audit = audit_cases(cases, Path(plan["datasetDir"]), bundle["dataset"].get("sourcePath"))
    base = Path(config["model"]).resolve(strict=True)
    digest = adapter_digest(adapter)
    os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1")
    import mlx.core as mx
    from mlx.utils import tree_flatten
    from mlx_lm import load, stream_generate
    from mlx_lm.sample_utils import make_sampler
    from mlx_lm.tuner.utils import load_adapters, remove_lora_layers

    def elapsed(start):
        return round((time.perf_counter() - start) * 1000, 3)

    started = time.perf_counter()
    model, tokenizer, loaded = load(str(base), return_config=True)
    mx.eval(model.parameters())
    base_ms = elapsed(started)
    bits = loaded.get("quantization", {}).get("bits")

    def params():
        return {k: v for k, v in tree_flatten(model.parameters()) if k.endswith((".lora_a", ".lora_b"))}

    def prompt(text):
        def render(thinking):
            return tokenizer.apply_chat_template([{"role": "user", "content": text}], tokenize=False,
                                                 add_generation_prompt=True, enable_thinking=thinking)
        standard = render(False)
        if standard == render(True):
            raise ValueError("Cannot verify non-thinking mode.")
        return standard

    def answer(tokens, seed):
        if hasattr(mx, "reset_peak_memory"):
            mx.reset_peak_memory()
        temperature = TEMPERATURE if seed is not None else 0
        sampler = make_sampler(temp=temperature)
        verified = False
        if seed is not None:
            mx.random.seed(seed)
            key = mx.random.key(seed).tolist()
            verified = getattr(mx.random, "state", [None])[0] is not None and mx.random.state[0].tolist() == key
        start = time.perf_counter()
        chunks = []
        part = None
        for part in stream_generate(model, tokenizer, tokens, sampler=sampler, max_tokens=LIMIT):
            chunks.append(part.text)
        ms = elapsed(start)
        decoded = decode_record(tokens, part, temperature, LIMIT)
        return {"decode": decoded, "text": "".join(chunks), "ms": ms, "finish": part.finish_reason,
                "peakBytes": mx.get_peak_memory() if hasattr(mx, "get_peak_memory") and hasattr(mx, "reset_peak_memory") else None,
                "effectiveSeed": seed if verified and mx.random.state[0].tolist() != key else None}

    prompts = {item["id"]: prompt(item["instruction"] + "\n" + item["material"]) for item in cases}
    inputs = {key: encode_prompt(tokenizer, text) for key, text in prompts.items()}
    check = encode_prompt(tokenizer, prompt(SENTINEL))
    if params():
        raise ValueError("Base already contains an adapter.")
    def model_digest():
        # Stream the actual in-memory tensors. A correct sentinel alone does not
        # prove that removing the adapter restored the original model.
        h = hashlib.sha256()
        for key, tensor in sorted(tree_flatten(model.parameters())):
            h.update(json.dumps([key, str(tensor.dtype), tensor.shape]).encode())
            h.update(memoryview(mx.contiguous(tensor.reshape(-1).view(mx.uint8))))
        return h.hexdigest()

    initial = model_digest()
    before = answer(check, None)
    rows = [{"id": item["id"], "seed": seed} for item in cases for seed in SEEDS]

    def measure(side):
        for row in rows:
            row[side] = answer(inputs[row["id"]], row["seed"])

    measure("baseline")
    start = time.perf_counter()
    load_adapters(model, str(adapter))
    model.eval()
    mx.eval(model.parameters())
    mount_ms = elapsed(start)
    # load_adapters uses strict=False. Compare each mounted tensor with the checkpoint.
    weights = mx.load(str(adapter / "adapters.safetensors"))
    actual = params()
    if not weights or weights.keys() != actual.keys() or not all(
            mx.array_equal(actual[k], v).item() for k, v in weights.items()):
        raise ValueError("Mounted adapter tensors do not match this checkpoint.")
    tensor_count = len(actual)
    del weights, actual
    answer(check, None)  # symmetric warm-up, never part of the score
    measure("candidate")
    start = time.perf_counter()
    remove_lora_layers(model)
    model.eval()
    unload_ms = elapsed(start)
    final = model_digest()
    if params() or initial != final:
        raise ValueError("Base parameters changed during unload. Replay stopped.")
    after = answer(check, None)
    measure("rollback")
    if adapter_digest(adapter) != digest:
        raise ValueError("Adapter changed during replay.")
    model_name = base.parent.parent.name if base.parent.name == "snapshots" else base.name
    return {"schema": "studio.lora-retest.v2",
            "restoration": {"before": initial, "after": final, "trainSeed": plan.get("seed"),
                            "inputs": {key: digest_json(tokens) for key, tokens in inputs.items()}}, "baseSha256": identity["model"]["sha256"],
            "model": model_name.removeprefix("models--").replace("--", "/"),
            "runAt": datetime.now(timezone.utc).isoformat(), "checkpoint": adapter.name,
            "runnerSha256": sha256_file(Path(__file__)), "promptSetSha256": digest_json([prompts, cases]),
            "baseRevision": base.name, "bits": bits, "adapterSha256": digest,
            "checkpointSha256": sha256_file(adapter / "adapters.safetensors"), "mounted": tensor_count,
            "templateSha256": digest_json(tokenizer.chat_template), "mode": "standard",
            "mlxLm": importlib.metadata.version("mlx-lm"), "limit": LIMIT, "temperature": TEMPERATURE,
            "audit": {**audit, "dataSha256": identity["dataset"]["sha256"], "custom": custom},
            "cost": {"loadMs": base_ms, "mountMs": mount_ms, "unloadMs": unload_ms},
            "sentinel": {"prompt": SENTINEL, "before": before, "after": after, "remaining": len(params())},
            "cases": cases, "seeds": SEEDS, "rows": rows}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--adapter", type=Path, required=True, help="Studio job artifacts or checkpoint directory")
    parser.add_argument("--cases", type=Path, help="Optional local JSON array with the same schema as CASES")
    parser.add_argument("--output", type=Path, required=True, help="New local JSON path. Contains prompts and answers.")
    args = parser.parse_args()
    if args.output.exists():
        parser.error("Choose a new output file.")
    cases = json.load(sys.stdin, object_pairs_hook=unique_fields) if str(args.cases) == "-" else read(args.cases) if args.cases else CASES
    with contextlib.redirect_stdout(sys.stderr):
        result = replay(args.adapter, cases, bool(args.cases))
    if str(args.output) == "-":
        print(json.dumps(result, ensure_ascii=False))
    else:
        with args.output.open("x", encoding="utf-8") as file:
            json.dump(result, file, ensure_ascii=False, indent=2)
            file.write("\n")
