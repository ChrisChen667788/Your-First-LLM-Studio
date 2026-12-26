import difflib
import gc
import hashlib
import json
import math
import os
import re
import select
import socket
import subprocess
import tempfile
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from functools import lru_cache
from typing import Any

print("[boot] local_model_gateway importing framework dependencies", flush=True)
print("[boot] framework dependencies imported", flush=True)


def load_env_file(filename: str):
    if not os.path.exists(filename):
        return

    with open(filename, "r", encoding="utf-8") as handle:
        for raw_line in handle:
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue

            key, value = line.split("=", 1)
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


load_env_file(".env.local")
load_env_file(".env")


def ensure_writable_directory(path_value: str | None, fallback_path: Path):
    fallback_path.mkdir(parents=True, exist_ok=True)
    if path_value:
        candidate = Path(path_value).expanduser()
        try:
            candidate.mkdir(parents=True, exist_ok=True)
            probe = candidate / ".write-test"
            probe.write_text("ok", encoding="utf-8")
            probe.unlink(missing_ok=True)
            return candidate
        except Exception:
            pass

    probe = fallback_path / ".write-test"
    probe.write_text("ok", encoding="utf-8")
    probe.unlink(missing_ok=True)
    return fallback_path


DEFAULT_DATA_DIR = Path(
    os.getenv(
        "LOCAL_AGENT_DATA_DIR",
        str(Path.home() / "Library" / "Application Support" / "local-agent-lab" / "observability"),
    )
)
DEFAULT_CACHE_ROOT = DEFAULT_DATA_DIR.parent / "hf-cache"
RUNTIME_ATTACHMENTS_FILE = DEFAULT_DATA_DIR / "finetune" / "runtime-attachments.json"
hf_home = ensure_writable_directory(os.getenv("HF_HOME"), DEFAULT_CACHE_ROOT)
hf_hub_cache = ensure_writable_directory(
    os.getenv("HF_HUB_CACHE") or os.getenv("HUGGINGFACE_HUB_CACHE"),
    hf_home / "hub",
)
transformers_cache = ensure_writable_directory(
    os.getenv("TRANSFORMERS_CACHE"),
    hf_home / "transformers",
)

os.environ["HF_HOME"] = str(hf_home)
os.environ["HF_HUB_CACHE"] = str(hf_hub_cache)
os.environ["HUGGINGFACE_HUB_CACHE"] = str(hf_hub_cache)
os.environ["TRANSFORMERS_CACHE"] = str(transformers_cache)

load_lock = threading.Lock()
inference_lock = threading.Lock()
state_lock = threading.Lock()
confirmation_lock = threading.Lock()
mlx_import_lock = threading.Lock()

# MLX streams belong to the creating thread. A lock serializes callers but
# cannot move a loaded model's pending work between HTTP handler threads.
# This executor starts lazily and owns warmup, all generation and release.
mlx_worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="local-mlx")
# Admission stays on HTTP threads. Otherwise a second request can block the
# worker on inference_lock while the first generator still needs it to advance.
mlx_request_lock = threading.Lock()
MLX_ROUTES = frozenset({
    "/v1/models/prewarm", "/v1/models/release",
    "/v1/chat/completions", "/v1/chat/completions/stream",
})


class HTTPException(Exception):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def require_string(payload: dict[str, Any], key: str) -> str:
    value = payload.get(key)
    if not isinstance(value, str) or not value.strip():
        raise HTTPException(status_code=400, detail=f"`{key}` must be a non-empty string.")
    return value


def clamp_int(
    payload: dict[str, Any],
    key: str,
    *,
    default: int,
    minimum: int,
    maximum: int,
) -> int:
    raw = payload.get(key, default)
    if isinstance(raw, bool) or not isinstance(raw, int):
        raise HTTPException(status_code=400, detail=f"`{key}` must be an integer.")
    if raw < minimum or raw > maximum:
        raise HTTPException(
            status_code=400,
            detail=f"`{key}` must be between {minimum} and {maximum}.",
        )
    return raw
loaded_alias = None
loaded_artifact = None
loaded_metrics = {}
loaded_model = None
loaded_tokenizer = None
loading_alias = None
loading_started_at = None
loading_error = None
queued_requests = 0
active_requests = 0
pending_confirmations: dict[str, dict[str, Any]] = {}
mlx_generate = None
mlx_load = None
mlx_stream_generate = None
mlx_import_error = None

BASE_MODEL_REPOS = {
    "local-qwen35-0.8b-4bit": os.getenv(
        "LOCAL_QWEN35_0_8B_4BIT_REPO", "mlx-community/Qwen3.5-0.8B-4bit"
    ),
    "local-qwen35-4b-4bit": os.getenv(
        "LOCAL_QWEN35_4B_4BIT_REPO", "mlx-community/Qwen3.5-4B-4bit"
    ),
}
MODEL_REPOS = dict(BASE_MODEL_REPOS)
MODEL_METADATA = {}
WORKSPACE_ROOT = Path(os.getenv("LOCAL_AGENT_WORKSPACE_ROOT", os.getcwd())).resolve()
MAX_TOOL_STEPS = max(1, min(8, int(os.getenv("LOCAL_AGENT_TOOL_STEPS", "6"))))
MAX_ACTION_RETRIES = max(0, min(3, int(os.getenv("LOCAL_AGENT_JSON_RETRIES", "2"))))
MAX_FILE_LINES = 240
MAX_FILE_BYTES = 64 * 1024
MAX_COMMAND_OUTPUT_CHARS = 16_000
MAX_DIFF_PREVIEW_CHARS = 8_000
MAX_CONTENT_PREVIEW_CHARS = 2_000
DEFAULT_COMMAND_TIMEOUT_MS = 20_000
MAX_COMMAND_TIMEOUT_MS = 120_000
CONFIRMATION_TTL_MS = 10 * 60 * 1000
FORCED_TOOL_MODELS = {"local-qwen35-4b-4bit"}
NEVER_ALLOW_COMMAND_PATTERNS = [
    re.compile(r"\brm\s+-rf\b", re.IGNORECASE),
    re.compile(r"\bgit\s+reset\s+--hard\b", re.IGNORECASE),
    re.compile(r"\bgit\s+checkout\s+--\b", re.IGNORECASE),
    re.compile(r"\bfind\b.*\s-delete\b", re.IGNORECASE),
    re.compile(r"\bfind\b.*\s-exec\b.*\b(?:rm|mv|chmod|chown)\b", re.IGNORECASE),
]
PRIVILEGED_COMMAND_PATTERNS = [
    re.compile(r"\bsudo\b", re.IGNORECASE),
    re.compile(r"\bshutdown\b", re.IGNORECASE),
    re.compile(r"\breboot\b", re.IGNORECASE),
    re.compile(r"\bmkfs\b", re.IGNORECASE),
    re.compile(r"\bdd\s+if=", re.IGNORECASE),
    re.compile(r"\bdiskutil\s+erase", re.IGNORECASE),
    re.compile(r"\blaunchctl\b", re.IGNORECASE),
    re.compile(r"\bchown\b", re.IGNORECASE),
    re.compile(r"\bchmod\b", re.IGNORECASE),
    re.compile(r"\bcurl\b.*\|\s*(?:bash|sh|zsh)\b", re.IGNORECASE),
    re.compile(r"^(?:brew)\s+(?:install|upgrade|uninstall)\b", re.IGNORECASE),
    re.compile(r"^(?:pip|pip3)\s+install\b", re.IGNORECASE),
    re.compile(r"^python3?\s+-m\s+pip\s+install\b", re.IGNORECASE),
    re.compile(r"^uv\s+pip\s+install\b", re.IGNORECASE),
    re.compile(r"\bmv\s+.+\s+/[^\s]+", re.IGNORECASE),
    re.compile(r"\bcp\s+.+\s+/[^\s]+", re.IGNORECASE),
]


def normalize_local_model_alias(value: str):
    normalized = re.sub(r"[^a-z0-9]+", "-", value.strip().lower()).strip("-")
    return normalized if normalized.startswith("local-") else f"local-{normalized}"


def is_probable_local_path(value: str | None):
    if not value:
        return False
    if value.startswith(("~", "/", ".")):
        return True
    return os.path.sep in value and not value.count("/") == 1


def infer_source_kind_from_root(root: Path):
    root_text = str(root).lower()
    if ".lmstudio" in root_text or "lm studio" in root_text:
        return "lm-studio"
    return "custom-directory"


def build_model_registry_entry(
    repo: str,
    *,
    repo_id: str | None = None,
    source_path: Path | str | None = None,
    source_kind: str = "configured",
    discovery_root: Path | str | None = None,
    adapter_path: Path | str | None = None,
    adapter_name: str | None = None,
    adapter_job_id: str | None = None,
    base_alias: str | None = None,
):
    source_path_text = str(source_path) if source_path else None
    return {
        "repo": repo,
        "repo_id": repo_id,
        "source_path": source_path_text,
        "source_kind": source_kind,
        "discovery_root": str(discovery_root) if discovery_root else None,
        "adapter_path": str(adapter_path) if adapter_path else None,
        "adapter_name": adapter_name,
        "adapter_job_id": adapter_job_id,
        "base_alias": base_alias,
    }


def build_base_model_registry():
    registry = {}
    for alias, repo in BASE_MODEL_REPOS.items():
        configured_path = Path(repo).expanduser() if is_probable_local_path(repo) else None
        cached_snapshot = None if configured_path else find_cached_repo_snapshot(repo)
        source_path = configured_path or cached_snapshot
        load_ref = str(source_path) if source_path else repo
        registry[alias] = build_model_registry_entry(
            load_ref,
            repo_id=None if configured_path else repo,
            source_path=source_path,
            source_kind=(
                "configured-local-path"
                if configured_path
                else "huggingface-cache"
                if cached_snapshot
                else "configured"
            ),
            discovery_root=cached_snapshot.parent.parent.parent if cached_snapshot else None,
        )
    return registry


def infer_repo_id_from_cache_dir(entry: Path):
    name = entry.name
    if not name.startswith("models--"):
        return None
    repo_id = name[len("models--") :].replace("--", "/")
    return repo_id if "/" in repo_id else None


def list_huggingface_cache_roots():
    candidates = [
        Path(os.environ.get("HF_HUB_CACHE", "")).expanduser() if os.environ.get("HF_HUB_CACHE") else None,
        Path.home() / ".cache" / "huggingface" / "hub",
        Path.home() / "Library" / "Caches" / "huggingface" / "hub",
    ]
    roots = []
    seen = set()
    for candidate in candidates:
        if not candidate:
            continue
        key = str(candidate.resolve()) if candidate.exists() else str(candidate)
        if key in seen:
            continue
        seen.add(key)
        roots.append(candidate)
    return roots


def find_cached_repo_snapshot(repo_id: str, roots: list[Path] | None = None):
    cache_name = f"models--{repo_id.replace('/', '--')}"
    for root in roots if roots is not None else list_huggingface_cache_roots():
        repo_cache = root / cache_name
        snapshots_dir = repo_cache / "snapshots"
        if not snapshots_dir.exists():
            continue
        candidates = []
        main_ref = repo_cache / "refs" / "main"
        try:
            revision = main_ref.read_text(encoding="utf-8").strip()
            if revision:
                candidates.append(snapshots_dir / revision)
        except Exception:
            pass
        try:
            candidates.extend(
                sorted(
                    [child for child in snapshots_dir.iterdir() if child.is_dir()],
                    key=lambda child: child.stat().st_mtime,
                    reverse=True,
                )
            )
        except Exception:
            continue
        seen = set()
        for snapshot_dir in candidates:
            key = str(snapshot_dir)
            if key in seen:
                continue
            seen.add(key)
            if is_probably_generative_mlx_repo(repo_id, snapshot_dir):
                return snapshot_dir
    return None


def list_local_model_scan_roots():
    candidates = [
        Path.home() / ".lmstudio" / "models",
        Path.home() / "Library" / "Application Support" / "LM Studio" / "models",
    ]
    extra_dirs = os.getenv("LOCAL_AGENT_MODEL_SCAN_DIRS", "")
    if extra_dirs.strip():
        for raw_entry in extra_dirs.split(os.pathsep):
            raw_entry = raw_entry.strip()
            if raw_entry:
                candidates.append(Path(raw_entry).expanduser())

    roots = []
    seen = set()
    for candidate in candidates:
        key = str(candidate.resolve()) if candidate.exists() else str(candidate)
        if key in seen:
            continue
        seen.add(key)
        roots.append(candidate)
    return roots


def is_probably_generative_mlx_repo(repo_id: str, snapshot_dir: Path):
    try:
        file_names = {item.name.lower() for item in snapshot_dir.iterdir() if item.is_file()}
    except Exception:
        return False

    if "config.json" not in file_names or "tokenizer.json" not in file_names:
        return False
    if not any(name.endswith(".safetensors") or name.endswith(".safetensors.index.json") for name in file_names):
        return False
    if "chat_template.jinja" in file_names or "generation_config.json" in file_names:
        return True

    normalized = repo_id.lower()
    likely_model_markers = ("mlx", "instruct", "chat", "qwen", "llama", "gemma", "mistral", "phi")
    return any(marker in normalized for marker in likely_model_markers)


def discover_cached_model_repos():
    discovered = {}
    for root in list_huggingface_cache_roots():
        if not root.exists():
            continue
        for entry in sorted(root.glob("models--*")):
            repo_id = infer_repo_id_from_cache_dir(entry)
            if not repo_id or repo_id in BASE_MODEL_REPOS.values():
                continue
            snapshot_dir = find_cached_repo_snapshot(repo_id, [root])
            if not snapshot_dir:
                continue
            alias = normalize_local_model_alias(repo_id.split("/", 1)[1] if "/" in repo_id else repo_id)
            if alias in BASE_MODEL_REPOS or alias in discovered:
                continue
            discovered[alias] = build_model_registry_entry(
                str(snapshot_dir),
                repo_id=repo_id,
                source_path=snapshot_dir,
                source_kind="huggingface-cache",
                discovery_root=root,
            )
    return discovered


def infer_repo_id_from_local_model_dir(root: Path, model_dir: Path):
    try:
        relative = model_dir.relative_to(root)
    except Exception:
        relative = model_dir
    parts = [part for part in relative.parts if part and part != "."]
    if not parts:
        return None
    if len(parts) >= 2:
        return f"{parts[-2]}/{parts[-1]}"
    return parts[-1]


def discover_local_installed_model_paths():
    discovered = {}
    for root in list_local_model_scan_roots():
        if not root.exists():
            continue
        candidate_dirs = []
        try:
            candidate_dirs.extend(child for child in root.iterdir() if child.is_dir())
            for child in list(candidate_dirs):
                try:
                    candidate_dirs.extend(grandchild for grandchild in child.iterdir() if grandchild.is_dir())
                except Exception:
                    continue
        except Exception:
            continue

        seen_dirs = set()
        for candidate in candidate_dirs:
            candidate_key = str(candidate)
            if candidate_key in seen_dirs:
                continue
            seen_dirs.add(candidate_key)
            repo_id = infer_repo_id_from_local_model_dir(root, candidate)
            if not repo_id or repo_id in BASE_MODEL_REPOS.values():
                continue
            if not is_probably_generative_mlx_repo(repo_id, candidate):
                continue
            alias = normalize_local_model_alias(repo_id.split("/", 1)[1] if "/" in repo_id else repo_id)
            if alias in BASE_MODEL_REPOS or alias in discovered:
                continue
            discovered[alias] = build_model_registry_entry(
                str(candidate),
                repo_id=repo_id,
                source_path=candidate,
                source_kind=infer_source_kind_from_root(root),
                discovery_root=root,
            )
    return discovered


def discover_attached_adapter_runtimes():
    if not RUNTIME_ATTACHMENTS_FILE.exists():
        return {}

    try:
        payload = json.loads(RUNTIME_ATTACHMENTS_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}

    if not isinstance(payload, list):
        return {}

    discovered = {}
    for entry in payload:
        if not isinstance(entry, dict):
            continue
        alias = entry.get("alias")
        adapter_path = entry.get("adapterPath")
        base_model_ref = entry.get("baseModelRef")
        if (
            not isinstance(alias, str)
            or not alias.strip()
            or not isinstance(adapter_path, str)
            or not adapter_path.strip()
            or not isinstance(base_model_ref, str)
            or not base_model_ref.strip()
        ):
            continue

        normalized_alias = normalize_local_model_alias(alias)
        # Use the same installed snapshot as the base registry. With only the Hub
        # name, loading works but the measured quantization and window are lost.
        base_ref = base_model_ref.strip()
        pinned = entry.get("baseSourcePath")
        snapshot = None
        if not pinned and not is_probable_local_path(base_ref):
            snapshot = find_cached_repo_snapshot(base_ref)
        discovered[normalized_alias] = build_model_registry_entry(
            str(snapshot) if snapshot else base_ref,
            repo_id=entry.get("baseSourceRepoId") if isinstance(entry.get("baseSourceRepoId"), str) else None,
            source_path=pinned or snapshot or (base_ref if Path(base_ref).is_absolute() else None),
            source_kind="adapter-runtime",
            discovery_root=RUNTIME_ATTACHMENTS_FILE.parent,
            adapter_path=adapter_path.strip(),
            adapter_name=entry.get("label") if isinstance(entry.get("label"), str) else None,
            adapter_job_id=entry.get("jobId") if isinstance(entry.get("jobId"), str) else None,
            base_alias=entry.get("baseTargetId") if isinstance(entry.get("baseTargetId"), str) else None,
        )

    return discovered


def refresh_model_repos():
    global MODEL_REPOS, MODEL_METADATA
    discovered = {
        **discover_cached_model_repos(),
        **discover_local_installed_model_paths(),
        **discover_attached_adapter_runtimes(),
    }
    MODEL_METADATA = {**build_base_model_registry(), **discovered}
    MODEL_REPOS = {
        alias: entry["repo"]
        for alias, entry in MODEL_METADATA.items()
        if isinstance(entry, dict) and isinstance(entry.get("repo"), str)
    }
    return MODEL_REPOS
READ_ONLY_COMMAND_PATTERNS = [
    re.compile(r"^pwd$", re.IGNORECASE),
    re.compile(r"^ls(?:\s|$)", re.IGNORECASE),
    re.compile(r"^find(?:\s|$)", re.IGNORECASE),
    re.compile(r"^rg(?:\s|$)", re.IGNORECASE),
    re.compile(r"^(?:cat|sed|head|tail|wc|stat|file|which)(?:\s|$)", re.IGNORECASE),
    re.compile(r"^git\s+(?:status|diff|show|log|branch|rev-parse)(?:\s|$)", re.IGNORECASE),
    re.compile(r"^python3?\s+-m\s+json\.tool(?:\s|$)", re.IGNORECASE),
]
BUILD_COMMAND_PATTERNS = [
    re.compile(r"^(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|lint|build|typecheck|check)(?:\s|$)", re.IGNORECASE),
    re.compile(r"^npx\s+(?:tsc|eslint|vitest|jest)(?:\s|$)", re.IGNORECASE),
    re.compile(r"^(?:tsc|eslint|vitest|jest|pytest)(?:\s|$)", re.IGNORECASE),
    re.compile(r"^python3?\s+-m\s+pytest(?:\s|$)", re.IGNORECASE),
    re.compile(r"^uv\s+run\s+pytest(?:\s|$)", re.IGNORECASE),
    re.compile(r"^(?:go\s+test|cargo\s+test|next\s+lint)(?:\s|$)", re.IGNORECASE),
]
FORMATTER_COMMAND_PATTERNS = [
    re.compile(r"^npx\s+prettier\s+.+\s--write(?:\s|$)", re.IGNORECASE),
    re.compile(r"^(?:prettier)\s+.+\s--write(?:\s|$)", re.IGNORECASE),
    re.compile(r"^npx\s+eslint\s+.+\s--fix(?:\s|$)", re.IGNORECASE),
    re.compile(r"^(?:eslint)\s+.+\s--fix(?:\s|$)", re.IGNORECASE),
    re.compile(r"^(?:ruff)\s+(?:check\s+.+\s--fix|format)(?:\s|$)", re.IGNORECASE),
    re.compile(r"^(?:black|gofmt|cargo\s+fmt|go\s+fmt|swiftformat)(?:\s|$)", re.IGNORECASE),
]
PATCHER_COMMAND_PATTERNS = [
    re.compile(r"^git\s+apply(?:\s|$)", re.IGNORECASE),
    re.compile(r"^patch(?:\s|$)", re.IGNORECASE),
]
PACKAGE_MANAGER_COMMAND_PATTERNS = [
    re.compile(r"^(?:npm|pnpm|yarn|bun)\s+(?:install|add|remove|upgrade|up|dlx|create)\b", re.IGNORECASE),
    re.compile(r"^npx\s+(?:npm|pnpm|yarn|bun)\b", re.IGNORECASE),
    re.compile(r"^(?:cargo)\s+(?:add|remove)\b", re.IGNORECASE),
    re.compile(r"^(?:go)\s+get\b", re.IGNORECASE),
    re.compile(r"^(?:uv)\s+(?:add|remove|sync)\b", re.IGNORECASE),
]
MISC_WRITE_COMMAND_PATTERNS = [
    re.compile(r"^mkdir(?:\s|$)", re.IGNORECASE),
    re.compile(r"^touch(?:\s|$)", re.IGNORECASE),
    re.compile(r"^(?:sed|perl)\s+-i(?:\s|$)", re.IGNORECASE),
]

LOCAL_TOOL_INSTRUCTIONS = """You are a local coding agent with built-in workspace tools.

You must respond with exactly one JSON object and nothing else.

If you need a tool, respond with:
{"type":"tool","tool_name":"list_files","arguments":{"path":".","limit":40}}

If you have enough context to answer, respond with:
{"type":"final","content":"your concise answer"}

Rules:
- Use at most one tool per response.
- Only call tools from the available tool list.
- Arguments must be valid JSON objects.
- Prefer list_files before read_file when exploring.
- execute_command only supports allowlisted read/build/formatter/patcher/package-manager/misc-write commands.
- write_file and apply_patch return diff previews and verification details.
- If execute_command, write_file, or apply_patch returns confirmation_required, stop and wait for the operator. Never submit a confirmation token.
- Never invent file contents or claim a patch was applied unless a tool result confirms it.
"""


@dataclass
class ChatMessage:
    role: str
    content: str

    @classmethod
    def from_payload(cls, payload: Any):
        if not isinstance(payload, dict):
            raise HTTPException(status_code=400, detail="Each chat message must be an object.")
        return cls(role=require_string(payload, "role"), content=require_string(payload, "content"))


@dataclass
class ChatToolFunction:
    name: str
    description: str | None = None
    parameters: dict[str, Any] | None = None

    @classmethod
    def from_payload(cls, payload: Any):
        if not isinstance(payload, dict):
            raise HTTPException(status_code=400, detail="Tool function must be an object.")
        description = payload.get("description")
        if description is not None and not isinstance(description, str):
            raise HTTPException(status_code=400, detail="Tool function description must be a string.")
        parameters = payload.get("parameters")
        if parameters is not None and not isinstance(parameters, dict):
            raise HTTPException(status_code=400, detail="Tool function parameters must be an object.")
        return cls(
            name=require_string(payload, "name"),
            description=description,
            parameters=parameters,
        )


@dataclass
class ChatTool:
    type: str = "function"
    function: ChatToolFunction | None = None

    @classmethod
    def from_payload(cls, payload: Any):
        if not isinstance(payload, dict):
            raise HTTPException(status_code=400, detail="Each tool must be an object.")
        raw_type = payload.get("type", "function")
        if not isinstance(raw_type, str):
            raise HTTPException(status_code=400, detail="Tool type must be a string.")
        raw_function = payload.get("function")
        if raw_function is None:
            raise HTTPException(status_code=400, detail="Tool function is required.")
        return cls(type=raw_type, function=ChatToolFunction.from_payload(raw_function))


@dataclass
class ChatCompletionsRequest:
    model: str
    messages: list[ChatMessage]
    max_tokens: int = 512
    stream: bool = False
    tools: list[ChatTool] | None = None
    tool_choice: Any = None
    extra_body: dict[str, Any] | None = None

    personal_benchmark: bool = False
    context_window: int | None = None

    @classmethod
    def from_payload(cls, payload: Any, *, managed_stream: bool = False):
        if not isinstance(payload, dict):
            raise HTTPException(status_code=400, detail="Chat completion request must be an object.")
        raw_messages = payload.get("messages")
        if not isinstance(raw_messages, list) or not raw_messages:
            raise HTTPException(status_code=400, detail="`messages` must be a non-empty array.")
        tools = payload.get("tools")
        if tools is not None:
            if not isinstance(tools, list):
                raise HTTPException(status_code=400, detail="`tools` must be an array when provided.")
            tools = [ChatTool.from_payload(item) for item in tools]
        extra_body = payload.get("extra_body")
        if extra_body is not None and not isinstance(extra_body, dict):
            raise HTTPException(status_code=400, detail="`extra_body` must be an object when provided.")
        stream = payload.get("stream", False)
        if not isinstance(stream, bool):
            raise HTTPException(status_code=400, detail="`stream` must be a boolean when provided.")
        personal_benchmark = managed_stream and payload.get("personal_benchmark") is True
        output_limit = 16384 if personal_benchmark else 2048
        return cls(
            model=require_string(payload, "model"),
            messages=[ChatMessage.from_payload(item) for item in raw_messages],
            personal_benchmark=personal_benchmark,
            context_window=clamp_int(payload, "context_window", default=32768, minimum=1, maximum=131072) if personal_benchmark and "context_window" in payload else None,
            max_tokens=clamp_int(payload, "max_tokens", default=512, minimum=1, maximum=output_limit),
            stream=stream,
            tools=tools,
            tool_choice=payload.get("tool_choice"),
            extra_body=extra_body,
        )


@dataclass
class DirectToolRequest:
    tool_name: str
    arguments: dict[str, Any] = field(default_factory=dict)

    @classmethod
    def from_payload(cls, payload: Any):
        if not isinstance(payload, dict):
            raise HTTPException(status_code=400, detail="Tool request must be an object.")
        arguments = payload.get("arguments", {})
        if not isinstance(arguments, dict):
            raise HTTPException(status_code=400, detail="`arguments` must be an object.")
        return cls(tool_name=require_string(payload, "tool_name"), arguments=arguments)


@dataclass
class RejectConfirmationRequest:
    confirmation_token: str

    @classmethod
    def from_payload(cls, payload: Any):
        if not isinstance(payload, dict):
            raise HTTPException(status_code=400, detail="Confirmation rejection request must be an object.")
        return cls(confirmation_token=require_string(payload, "confirmation_token"))


@dataclass
class PrewarmModelRequest:
    model: str
    max_tokens: int = 12
    warm_generate: bool = False

    @classmethod
    def from_payload(cls, payload: Any):
        if not isinstance(payload, dict):
            raise HTTPException(status_code=400, detail="Prewarm request must be an object.")
        warm_generate = payload.get("warm_generate", False)
        if not isinstance(warm_generate, bool):
            raise HTTPException(status_code=400, detail="`warm_generate` must be a boolean.")
        return cls(
            model=require_string(payload, "model"),
            max_tokens=clamp_int(payload, "max_tokens", default=12, minimum=1, maximum=64),
            warm_generate=warm_generate,
        )


def get_mlx_runtime():
    global mlx_generate, mlx_load, mlx_stream_generate, mlx_import_error

    if mlx_generate and mlx_load and mlx_stream_generate:
        return mlx_generate, mlx_load, mlx_stream_generate

    with mlx_import_lock:
        if mlx_generate and mlx_load and mlx_stream_generate:
            return mlx_generate, mlx_load, mlx_stream_generate

        started_at = time.time()
        try:
            print("[runtime] importing mlx_lm runtime", flush=True)
            from mlx_lm.generate import (
                generate as imported_generate,
                stream_generate as imported_stream_generate,
            )
            from mlx_lm.utils import load as imported_load

            mlx_generate = imported_generate
            mlx_load = imported_load
            mlx_stream_generate = imported_stream_generate
            mlx_import_error = None
            print(
                f"[runtime] mlx_lm runtime ready elapsed_ms={round((time.time() - started_at) * 1000, 1)}",
                flush=True,
            )
            return mlx_generate, mlx_load, mlx_stream_generate
        except ImportError as exc:  # pragma: no cover - runtime guard
            mlx_import_error = str(exc)
            print(f"[runtime] mlx_lm import failed error={exc}", flush=True)
            raise RuntimeError(
                "mlx_lm is required. Install it with `pip install mlx mlx-lm`."
            ) from exc
        except Exception as exc:
            mlx_import_error = str(exc)
            print(f"[runtime] mlx_lm runtime bootstrap failed error={exc}", flush=True)
            raise


def truncate_output(value: str, max_chars: int = MAX_COMMAND_OUTPUT_CHARS) -> str:
    if len(value) <= max_chars:
        return value
    return f"{value[:max_chars]}\n...[truncated]"


def preview_content(value: str) -> str:
    return truncate_output(value, MAX_CONTENT_PREVIEW_CHARS)


def sha256_text(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def stable_hash(value: dict[str, Any]) -> str:
    return sha256_text(json.dumps(value, ensure_ascii=False, sort_keys=True))


def safe_resolve(input_path: str = ".") -> Path:
    resolved = (WORKSPACE_ROOT / input_path).resolve()
    if not resolved.is_relative_to(WORKSPACE_ROOT):
        raise ValueError("Path escapes the current workspace.")
    return resolved


def classify_command(command: str) -> dict[str, Any]:
    for pattern in NEVER_ALLOW_COMMAND_PATTERNS:
        if pattern.search(command):
            return {
                "level": "privileged",
                "allowed": False,
                "reason": "Matches a destructive command pattern that is never allowed through execute_command.",
            }

    for pattern in PRIVILEGED_COMMAND_PATTERNS:
        if pattern.search(command):
            return {
                "level": "privileged",
                "allowed": False,
                "reason": "Command requires privileged or environment-changing access. Run it outside the agent tool flow.",
            }

    needs_review = bool(re.search(r"[;&|<>$\x60\r\n]|^(?:sed|find|python3?|git\s+branch)\b|--(?:fix|output|pre)\b", command, re.I))
    for pattern in READ_ONLY_COMMAND_PATTERNS:
        if pattern.search(command):
            return {
                "level": "misc-write" if needs_review else "read",
                "allowed": True,
                "requiresConfirmation": needs_review,
                "reason": "This command may change workspace files." if needs_review else "Read-only inspection command allowed by the workspace policy.",
            }

    for pattern in BUILD_COMMAND_PATTERNS:
        if pattern.search(command):
            return {
                "level": "build",
                "allowed": True,
                "requiresConfirmation": needs_review,
                "reason": "This command may change workspace files." if needs_review else "Build or test command allowed by the workspace policy.",
            }

    for pattern in FORMATTER_COMMAND_PATTERNS:
        if pattern.search(command):
            return {
                "level": "formatter",
                "allowed": True,
                "requiresConfirmation": True,
                "reason": "Formatter command will modify workspace files and requires explicit confirmation.",
            }

    for pattern in PATCHER_COMMAND_PATTERNS:
        if pattern.search(command):
            return {
                "level": "patcher",
                "allowed": True,
                "requiresConfirmation": True,
                "reason": "Patch command requires explicit confirmation before mutating workspace files.",
            }

    for pattern in PACKAGE_MANAGER_COMMAND_PATTERNS:
        if pattern.search(command):
            return {
                "level": "package-manager",
                "allowed": True,
                "requiresConfirmation": True,
                "reason": "Package manager command requires explicit confirmation before changing dependencies or lockfiles.",
            }

    for pattern in MISC_WRITE_COMMAND_PATTERNS:
        if pattern.search(command):
            return {
                "level": "misc-write",
                "allowed": True,
                "requiresConfirmation": True,
                "reason": "Workspace-writing command requires explicit confirmation before execution.",
            }

    return {
        "level": "privileged",
        "allowed": False,
        "reason": "Command is outside the read/build/formatter/patcher/package-manager/misc-write allowlist. Use write_file or apply_patch for file changes.",
    }


def get_protected_paths(relative_paths: list[str]) -> list[str]:
    # Every non-preview file mutation needs review, including new files.
    return list(dict.fromkeys(relative_paths))


def cleanup_expired_confirmations():
    now = int(time.time() * 1000)
    with confirmation_lock:
        expired_tokens = [
            token
            for token, confirmation in pending_confirmations.items()
            if int(confirmation.get("expiresAt", 0)) <= now
        ]
        for token in expired_tokens:
            pending_confirmations.pop(token, None)


def issue_confirmation(tool_name: str, payload_hash: str, protected_paths: list[str]) -> dict[str, Any]:
    cleanup_expired_confirmations()
    confirmation = {
        "token": str(uuid.uuid4()),
        "toolName": tool_name,
        "payloadHash": payload_hash,
        "protectedPaths": protected_paths,
        "expiresAt": int(time.time() * 1000) + CONFIRMATION_TTL_MS,
    }
    with confirmation_lock:
        pending_confirmations[confirmation["token"]] = confirmation
    return confirmation


def consume_confirmation(
    token: str | None,
    tool_name: str,
    payload_hash: str,
    protected_paths: list[str],
) -> bool:
    cleanup_expired_confirmations()
    if not token:
        return False

    with confirmation_lock:
        confirmation = pending_confirmations.get(token)
        if not confirmation:
            raise ValueError("Invalid or expired confirmation token.")
        if (
            confirmation.get("toolName") != tool_name
            or confirmation.get("payloadHash") != payload_hash
            or confirmation.get("protectedPaths") != protected_paths
        ):
            raise ValueError("Confirmation token does not match the pending protected change.")
        pending_confirmations.pop(token, None)
    return True


def cancel_confirmation(token: str) -> bool:
    cleanup_expired_confirmations()
    with confirmation_lock:
        return pending_confirmations.pop(token, None) is not None


def normalize_patch_path(raw_path: str, strip_count: int) -> str | None:
    if not raw_path or raw_path == "/dev/null":
        return None

    clean_path = raw_path.strip()
    segments = [segment for segment in clean_path.split("/") if segment]
    if strip_count > 0:
        segments = segments[strip_count:]
    final_path = "/".join(segments)
    if not final_path:
        return None
    safe_resolve(final_path)
    return final_path


def extract_patch_paths(patch_text: str, strip_count: int) -> list[str]:
    paths: list[str] = []
    for line in patch_text.split("\n"):
        if not (line.startswith("--- ") or line.startswith("+++ ")):
            continue
        candidate = line[4:].strip().split("\t")[0]
        if candidate == "/dev/null":
            continue
        normalized = normalize_patch_path(candidate, strip_count)
        if normalized and normalized not in paths:
            paths.append(normalized)
    return paths


def validate_patch_paths(patch_text: str, strip_count: int):
    for candidate in extract_patch_paths(patch_text, strip_count):
        normalize_patch_path(candidate, strip_count)


def build_diff_preview(before: str, after: str, label: str) -> str:
    diff = difflib.unified_diff(
        before.splitlines(),
        after.splitlines(),
        fromfile=f"a/{label}",
        tofile=f"b/{label}",
        lineterm="",
    )
    text = "\n".join(diff)
    if not text:
        text = f"No diff for {label}."
    return truncate_output(text, MAX_DIFF_PREVIEW_CHARS)


def read_snapshot(relative_path: str) -> dict[str, Any]:
    absolute_path = safe_resolve(relative_path)
    if not absolute_path.exists() or not absolute_path.is_file():
        return {"exists": False, "hash": None, "preview": ""}

    content = absolute_path.read_text(encoding="utf-8")
    return {
        "exists": True,
        "hash": sha256_text(content),
        "preview": preview_content(content),
    }


def walk_files(root_dir: Path, limit: int) -> list[str]:
    queue = [root_dir]
    files: list[str] = []

    while queue and len(files) < limit:
        current_dir = queue.pop(0)
        for entry in sorted(current_dir.iterdir(), key=lambda item: item.name):
            if entry.name in {"node_modules", ".next", ".git"}:
                continue

            if entry.is_dir():
                queue.append(entry)
                continue

            files.append(str(entry.relative_to(WORKSPACE_ROOT)))
            if len(files) >= limit:
                break

    return files


def run_patch_command(patch_text: str, strip_count: int, dry_run: bool) -> dict[str, Any]:
    with tempfile.NamedTemporaryFile("w", suffix=".diff", delete=False, encoding="utf-8") as handle:
        handle.write(patch_text)
        temp_patch_path = handle.name

    try:
        command = ["patch", f"-p{strip_count}", "--batch", "--forward"]
        if dry_run:
            command.append("--dry-run")
        command.extend(["-i", temp_patch_path])

        try:
            completed = subprocess.run(
                command,
                cwd=str(WORKSPACE_ROOT),
                capture_output=True,
                text=True,
                timeout=DEFAULT_COMMAND_TIMEOUT_MS / 1000,
                check=False,
            )
            return {
                "ok": completed.returncode == 0,
                "exitCode": completed.returncode,
                "stdout": truncate_output(completed.stdout),
                "stderr": truncate_output(completed.stderr),
            }
        except subprocess.TimeoutExpired as exc:
            return {
                "ok": False,
                "exitCode": None,
                "stdout": truncate_output(exc.stdout or ""),
                "stderr": truncate_output(exc.stderr or ""),
                "error": f"Patch command timed out after {DEFAULT_COMMAND_TIMEOUT_MS}ms",
            }
    finally:
        try:
            os.unlink(temp_patch_path)
        except OSError:
            pass


def parse_unified_patch_by_file(patch_text: str, strip_count: int) -> dict[str, list[dict[str, list[str]]]]:
    file_map: dict[str, list[dict[str, list[str]]]] = {}
    current_file: str | None = None
    current_hunk: dict[str, list[str]] | None = None

    def flush_hunk():
        nonlocal current_hunk
        if not current_file or current_hunk is None:
            return
        file_map.setdefault(current_file, []).append(current_hunk)
        current_hunk = None

    for line in patch_text.split("\n"):
        if line.startswith("--- "):
            flush_hunk()
            current_file = None
            continue

        if line.startswith("+++ "):
            raw_path = line[4:].strip().split("\t")[0]
            current_file = normalize_patch_path(raw_path, strip_count)
            continue

        if line.startswith("@@"):
            flush_hunk()
            if not current_file:
                continue
            current_hunk = {"oldLines": [], "newLines": []}
            continue

        if current_hunk is None:
            continue
        if line.startswith("\\ No newline"):
            continue

        marker = line[:1]
        value = line[1:]
        if marker in {" ", "-"}:
            current_hunk["oldLines"].append(value)
        if marker in {" ", "+"}:
            current_hunk["newLines"].append(value)

    flush_hunk()
    return file_map


def replace_once(source: str, target: str, replacement: str) -> str | None:
    if not target:
        return None
    first_index = source.find(target)
    if first_index == -1:
        return None
    second_index = source.find(target, first_index + len(target))
    if second_index != -1:
        return None
    return f"{source[:first_index]}{replacement}{source[first_index + len(target):]}"


def apply_repair_hunks(current_content: str, hunks: list[dict[str, list[str]]]) -> str | None:
    working_content = current_content

    for hunk in hunks:
        old_text = "\n".join(hunk["oldLines"])
        new_text = "\n".join(hunk["newLines"])
        candidates = [
            (old_text, new_text),
            (old_text.rstrip("\n"), new_text.rstrip("\n")),
            (f"{old_text}\n" if old_text else old_text, f"{new_text}\n" if new_text else new_text),
        ]

        next_content = None
        for candidate_old, candidate_new in candidates:
            next_content = replace_once(working_content, candidate_old, candidate_new)
            if isinstance(next_content, str):
                break

        if not isinstance(next_content, str):
            return None
        working_content = next_content

    return working_content


def build_repair_plan(patch_text: str, strip_count: int) -> dict[str, Any] | None:
    patch_by_file = parse_unified_patch_by_file(patch_text, strip_count)
    if not patch_by_file:
        return None

    repaired_diffs: list[str] = []
    replacements: list[dict[str, str]] = []
    for relative_path, hunks in patch_by_file.items():
        absolute_path = safe_resolve(relative_path)
        if not absolute_path.exists() or not absolute_path.is_file():
            return None

        current_content = absolute_path.read_text(encoding="utf-8")
        repaired_content = apply_repair_hunks(current_content, hunks)
        if not isinstance(repaired_content, str) or repaired_content == current_content:
            return None

        repaired_diffs.append(build_diff_preview(current_content, repaired_content, relative_path))
        replacements.append({"path": relative_path, "content": repaired_content})

    return {"patchText": "\n".join(repaired_diffs), "replacements": replacements}


def collect_reject_artifacts(affected_files: list[str]) -> list[dict[str, Any]]:
    artifacts: list[dict[str, Any]] = []
    for relative_path in affected_files:
        reject_path = f"{relative_path}.rej"
        absolute_reject_path = safe_resolve(reject_path)
        if not absolute_reject_path.exists() or not absolute_reject_path.is_file():
            continue
        content = absolute_reject_path.read_text(encoding="utf-8")
        artifacts.append(
            {
                "path": relative_path,
                "rejectPath": reject_path,
                "rejectPreview": preview_content(content),
            }
        )
    return artifacts


def tool_list_files(arguments: dict[str, Any]) -> str:
    relative_path = arguments.get("path") if isinstance(arguments.get("path"), str) else "."
    limit = arguments.get("limit") if isinstance(arguments.get("limit"), int) else 80
    limit = max(1, min(200, limit))
    absolute_dir = safe_resolve(relative_path)

    if not absolute_dir.exists() or not absolute_dir.is_dir():
        raise ValueError(f"Directory does not exist: {relative_path}")

    payload = {
        "status": "ok",
        "path": relative_path,
        "limit": limit,
        "files": walk_files(absolute_dir, limit),
    }
    return json.dumps(payload, ensure_ascii=False, indent=2)


def tool_read_file(arguments: dict[str, Any]) -> str:
    relative_path = arguments.get("path")
    if not isinstance(relative_path, str) or not relative_path.strip():
        raise ValueError("read_file requires a relative file path.")

    absolute_path = safe_resolve(relative_path.strip())
    if not absolute_path.exists() or not absolute_path.is_file():
        raise ValueError(f"File does not exist: {relative_path}")

    raw = absolute_path.read_text(encoding="utf-8")[:MAX_FILE_BYTES]
    lines = raw.splitlines()
    requested_start = arguments.get("startLine") if isinstance(arguments.get("startLine"), int) else 1
    requested_end = arguments.get("endLine") if isinstance(arguments.get("endLine"), int) else requested_start + MAX_FILE_LINES - 1
    start_line = max(1, requested_start)
    end_line = min(max(start_line, requested_end), start_line + MAX_FILE_LINES - 1, len(lines))
    content = "\n".join(lines[start_line - 1 : end_line])

    payload = {
        "status": "ok",
        "path": relative_path,
        "startLine": start_line,
        "endLine": end_line,
        "content": content,
    }
    return json.dumps(payload, ensure_ascii=False, indent=2)


def tool_execute_command(arguments: dict[str, Any]) -> str:
    command = arguments.get("command")
    if not isinstance(command, str) or not command.strip():
        raise ValueError("execute_command requires a non-empty command string.")

    command = command.strip()
    policy = classify_command(command)
    relative_cwd = arguments.get("cwd") if isinstance(arguments.get("cwd"), str) else "."
    cwd = safe_resolve(relative_cwd)
    timeout_ms = arguments.get("timeoutMs") if isinstance(arguments.get("timeoutMs"), int) else DEFAULT_COMMAND_TIMEOUT_MS
    timeout_ms = max(1000, min(MAX_COMMAND_TIMEOUT_MS, timeout_ms))
    payload_hash = stable_hash({"command": command, "cwd": relative_cwd, "resolvedCwd": str(cwd), "timeoutMs": timeout_ms})

    if "confirmationToken" in arguments and not policy.get("requiresConfirmation"):
        raise ValueError("Confirmation does not match a protected command.")
    if policy.get("requiresConfirmation"):
        confirmation_token = arguments.get("confirmationToken") if isinstance(arguments.get("confirmationToken"), str) else None
        confirmed = consume_confirmation(confirmation_token, "execute_command", payload_hash, [])
        if not confirmed:
            confirmation = issue_confirmation("execute_command", payload_hash, [])
            payload = {
                "status": "confirmation_required",
                "command": command,
                "timeoutMs": timeout_ms,
                "cwd": str(cwd.relative_to(WORKSPACE_ROOT)) or ".",
                "policyLevel": policy["level"],
                "policyReason": policy["reason"],
                "confirmationToken": confirmation["token"],
                "expiresAt": confirmation["expiresAt"],
                "message": "Workspace-changing commands require an explicit approval before execution. Approve this step only if the command should mutate workspace files.",
            }
            return json.dumps(payload, ensure_ascii=False, indent=2)

    if not policy["allowed"]:
        payload = {
            "status": "blocked",
            "command": command,
            "cwd": str(cwd.relative_to(WORKSPACE_ROOT)) or ".",
            "policyLevel": policy["level"],
            "policyReason": policy["reason"],
        }
        return json.dumps(payload, ensure_ascii=False, indent=2)

    started_at = time.time()
    try:
        completed = subprocess.run(
            command,
            shell=True,
            executable="/bin/zsh",
            cwd=str(cwd),
            capture_output=True,
            text=True,
            timeout=timeout_ms / 1000,
        )
        payload = {
            "status": "ok" if completed.returncode == 0 else "error",
            "command": command,
            "cwd": str(cwd.relative_to(WORKSPACE_ROOT)) or ".",
            "policyLevel": policy["level"],
            "policyReason": policy["reason"],
            "exitCode": completed.returncode,
            "durationMs": int((time.time() - started_at) * 1000),
            "confirmationUsed": bool(policy.get("requiresConfirmation")),
            "stdout": truncate_output(completed.stdout),
            "stderr": truncate_output(completed.stderr),
        }
    except subprocess.TimeoutExpired as exc:
        payload = {
            "status": "error",
            "command": command,
            "cwd": str(cwd.relative_to(WORKSPACE_ROOT)) or ".",
            "policyLevel": policy["level"],
            "policyReason": policy["reason"],
            "exitCode": None,
            "durationMs": int((time.time() - started_at) * 1000),
            "confirmationUsed": bool(policy.get("requiresConfirmation")),
            "stdout": truncate_output(exc.stdout or ""),
            "stderr": truncate_output(exc.stderr or ""),
            "error": f"Command timed out after {timeout_ms}ms",
        }

    return json.dumps(payload, ensure_ascii=False, indent=2)


def tool_write_file(arguments: dict[str, Any]) -> str:
    relative_path = arguments.get("path")
    content = arguments.get("content")
    if not isinstance(relative_path, str) or not relative_path.strip():
        raise ValueError("write_file requires a relative file path.")
    if not isinstance(content, str):
        raise ValueError("write_file requires string content.")

    relative_path = relative_path.strip()
    absolute_path = safe_resolve(relative_path)
    mode = arguments.get("mode") if isinstance(arguments.get("mode"), str) else "overwrite"
    if mode not in {"overwrite", "append", "error_if_exists"}:
        mode = "overwrite"
    create_directories = arguments.get("createDirectories") is not False
    protected_paths = get_protected_paths([relative_path])
    before_snapshot = read_snapshot(relative_path)
    payload_hash = stable_hash({
        "path": relative_path, "content": content, "mode": mode,
        "createDirectories": create_directories, "resolvedPath": str(absolute_path), "beforeHash": before_snapshot["hash"],
    })
    before_content = absolute_path.read_text(encoding="utf-8") if before_snapshot["exists"] else ""
    planned_after_content = f"{before_content}{content}" if mode == "append" else content
    diff_preview = build_diff_preview(before_content, planned_after_content, relative_path)

    if protected_paths:
        confirmation_token = arguments.get("confirmationToken") if isinstance(arguments.get("confirmationToken"), str) else None
        confirmed = consume_confirmation(confirmation_token, "write_file", payload_hash, protected_paths)
        if not confirmed:
            confirmation = issue_confirmation("write_file", payload_hash, protected_paths)
            payload = {
                "status": "confirmation_required",
                "path": relative_path,
                "mode": mode,
                "createDirectories": create_directories,
                "protectedPaths": protected_paths,
                "confirmationToken": confirmation["token"],
                "expiresAt": confirmation["expiresAt"],
                "diffPreview": diff_preview,
                "contentPreview": preview_content(planned_after_content),
                "message": "Review and approve the proposed change before execution.",
            }
            return json.dumps(payload, ensure_ascii=False, indent=2)

    if create_directories:
        absolute_path.parent.mkdir(parents=True, exist_ok=True)
    if before_snapshot["exists"] and mode == "error_if_exists":
        raise ValueError(f"Refusing to overwrite existing file: {relative_path}")

    if mode == "append":
        with open(absolute_path, "a", encoding="utf-8") as handle:
            handle.write(content)
    else:
        absolute_path.write_text(content, encoding="utf-8")

    after_content = absolute_path.read_text(encoding="utf-8")
    after_snapshot = read_snapshot(relative_path)
    verified = after_content.endswith(content) if mode == "append" else after_content == content
    payload = {
        "status": "written",
        "path": relative_path,
        "mode": mode,
        "fileExisted": before_snapshot["exists"],
        "bytesWritten": len(content.encode("utf-8")),
        "beforeHash": before_snapshot["hash"],
        "afterHash": after_snapshot["hash"],
        "verified": verified,
        "diffPreview": diff_preview,
        "contentPreview": after_snapshot["preview"],
        "confirmationUsed": bool(protected_paths),
    }
    return json.dumps(payload, ensure_ascii=False, indent=2)


def tool_apply_patch(arguments: dict[str, Any]) -> str:
    patch_text = arguments.get("patch")
    if not isinstance(patch_text, str) or not patch_text.strip():
        raise ValueError("apply_patch requires unified diff text.")

    strip_count = arguments.get("stripCount") if isinstance(arguments.get("stripCount"), int) else 1
    strip_count = max(0, min(3, strip_count))
    dry_run = arguments.get("dryRun") is True
    attempt_auto_repair = arguments.get("attemptAutoRepair") is not False
    validate_patch_paths(patch_text, strip_count)
    affected_files = extract_patch_paths(patch_text, strip_count)
    protected_paths = get_protected_paths(affected_files)
    if dry_run and "confirmationToken" in arguments:
        raise ValueError("Preview does not accept a confirmation token.")
    if not dry_run and not protected_paths:
        raise ValueError("Cannot verify the affected files for this patch.")
    diff_preview = truncate_output(patch_text, MAX_DIFF_PREVIEW_CHARS)
    before_snapshots = {path: read_snapshot(path) for path in affected_files}
    preview_run = run_patch_command(patch_text, strip_count, True)
    repair_plan = build_repair_plan(patch_text, strip_count) if not dry_run and not preview_run["ok"] and attempt_auto_repair else None
    if not preview_run["ok"] and (not repair_plan or "[truncated]" in repair_plan["patchText"]):
        return json.dumps({**preview_run, "status": "dry_run_failed", "dryRun": True,
                           "affectedFiles": affected_files, "diffPreview": diff_preview}, ensure_ascii=False)
    if not dry_run:
        payload_hash = stable_hash({
            "patch": patch_text, "stripCount": strip_count, "attemptAutoRepair": attempt_auto_repair,
            "replacements": repair_plan["replacements"] if repair_plan else None,
            "beforeHashes": [(str(safe_resolve(path)), before_snapshots[path]["hash"]) for path in affected_files],
        })
        confirmation_token = arguments.get("confirmationToken") if isinstance(arguments.get("confirmationToken"), str) else None
        confirmed = consume_confirmation(confirmation_token, "apply_patch", payload_hash, protected_paths)
        if not confirmed:
            confirmation = issue_confirmation("apply_patch", payload_hash, protected_paths)
            payload = {
                "status": "confirmation_required",
                "dryRunStatus": "dry_run_ok" if preview_run["ok"] else "dry_run_failed",
                "repairPatch": repair_plan["patchText"] if repair_plan else None,
                "stripCount": strip_count,
                "attemptAutoRepair": attempt_auto_repair,
                "protectedPaths": protected_paths,
                "affectedFiles": affected_files,
                "confirmationToken": confirmation["token"],
                "expiresAt": confirmation["expiresAt"],
                "diffPreview": diff_preview,
                "stdout": preview_run.get("stdout", ""),
                "stderr": preview_run.get("stderr", ""),
                "exitCode": preview_run.get("exitCode"),
                "error": preview_run.get("error"),
                "message": "Review and approve the proposed change before execution.",
            }
            return json.dumps(payload, ensure_ascii=False, indent=2)

    first_run = preview_run if dry_run or repair_plan else run_patch_command(patch_text, strip_count, False)
    after_snapshots = {path: read_snapshot(path) for path in affected_files}

    if first_run["ok"]:
        payload = {
            "status": "dry_run_ok" if dry_run else "patched",
            "dryRun": dry_run,
            "stripCount": strip_count,
            "affectedFiles": affected_files,
            "exitCode": first_run.get("exitCode"),
            "diffPreview": diff_preview,
            "stdout": first_run.get("stdout", ""),
            "stderr": first_run.get("stderr", ""),
            "verification": [
                {
                    "path": path,
                    "existedBefore": before_snapshots[path]["exists"],
                    "existsAfter": after_snapshots[path]["exists"],
                    "beforeHash": before_snapshots[path]["hash"],
                    "afterHash": after_snapshots[path]["hash"],
                    "changed": before_snapshots[path]["hash"] != after_snapshots[path]["hash"],
                    "contentPreview": after_snapshots[path]["preview"],
                }
                for path in affected_files
            ],
            "confirmationUsed": bool(protected_paths) and not dry_run,
        }
        return json.dumps(payload, ensure_ascii=False, indent=2)

    reject_artifacts = [] if repair_plan else collect_reject_artifacts(affected_files)

    if repair_plan:
        for replacement in repair_plan["replacements"]:
            safe_resolve(replacement["path"]).write_text(replacement["content"], encoding="utf-8")
        repaired_snapshots = {path: read_snapshot(path) for path in affected_files}
        payload = {
            "status": "patched_after_repair",
            "dryRun": dry_run,
            "stripCount": strip_count,
            "affectedFiles": affected_files,
            "exitCode": 0,
            "diffPreview": diff_preview,
            "repairPatch": repair_plan["patchText"],
            "stdout": "Repair patch synthesized and applied via direct file rewrite.\n",
            "stderr": "",
            "initialFailure": {
                "exitCode": first_run.get("exitCode"),
                "stdout": first_run.get("stdout", ""),
                "stderr": first_run.get("stderr", ""),
                "error": first_run.get("error"),
                "rejectArtifacts": reject_artifacts,
            },
            "verification": [
                {
                    "path": path,
                    "existedBefore": before_snapshots[path]["exists"],
                    "existsAfter": repaired_snapshots[path]["exists"],
                    "beforeHash": before_snapshots[path]["hash"],
                    "afterHash": repaired_snapshots[path]["hash"],
                    "changed": before_snapshots[path]["hash"] != repaired_snapshots[path]["hash"],
                    "contentPreview": repaired_snapshots[path]["preview"],
                }
                for path in affected_files
            ],
            "confirmationUsed": True,
            "repairMethod": "direct_write",
        }
        return json.dumps(payload, ensure_ascii=False, indent=2)

    payload = {
        "status": "dry_run_failed" if dry_run else "patch_failed",
        "dryRun": dry_run,
        "stripCount": strip_count,
        "affectedFiles": affected_files,
        "exitCode": first_run.get("exitCode"),
        "diffPreview": diff_preview,
        "stdout": first_run.get("stdout", ""),
        "stderr": first_run.get("stderr", ""),
        "error": first_run.get("error"),
        "rejectArtifacts": reject_artifacts,
    }
    return json.dumps(payload, ensure_ascii=False, indent=2)


TOOL_HANDLERS = {
    "list_files": tool_list_files,
    "read_file": tool_read_file,
    "execute_command": tool_execute_command,
    "write_file": tool_write_file,
    "apply_patch": tool_apply_patch,
}


def gateway_generation_revision():
    from importlib.metadata import PackageNotFoundError, version
    versions = []
    for library in ("mlx", "mlx-lm", "transformers", "tokenizers"):
        try:
            versions.append(version(library))
        except PackageNotFoundError:
            versions.append(None)
    return hashlib.sha256(Path(__file__).read_bytes() + json.dumps(versions).encode()).hexdigest()


GATEWAY_GENERATION_REVISION = gateway_generation_revision()


@lru_cache(maxsize=32)
def hash_adapter_files(root, stamps):
    digest = hashlib.sha256()
    for name in ("adapter_config.json", "adapters.safetensors"):
        part = hashlib.sha256()
        with (root / name).open("rb") as source:
            for chunk in iter(lambda: source.read(1024 * 1024), b""):
                part.update(chunk)
        digest.update(part.digest())
    return digest.hexdigest()


def adapter_signature(adapter_path):
    if not adapter_path:
        return None
    try:
        root = Path(adapter_path)
        stats = [(root / n).stat() for n in ("adapter_config.json", "adapters.safetensors")]
        return hash_adapter_files(root, tuple((s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns) for s in stats))
    except OSError:
        return None


# The publisher specifies a fixed non-thinking mode for this immutable conversion.
# Bind the receipt to the HF weight object and the template actually in the tokenizer.
FIXED_STANDARD_SNAPSHOTS = {
    ("models--mlx-community--Qwen3-4B-Instruct-2507-4bit", "50d427756c6b1b2fe0c0a10f67fbda1fc8e82c1b"): (
        "2a73c6c248601ab904e035548abd8e6abb65ea27dcb5f342fb0a8910eb44173f",
        "40c21f34cf67d8c760ef72f8ad3ae5afad514299d4b06e91dd9a8d705af7b541",
    ),
}


@lru_cache(maxsize=8)
def snapshot_weight_digest(file, stamp):
    # A replaced or edited blob receives a new cache entry, even if its name is unchanged.
    digest = hashlib.sha256()
    with file.open("rb") as source:
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def fixed_standard_mode(repo, tokenizer, adapter):
    path = Path(repo)
    expected = FIXED_STANDARD_SNAPSHOTS.get((path.parent.parent.name, path.name))
    if adapter or not expected or path.parent.name != "snapshots":
        return False
    template = getattr(tokenizer, "chat_template", None)
    weight = path / "model.safetensors"
    if not (
        isinstance(template, str) and hashlib.sha256(template.encode()).hexdigest() == expected[1]
        and weight.is_symlink() and list(path.glob("*.safetensors")) == [weight]
    ):
        return False
    try:
        blob = weight.resolve(strict=True)
        if blob != path.parent.parent.resolve() / "blobs" / expected[0]:
            return False
        stat = blob.stat()
        stamp = (stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns)
        return snapshot_weight_digest(blob, stamp) == expected[0]
    except (OSError, RuntimeError):
        return False


def configured_precision(config):
    """Describe MLX tensor widths. A repository name is not proof of a training method."""
    if not isinstance(config, dict):
        return None
    spec = config.get("quantization")
    if not isinstance(spec, dict):
        return None
    default = spec.get("bits")
    if type(default) is not int or not (1 <= default <= 32):
        return None
    widths = set()
    for override in spec.values():
        if isinstance(override, dict) and "bits" in override:
            bits = override["bits"]
            if type(bits) is not int or not (1 <= bits <= 32):
                return None
            if bits != default:
                widths.add(bits)
    return " + ".join(f"{width}-bit" for width in [default, *sorted(widths)])


def registered_precision(metadata):
    source = metadata.get("source_path") or metadata.get("repo")
    if not source or not Path(source).is_absolute():
        return None
    try:
        return configured_precision(json.loads((Path(source) / "config.json").read_text(encoding="utf-8")))
    except (OSError, ValueError):
        return None


def describe_loaded_weights(repo, model, adapter_path):
    metrics = {}
    try:
        from mlx_lm.utils import get_total_parameters

        metrics["total_parameters"] = int(get_total_parameters(model))
    except Exception:
        # Some MLX architectures do not expose a countable module tree.
        pass
    try:
        root = Path(repo)
        config = json.loads((root / "config.json").read_text())
        # Multimodal Qwen3.5 stores the language model ceiling under text_config.
        # Never use the vision tower's limits. If two ceilings exist enforce the smaller.
        text_config = config.get("text_config")
        ceilings = [
            section.get("max_position_embeddings")
            for section in (config, text_config) if isinstance(section, dict)
        ]
        windows = [n for n in ceilings if type(n) is int and n > 0]
        if windows:
            metrics["model_context_limit"] = min(windows)
        precision = configured_precision(config)
        if precision:
            metrics["quantization"] = precision
        active = config.get("num_active_parameters") if isinstance(config, dict) else None
        if type(active) is int and active > 0:
            metrics["active_parameters"] = active
        # Measure the loaded weight set, including a requested adapter. A partial
        # or ambiguous shard set has no defensible size.
        index = root / "model.safetensors.index.json"
        if index.is_file():
            mapping = json.loads(index.read_text())["weight_map"]
            weights = [root / name for name in set(mapping.values())]
        else:
            weights = [root / "model.safetensors"]
        if adapter_path:
            weights.append(Path(adapter_path) / "adapters.safetensors")
        if weights and all(weight.is_file() for weight in weights):
            metrics["weight_file_bytes"] = sum(weight.stat().st_size for weight in weights)
    except (OSError, ValueError, TypeError, KeyError):
        pass
    return metrics


def model_directory_stamp(repo):
    root = Path(repo)
    if not root.is_dir():
        return None
    names = sorted(p for p in root.iterdir() if p.is_file() and p.suffix in {".json", ".safetensors", ".jinja", ".model"})
    stats = [p.stat() for p in names]
    return tuple((p.name, s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns) for p, s in zip(names, stats))


@lru_cache(maxsize=8)
def benchmark_weight_digest(repo, stamp):
    """Hash sorted local weight shards once per file generation, never a path or model label."""
    try:
        if not stamp or model_directory_stamp(repo) != stamp:
            return None
        weights = [Path(repo) / s[0] for s in stamp if s[0].endswith(".safetensors")]
        if not weights:
            return None
        parts = []
        for weight in weights:
            blob = weight.resolve(strict=True)
            stat = blob.stat()
            parts.append(snapshot_weight_digest(blob, (stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns)))
        if model_directory_stamp(repo) != stamp:
            return None
        return parts[0] if len(parts) == 1 else hashlib.sha256("".join(parts).encode()).hexdigest()
    except (OSError, RuntimeError):
        return None


def tokenizer_fingerprint(tokenizer):
    """Hash the active fast tokenizer, including special-token rules. No fallback to repo names."""
    try:
        inner = getattr(tokenizer, "_tokenizer", tokenizer)
        backend = getattr(inner, "backend_tokenizer", None)
        serialized = backend.to_str()
        if not serialized:
            return None
        spec = [serialized, getattr(inner, "bos_token_id", None), getattr(inner, "eos_token_id", None)]
        return hashlib.sha256(json.dumps(spec, separators=(",", ":")).encode()).hexdigest()
    except (AttributeError, TypeError, ValueError, RuntimeError):
        return None


def get_loaded_runtime(alias: str):
    global loaded_alias, loaded_artifact, loaded_metrics, loaded_model, loaded_tokenizer, loading_alias, loading_started_at, loading_error

    refresh_model_repos()
    metadata = MODEL_METADATA.get(alias) or {}
    repo = MODEL_REPOS.get(alias)
    if not repo:
        raise HTTPException(status_code=404, detail=f"Unsupported local model alias: {alias}")
    adapter_path = metadata.get("adapter_path") if isinstance(metadata, dict) else None
    if not isinstance(adapter_path, str):
        adapter_path = None

    adapter_digest = adapter_signature(adapter_path)
    base_stamp = model_directory_stamp(repo)
    artifact = (alias, repo, base_stamp, adapter_path, adapter_digest)

    if not load_lock.acquire(blocking=False):
        current_loading_alias = loading_alias
        current_loading_started_at = loading_started_at
        elapsed_ms = (
            round((time.time() - current_loading_started_at) * 1000, 1)
            if current_loading_alias and current_loading_started_at
            else None
        )
        detail = (
            f"Local model '{current_loading_alias or alias}' is still loading."
            + (f" elapsed_ms={elapsed_ms}" if elapsed_ms is not None else "")
        )
        raise HTTPException(status_code=409, detail=detail)

    try:
        if loaded_artifact != artifact or loaded_model is None or loaded_tokenizer is None:
            loading_alias = alias
            loading_started_at = time.time()
            loading_error = None
            if loaded_artifact != artifact:
                loaded_alias = None
                loaded_artifact = None
                loaded_model = None
                loaded_tokenizer = None
                gc.collect()
                try:
                    import mlx.core as mx

                    mx.clear_cache()
                    if hasattr(mx, "metal") and hasattr(mx.metal, "clear_cache"):
                        mx.metal.clear_cache()
                except Exception:
                    pass
            try:
                _, load_fn, _ = get_mlx_runtime()
                print(
                    f"[load] starting alias={alias} repo={repo}"
                    + (f" adapter_path={adapter_path}" if adapter_path else ""),
                    flush=True,
                )
                if adapter_path:
                    loaded_model, loaded_tokenizer = load_fn(repo, adapter_path=adapter_path)
                else:
                    loaded_model, loaded_tokenizer = load_fn(repo)
                load_ms = round((time.time() - loading_started_at) * 1000, 1)
                loaded_metrics = {"load_ms": load_ms, **describe_loaded_weights(repo, loaded_model, adapter_path)}
                loaded_metrics["tokenizer_sha256"] = tokenizer_fingerprint(loaded_tokenizer)
                loaded_metrics["fixed_standard_mode"] = fixed_standard_mode(repo, loaded_tokenizer, adapter_path)
                if model_directory_stamp(repo) != base_stamp or (adapter_path and adapter_signature(adapter_path) != adapter_digest):
                    loaded_model = loaded_tokenizer = loaded_artifact = loaded_alias = None
                    raise RuntimeError("Model or adapter files changed during load; select a stable artifact.")
                loaded_metrics["adapter_digest"] = adapter_digest
                loaded_metrics["adapter_id"] = metadata.get("adapter_job_id") if adapter_path else None
                loaded_alias = alias
                loaded_artifact = artifact
                print(
                    f"[load] finished alias={alias} elapsed_ms={round((time.time() - loading_started_at) * 1000, 1)}",
                    flush=True,
                )
            except Exception as exc:
                loading_error = str(exc)
                print(f"[load] failed alias={alias} error={exc}", flush=True)
                raise
            finally:
                loading_alias = None
                loading_started_at = None

        return repo, loaded_model, loaded_tokenizer
    finally:
        load_lock.release()


def release_loaded_runtime():
    global loaded_alias, loaded_artifact, loaded_metrics, loaded_model, loaded_tokenizer, loading_alias, loading_started_at, loading_error

    with load_lock:
        released_alias = loaded_alias
        loaded_alias = None
        loaded_artifact = None
        loaded_model = None
        loaded_tokenizer = None
        loading_alias = None
        loading_started_at = None
        loading_error = None
        gc.collect()

        try:
            get_mlx_runtime()
            import mlx.core as mx  # type: ignore

            mx.clear_cache()
            if hasattr(mx, "metal") and hasattr(mx.metal, "clear_cache"):
                mx.metal.clear_cache()
        except Exception:
            pass

    return released_alias


def default_chat_template_kwargs(model_alias: str) -> dict[str, Any]:
    # Runtime adapters use the chat template of their registered base.
    base_alias = (MODEL_METADATA.get(model_alias) or {}).get("base_alias") or model_alias
    if base_alias in {"local-qwen35-0.8b-4bit", "local-qwen35-4b-4bit", "local-gemma-4-e4b-it-qat-4bit"}:
        return {"enable_thinking": False}
    return {}


def extract_chat_template_kwargs(request: ChatCompletionsRequest) -> dict[str, Any]:
    raw = (request.extra_body or {}).get("chat_template_kwargs")
    kwargs = default_chat_template_kwargs(request.model)
    if isinstance(raw, dict):
        kwargs.update(raw)
    return kwargs


def build_prompt(
    tokenizer: Any,
    messages: list[dict[str, str]],
    chat_template_kwargs: dict[str, Any] | None = None,
):
    kwargs = dict(chat_template_kwargs or {})
    try:
        return tokenizer.apply_chat_template(
            messages,
            tokenize=False,
            add_generation_prompt=True,
            **kwargs,
        )
    except TypeError:
        try:
            return tokenizer.apply_chat_template(
                messages,
                add_generation_prompt=True,
                **kwargs,
            )
        except TypeError:
            return tokenizer.apply_chat_template(messages, add_generation_prompt=True)


class VisibleAnswerStream:
    """Project visible deltas without rescanning previously generated tokens."""
    tags = {"<think>": "</think>", "<thinking>": "</thinking>", "<|channel>thought": "<channel|>"}
    markers = re.compile("|".join(map(re.escape, (*tags, *tags.values()))))
    marker_length = max(map(len, (*tags, *tags.values())))

    def __init__(self):
        self.pending = ""
        self.closing = None

    def push(self, segment: str) -> str:
        text = self.pending + segment
        self.pending = ""
        visible = []
        start = 0
        for match in self.markers.finditer(text):
            tag = match.group()
            if self.closing is None:
                visible.append(text[start:match.start()])
                self.closing = self.tags.get(tag)
            elif tag == self.closing:
                self.closing = None
            start = match.end()

        tail = text[start:]
        # A tokenizer may split either delimiter anywhere, including after '<'.
        marker = tail.rfind("<", max(0, len(tail) - self.marker_length))
        if marker >= 0:
            suffix = tail[marker:]
            candidates = (self.closing,) if self.closing else (*self.tags, *self.tags.values())
            if any(tag.startswith(suffix) for tag in candidates):
                self.pending = suffix
                tail = tail[:marker]
        if self.closing is None:
            visible.append(tail)
        return "".join(visible)

    def finish(self) -> str:
        tail = self.pending
        self.pending = ""
        return tail if self.closing is None else ""


def finalize_visible_content(raw: str) -> str:
    projector = VisibleAnswerStream()
    visible = projector.push(raw) + projector.finish()
    return visible.replace("\r\n", "\n").replace("\r", "\n").strip()


def tool_catalog_text() -> str:
    return "\n".join(
        [
            "- list_files(path='.', limit=80): list files inside the workspace.",
            "- read_file(path, startLine=1, endLine=240): read UTF-8 file content.",
            "- execute_command(command, cwd='.', timeoutMs=20000): run an allowlisted read/build/formatter/patcher/package-manager/misc-write command. workspace-changing classes require confirmation.",
            "- write_file(path, content, mode='overwrite', createDirectories=true): write or append a file and return a diff preview plus verification.",
            "- apply_patch(patch, stripCount=1, dryRun=false, attemptAutoRepair=true): apply a unified diff patch and return verification details.",
        ]
    )


def extract_json_object(raw_text: str) -> dict[str, Any] | None:
    cleaned = raw_text.strip()

    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?", "", cleaned).strip()
        cleaned = re.sub(r"```$", "", cleaned).strip()

    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict):
            return parsed
    except json.JSONDecodeError:
        pass

    match = re.search(r"\{.*\}", raw_text, re.DOTALL)
    if not match:
        return None

    try:
        parsed = json.loads(match.group(0))
    except json.JSONDecodeError:
        return None

    return parsed if isinstance(parsed, dict) else None


def latest_user_prompt(messages: list[ChatMessage]) -> str:
    for message in reversed(messages):
        if message.role == "user":
            return message.content
    return ""


def extract_fenced_block(prompt: str) -> str | None:
    match = re.search(r"```(?:diff|patch)?\s*(.*?)```", prompt, re.DOTALL | re.IGNORECASE)
    if not match:
        return None
    content = match.group(1).strip()
    return content if content else None


def extract_unified_diff(prompt: str) -> str | None:
    fenced = extract_fenced_block(prompt)
    if fenced and "--- " in fenced and "+++ " in fenced:
        return fenced

    start_index = prompt.find("--- ")
    if start_index >= 0:
        prompt = prompt[start_index:]

    lines = prompt.splitlines()
    capture: list[str] = []
    started = False
    for line in lines:
        if not started and line.startswith("--- "):
            started = True
        if not started:
            continue

        if line.startswith(("--- ", "+++ ", "@@", "+", "-", " ")) or line == "":
            capture.append(line)
            continue
        break

    patch = "\n".join(capture).strip()
    if patch and "--- " in patch and "+++ " in patch:
        return patch
    return None


def extract_explicit_command(prompt: str) -> str | None:
    backtick_match = re.search(r"use\s+execute_command\s+to\s+run\s+`([^`]+)`", prompt, re.IGNORECASE)
    if backtick_match:
        return backtick_match.group(1).strip()

    plain_match = re.search(
        r"use\s+execute_command\s+to\s+run\s+(.+?)(?:\n|,?\s+then\b|$)",
        prompt,
        re.IGNORECASE | re.DOTALL,
    )
    if not plain_match:
        return None

    command = plain_match.group(1).strip().strip("`\"'")
    command = re.sub(r"\s+in the workspace root\.?$", "", command, flags=re.IGNORECASE)
    command = re.sub(r"\s+inside the workspace\.?$", "", command, flags=re.IGNORECASE)
    return command or None


def infer_forced_tool_action(prompt: str) -> dict[str, Any] | None:
    lowered = prompt.lower()

    if "use apply_patch" in lowered:
        patch_text = extract_unified_diff(prompt)
        if patch_text:
            return {
                "tool_name": "apply_patch",
                "arguments": {
                    "patch": patch_text,
                    "stripCount": 1,
                    "dryRun": False,
                    "attemptAutoRepair": True,
                },
            }

    if "use execute_command" in lowered:
        command = extract_explicit_command(prompt)
        if command:
            return {
                "tool_name": "execute_command",
                "arguments": {"command": command, "cwd": ".", "timeoutMs": DEFAULT_COMMAND_TIMEOUT_MS},
            }

    return None


def normalize_conversation(messages: list[ChatMessage], tool_mode: bool) -> list[dict[str, str]]:
    system_messages = [message.content for message in messages if message.role == "system"]
    normal_messages = [
        {"role": message.role, "content": message.content}
        for message in messages
        if message.role in {"user", "assistant"}
    ]

    if not tool_mode:
        if system_messages:
            return [{"role": "system", "content": "\n\n".join(system_messages)}] + normal_messages
        return normal_messages

    tool_system = "\n\n".join(
        [*system_messages, LOCAL_TOOL_INSTRUCTIONS, "Available tools:\n" + tool_catalog_text()]
    )
    return [{"role": "system", "content": tool_system}] + normal_messages


EMPTY_RESPONSE_RECOVERY_INSTRUCTION = (
    "Reply with a direct plain-text answer only. "
    "Do not output <think>, <thinking>, hidden reasoning, or any empty wrapper."
)


def build_empty_response_recovery_messages(messages: list[dict[str, str]]) -> list[dict[str, str]]:
    recovered = [dict(message) for message in messages]
    if recovered and recovered[0].get("role") == "system":
        recovered[0]["content"] = (
            f"{recovered[0].get('content', '').rstrip()}\n\n{EMPTY_RESPONSE_RECOVERY_INSTRUCTION}"
        ).strip()
    else:
        recovered.insert(
            0,
            {
                "role": "system",
                "content": EMPTY_RESPONSE_RECOVERY_INSTRUCTION,
            },
        )
    return recovered


def generate_once(
    model: Any,
    tokenizer: Any,
    messages: list[dict[str, str]],
    max_tokens: int,
    chat_template_kwargs: dict[str, Any] | None = None,
) -> str:
    generate_fn, _, _ = get_mlx_runtime()
    prompt = build_prompt(tokenizer, messages, chat_template_kwargs)
    return generate_fn(
        model,
        tokenizer,
        prompt=prompt,
        max_tokens=max_tokens,
        verbose=False,
    ).strip()


def count_tokens(tokenizer: Any, text: str) -> int:
    if not text:
        return 0
    try:
        encoded = tokenizer.encode(text)
        return len(encoded)
    except Exception:
        return max(1, len(text) // 4)


def generate_with_usage(
    model: Any,
    tokenizer: Any,
    messages: list[dict[str, str]],
    max_tokens: int,
    chat_template_kwargs: dict[str, Any] | None = None,
):
    generate_fn, _, _ = get_mlx_runtime()
    prompt = build_prompt(tokenizer, messages, chat_template_kwargs)
    raw_completion = generate_fn(
        model,
        tokenizer,
        prompt=prompt,
        max_tokens=max_tokens,
        verbose=False,
    ).strip()
    completion = finalize_visible_content(raw_completion)
    prompt_tokens = count_tokens(tokenizer, prompt)
    completion_tokens = count_tokens(tokenizer, completion)
    return completion, {
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
        "total_tokens": prompt_tokens + completion_tokens,
    }


def stream_plain_completion(
    model: Any,
    tokenizer: Any,
    model_alias: str,
    repo: str,
    messages: list[dict[str, str]],
    max_tokens: int,
    chat_template_kwargs: dict[str, Any] | None = None,
    personal_benchmark: bool = False,
    context_window: int | None = None,
    allow_recovery: bool = True,
    residency: str | None = None,
):
    _, _, stream_generate_fn = get_mlx_runtime()
    prompt = build_prompt(tokenizer, messages, chat_template_kwargs)
    prompt_tokens = count_tokens(tokenizer, prompt)

    # Match mlx_lm's BOS handling, then supply the complete template as token IDs.
    # Without a matching generator receipt, input coverage remains unknown.
    stream_prompt = prompt
    submitted_tokens = None
    if personal_benchmark:
        if isinstance(prompt, str):
            bos = getattr(tokenizer, "bos_token", None)
            try:
                stream_prompt = tokenizer.encode(prompt, add_special_tokens=bos is None or not prompt.startswith(bos))
            except TypeError:
                stream_prompt = prompt
        if isinstance(stream_prompt, list) and all(type(token) is int for token in stream_prompt):
            submitted_tokens = len(stream_prompt)

    # This ceiling is enforced on the formatted prompt and the reserved output.
    # Only attest the selected mode if toggling it actually changes the rendered template.
    active_template = getattr(tokenizer, "chat_template", None)
    applied_window = None
    applied_mode = None
    runtime_metrics = loaded_metrics.copy() if loaded_model is model else {}
    if personal_benchmark and runtime_metrics and loaded_artifact and loaded_artifact[1] == repo:
        runtime_metrics["weights_sha256"] = benchmark_weight_digest(repo, loaded_artifact[2])
    if personal_benchmark and context_window and runtime_metrics.get("model_context_limit"):
        applied_window = min(context_window, runtime_metrics["model_context_limit"])
        encoded_count = submitted_tokens if submitted_tokens is not None else len(prompt if not isinstance(prompt, str) else tokenizer.encode(prompt))
        if encoded_count + max_tokens > applied_window:
            raise HTTPException(status_code=400, detail="Formatted input plus output budget exceeds the effective context window.")
    if personal_benchmark and type((chat_template_kwargs or {}).get("enable_thinking")) is bool:
        thinking = chat_template_kwargs["enable_thinking"]
        alternative = build_prompt(tokenizer, messages, {**chat_template_kwargs, "enable_thinking": not thinking})
        if alternative != prompt:
            applied_mode = "thinking" if thinking else "standard"
        elif runtime_metrics.get("fixed_standard_mode") is True:
            applied_mode = "standard"

    def generate_events():
        request_id = f"local-stream-{uuid.uuid4().hex}"
        created = int(time.time())
        visible_projector = VisibleAnswerStream()
        chunks = []
        generation_tokens = 0
        finish_reason = None
        native_decode_tps = None
        input_tokens = None
        peak_bytes = None
        measure_peak = False
        if personal_benchmark:
            try:
                import mlx.core as mx
                mx.reset_peak_memory()
                measure_peak = True
            except (ImportError, AttributeError, RuntimeError):
                pass

        try:
            for response in stream_generate_fn(
                model,
                tokenizer,
                prompt=stream_prompt,
                max_tokens=max_tokens,
            ):
                n_prompt = getattr(response, "prompt_tokens", None)
                if type(n_prompt) is int and n_prompt > 0:
                    input_tokens = n_prompt
                decode_tps = getattr(response, "generation_tps", None)
                if isinstance(decode_tps, (float, int)) and math.isfinite(decode_tps) and decode_tps > 0:
                    native_decode_tps = decode_tps
                if measure_peak:
                    peak_gb = getattr(response, "peak_memory", None)
                    if isinstance(peak_gb, (float, int)) and math.isfinite(peak_gb) and peak_gb > 0:
                        peak_bytes = round(peak_gb * 1e9)
                if getattr(response, "finish_reason", None):
                    finish_reason = response.finish_reason
                segment = getattr(response, "text", "") or ""
                if segment:
                    delta = visible_projector.push(segment)
                    if delta:
                        chunks.append(delta)
                        yield json.dumps(
                            {
                                "type": "delta",
                                "id": request_id,
                                "created": created,
                                "model": model_alias,
                                "delta": delta,
                            },
                            ensure_ascii=False,
                        ) + "\n"
                generation_tokens = max(generation_tokens, int(getattr(response, "generation_tokens", 0) or 0))

            final_delta = visible_projector.finish()
            chunks.append(final_delta)
            completion_text = "".join(chunks)
            if final_delta:
                yield json.dumps(
                    {
                        "type": "delta",
                        "id": request_id,
                        "created": created,
                        "model": model_alias,
                        "delta": final_delta,
                    },
                    ensure_ascii=False,
                ) + "\n"

            total_prompt_tokens = prompt_tokens
            total_completion_tokens = max(generation_tokens, count_tokens(tokenizer, completion_text))
            warning = None

            if allow_recovery and not personal_benchmark and not completion_text.strip():
                # The non-streaming retry returns text without a termination reason.
                finish_reason = None
                retry_messages = build_empty_response_recovery_messages(messages)
                retry_completion, retry_usage = generate_with_usage(
                    model, tokenizer, retry_messages, max_tokens, chat_template_kwargs
                )
                total_prompt_tokens += retry_usage["prompt_tokens"]
                total_completion_tokens += retry_usage["completion_tokens"]
                if retry_completion.strip():
                    completion_text = retry_completion
                    warning = "Recovered after an empty first local response."
                    yield json.dumps(
                        {
                            "type": "delta",
                            "id": request_id,
                            "created": created,
                            "model": model_alias,
                            "delta": completion_text,
                            "stream_source": "buffered",
                        },
                        ensure_ascii=False,
                    ) + "\n"
                else:
                    warning = "Local model returned an empty visible response twice."

            yield json.dumps(
                {
                    "type": "done",
                    "id": request_id,
                    "created": created,
                    "model": model_alias,
                    "repo": repo,
                    "runtime_fingerprint": GATEWAY_GENERATION_REVISION,
                    "stream_source": "buffered" if warning else "upstream",
                    "template_sha256": hashlib.sha256(active_template.encode()).hexdigest()
                    if isinstance(active_template, str) and active_template else None,
                    "actual_output_budget": max_tokens,
                    "effective_context_window": applied_window,
                    "effective_thinking_mode": applied_mode,
                    "quantization": runtime_metrics.get("quantization"),
                    "measurement": {
                        **runtime_metrics,
                        "native_decode_tps": native_decode_tps,
                        "mlx_peak_bytes": peak_bytes,
                        "input_tokens": input_tokens,
                        "submitted_input_tokens": submitted_tokens,
                        "residency": residency if personal_benchmark and runtime_metrics else None,
                        "input_ids_sha256": hashlib.sha256(json.dumps(stream_prompt, separators=(",", ":")).encode()).hexdigest()
                        if submitted_tokens else None,
                        "input_truncated": input_tokens < submitted_tokens if input_tokens and submitted_tokens and input_tokens <= submitted_tokens else None,
                    },
                    "content": completion_text,
                    "finish_reason": finish_reason,
                    "usage": {
                        "prompt_tokens": total_prompt_tokens,
                        "completion_tokens": total_completion_tokens,
                        "total_tokens": total_prompt_tokens + total_completion_tokens,
                    },
                    "warning": warning,
                },
                ensure_ascii=False,
            ) + "\n"
        except Exception as exc:  # pragma: no cover - streaming path
            yield json.dumps({"type": "error", "error": str(exc)}, ensure_ascii=False) + "\n"

    return generate_events()


def normalize_final_content(content: Any) -> str:
    if isinstance(content, str):
        return finalize_visible_content(content)
    if isinstance(content, list):
        if all(isinstance(item, str) for item in content):
            return "\n".join(f"- {item}" for item in content)
        return json.dumps(content, ensure_ascii=False, indent=2)
    if isinstance(content, dict):
        return json.dumps(content, ensure_ascii=False, indent=2)
    return str(content)


def append_tool_result(
    working_messages: list[dict[str, str]], tool_name: str, arguments: dict[str, Any], output: str
):
    working_messages.append(
        {
            "role": "assistant",
            "content": json.dumps(
                {"type": "tool", "tool_name": tool_name, "arguments": arguments},
                ensure_ascii=False,
            ),
        }
    )
    working_messages.append(
        {
            "role": "user",
            "content": (
                f"Tool result from {tool_name}:\n{output}\n\n"
                "Now decide whether you need one more tool or can answer. "
                "Reply with one JSON object only."
            ),
        }
    )


def run_tool_handler(tool_name: str, arguments: dict[str, Any]) -> str:
    handler = TOOL_HANDLERS.get(tool_name)
    if not handler:
        return json.dumps(
            {"status": "error", "error": f"Unsupported tool: {tool_name}"},
            ensure_ascii=False,
            indent=2,
        )

    try:
        return handler(arguments)
    except Exception as exc:  # pragma: no cover - tool error path
        return json.dumps(
            {"status": "error", "tool": tool_name, "error": str(exc)},
            ensure_ascii=False,
            indent=2,
        )


def run_local_tool_loop(model_alias: str, model: Any, tokenizer: Any, request: ChatCompletionsRequest):
    working_messages = normalize_conversation(request.messages, tool_mode=True)
    chat_template_kwargs = extract_chat_template_kwargs(request)
    tool_runs: list[dict[str, Any]] = []
    warning = None
    retry_count = 0
    forced_action = None
    forced_used = False
    usage = {
        "prompt_tokens": 0,
        "completion_tokens": 0,
        "total_tokens": 0,
    }

    def execute_proposal(tool_name: str, arguments: dict[str, Any]) -> bool:
        # Never send a pending approval (or its token) back to the model.
        if "confirmationToken" in arguments:
            raise ValueError("Only the operator can approve a tool action.")
        output = run_tool_handler(tool_name, arguments)
        tool_runs.append({"name": tool_name, "input": arguments, "output": output})
        if json.loads(output).get("status") == "confirmation_required":
            return False
        append_tool_result(working_messages, tool_name, arguments, output)
        return True

    if model_alias in FORCED_TOOL_MODELS:
        forced_action = infer_forced_tool_action(latest_user_prompt(request.messages))

    for _ in range(MAX_TOOL_STEPS):
        if forced_action and not forced_used and not tool_runs:
            tool_name = forced_action["tool_name"]
            arguments = forced_action["arguments"]
            if not execute_proposal(tool_name, arguments):
                return "Operator approval required.", tool_runs, warning, usage
            forced_used = True
            warning = warning or f"Forced tool routing was used for {tool_name} to stabilize the local 4-bit 4B agent."
            continue

        raw_output, step_usage = generate_with_usage(
            model,
            tokenizer,
            working_messages,
            request.max_tokens,
            chat_template_kwargs,
        )
        usage["prompt_tokens"] += step_usage["prompt_tokens"]
        usage["completion_tokens"] += step_usage["completion_tokens"]
        usage["total_tokens"] += step_usage["total_tokens"]
        action = extract_json_object(raw_output)

        if not action:
            if retry_count < MAX_ACTION_RETRIES:
                retry_count += 1
                working_messages.append(
                    {
                        "role": "user",
                        "content": (
                            "Your last reply was not valid JSON. Respond with exactly one JSON object. "
                            "If the task needs shell inspection or patching, call the correct tool now."
                        ),
                    }
                )
                continue
            return raw_output, tool_runs, warning or "Model did not emit valid tool JSON. Returned raw assistant text instead.", usage

        retry_count = 0
        action_type = action.get("type")
        if action_type == "final":
            if forced_action and not forced_used:
                tool_name = forced_action["tool_name"]
                arguments = forced_action["arguments"]
                if not execute_proposal(tool_name, arguments):
                    return "Operator approval required.", tool_runs, warning, usage
                forced_used = True
                warning = warning or f"Forced tool routing was used for {tool_name} to stabilize the local 4-bit 4B agent."
                continue
            return normalize_final_content(action.get("content")), tool_runs, warning, usage

        if action_type != "tool":
            if retry_count < MAX_ACTION_RETRIES:
                retry_count += 1
                working_messages.append(
                    {
                        "role": "user",
                        "content": (
                            "Your last reply used an unsupported action type. Reply with one JSON object only. "
                            "Use type=tool or type=final."
                        ),
                    }
                )
                continue
            return raw_output, tool_runs, warning or "Model emitted an unsupported action type. Returned raw assistant text instead.", usage

        tool_name = action.get("tool_name")
        arguments = action.get("arguments")
        if not isinstance(tool_name, str) or tool_name not in TOOL_HANDLERS:
            if retry_count < MAX_ACTION_RETRIES:
                retry_count += 1
                working_messages.append(
                    {
                        "role": "user",
                        "content": "That tool is unsupported. Choose one of the available tools and reply with one JSON object only.",
                    }
                )
                continue
            return raw_output, tool_runs, warning or f"Model requested an unsupported tool: {tool_name!r}", usage
        if not isinstance(arguments, dict):
            if retry_count < MAX_ACTION_RETRIES:
                retry_count += 1
                working_messages.append(
                    {
                        "role": "user",
                        "content": "Tool call arguments must be a JSON object. Reply again with corrected tool arguments.",
                    }
                )
                continue
            return raw_output, tool_runs, warning or "Tool call arguments were not a JSON object.", usage

        if not execute_proposal(tool_name, arguments):
            return "Operator approval required.", tool_runs, warning, usage

    final_output, final_usage = generate_with_usage(
        model,
        tokenizer,
        working_messages,
        request.max_tokens,
        chat_template_kwargs,
    )
    usage["prompt_tokens"] += final_usage["prompt_tokens"]
    usage["completion_tokens"] += final_usage["completion_tokens"]
    usage["total_tokens"] += final_usage["total_tokens"]
    return final_output, tool_runs, warning or "Tool loop hit the step limit and fell back to a final model answer.", usage


def health():
    cleanup_expired_confirmations()
    refresh_model_repos()
    with state_lock:
        current_queue_depth = queued_requests
        current_active_requests = active_requests

    return {
        "status": "ok",
        "loaded_alias": loaded_alias,
        "loading_alias": loading_alias,
        "loading_elapsed_ms": round((time.time() - loading_started_at) * 1000, 1) if loading_started_at else None,
        "loaded_metrics": loaded_metrics if loaded_alias else None,
        "loading_error": loading_error,
        "runtime_import_error": mlx_import_error,
        "available_models": list(MODEL_REPOS.keys()),
        "workspace_root": str(WORKSPACE_ROOT),
        "busy": current_active_requests > 0
        or current_queue_depth > 0
        or loading_alias is not None,
        "queue_depth": current_queue_depth,
        "active_requests": current_active_requests,
        "pending_confirmations": len(pending_confirmations),
    }


def list_models():
    refresh_model_repos()
    return {
        "data": [
            {
                "id": alias,
                "object": "model",
                "owned_by": "local-mlx-gateway",
                "quantization": registered_precision(metadata),
                "repo": metadata.get("repo"),
                "repo_id": metadata.get("repo_id"),
                "source_path": metadata.get("source_path"),
                "source_kind": metadata.get("source_kind"),
                "discovery_root": metadata.get("discovery_root"),
                "adapter_path": metadata.get("adapter_path"),
                "adapter_name": metadata.get("adapter_name"),
                "adapter_digest": adapter_signature(metadata.get("adapter_path")),
                "runtime_fingerprint": GATEWAY_GENERATION_REVISION,
                "adapter_job_id": metadata.get("adapter_job_id"),
                "base_alias": metadata.get("base_alias"),
            }
            for alias, metadata in MODEL_METADATA.items()
        ]
    }


def prewarm_model(request: PrewarmModelRequest):
    load_started_at = time.perf_counter()
    repo, model, tokenizer = get_loaded_runtime(request.model)
    load_ms = round((time.perf_counter() - load_started_at) * 1000, 1)
    warmup_ms = 0.0
    sample = "SKIPPED"

    if request.warm_generate:
        warm_started_at = time.perf_counter()
        completion = generate_once(
            model,
            tokenizer,
            [
                {"role": "system", "content": "Reply with READY only."},
                {"role": "user", "content": "READY"},
            ],
            request.max_tokens,
            default_chat_template_kwargs(request.model),
        )
        warmup_ms = round((time.perf_counter() - warm_started_at) * 1000, 1)
        sample = finalize_visible_content(completion)

    return {
        "ok": True,
        "model": request.model,
        "repo": repo,
        "loaded_alias": loaded_alias,
        "load_ms": load_ms,
        "warmup_ms": warmup_ms,
        "sample": sample,
        "warmGenerate": request.warm_generate,
    }


def release_model():
    released_alias = release_loaded_runtime()
    return {
        "ok": True,
        "released_alias": released_alias,
        "loaded_alias": loaded_alias,
        "message": "Released the currently loaded local model.",
    }


def run_direct_tool(request: DirectToolRequest):
    if "confirmationToken" in request.arguments and request.tool_name not in {"write_file", "execute_command", "apply_patch"}:
        raise ValueError("This tool cannot be approved.")
    output = run_tool_handler(request.tool_name, request.arguments)
    return {
        "name": request.tool_name,
        "input": {k: v for k, v in request.arguments.items() if k != "confirmationToken"},
        "output": output,
    }


def reject_direct_confirmation(request: RejectConfirmationRequest):
    cancelled = cancel_confirmation(request.confirmation_token)
    return {
        "name": "confirmation_reject",
        "input": {},
        "output": json.dumps(
            {
                "status": "rejected_by_user" if cancelled else "unknown",
                "cancelled": cancelled,
                "message": "Rejected." if cancelled else "No pending confirmation found.",
            },
            ensure_ascii=False,
            indent=2,
        ),
    }


def chat_completions(request: ChatCompletionsRequest):
    global queued_requests, active_requests

    with state_lock:
        queued_requests += 1

    promoted_to_active = False
    try:
        repo, model, tokenizer = get_loaded_runtime(request.model)
        tool_mode = bool(request.tools) and request.tool_choice != "none"

        with inference_lock:
            with state_lock:
                queued_requests = max(0, queued_requests - 1)
                active_requests += 1
                promoted_to_active = True

            chat_template_kwargs = extract_chat_template_kwargs(request)

            if tool_mode:
                completion, tool_runs, warning, usage = run_local_tool_loop(request.model, model, tokenizer, request)
            else:
                prompt_messages = normalize_conversation(request.messages, tool_mode=False)
                completion, usage = generate_with_usage(
                    model,
                    tokenizer,
                    prompt_messages,
                    request.max_tokens,
                    chat_template_kwargs,
                )
                tool_runs = []
                warning = None
                if not completion.strip():
                    retry_messages = build_empty_response_recovery_messages(prompt_messages)
                    retry_completion, retry_usage = generate_with_usage(
                        model,
                        tokenizer,
                        retry_messages,
                        request.max_tokens,
                        chat_template_kwargs,
                    )
                    usage = {
                        "prompt_tokens": usage["prompt_tokens"] + retry_usage["prompt_tokens"],
                        "completion_tokens": usage["completion_tokens"] + retry_usage["completion_tokens"],
                        "total_tokens": usage["total_tokens"] + retry_usage["total_tokens"],
                    }
                    if retry_completion.strip():
                        completion = retry_completion
                        warning = "Recovered after an empty first local response."
                    else:
                        warning = "Local model returned an empty visible response twice."
    except Exception as exc:  # pragma: no cover - inference path
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    finally:
        with state_lock:
            if promoted_to_active:
                active_requests = max(0, active_requests - 1)
            else:
                queued_requests = max(0, queued_requests - 1)

    payload = {
        "id": f"chatcmpl-{uuid.uuid4().hex}",
        "object": "chat.completion",
        "created": int(time.time()),
        "model": request.model,
        "choices": [
            {
                "index": 0,
                "finish_reason": "stop",
                "message": {
                    "role": "assistant",
                    "content": completion,
                },
            }
        ],
        "usage": {
            "prompt_tokens": usage["prompt_tokens"],
            "completion_tokens": usage["completion_tokens"],
            "total_tokens": usage["total_tokens"],
        },
        "repo": repo,
        "tool_runs": tool_runs,
    }

    if warning:
        payload["warning"] = warning

    return payload


def chat_completions_stream(request: ChatCompletionsRequest):
    if request.tools and request.tool_choice != "none":
        raise HTTPException(status_code=400, detail="Streaming is available only for chat-only local requests.")
    prior_metrics = loaded_metrics
    repo, model, tokenizer = get_loaded_runtime(request.model)
    # A concurrent load may have completed while this request was waiting.
    residency = ("resident" if prior_metrics is loaded_metrics else "cold") if loaded_model is model else None

    def event_stream():
        global queued_requests, active_requests
        promoted_to_active = False
        with state_lock:
            queued_requests += 1
        try:
            with inference_lock:
                with state_lock:
                    queued_requests = max(0, queued_requests - 1)
                    active_requests += 1
                    promoted_to_active = True

                prompt_messages = normalize_conversation(request.messages, tool_mode=False)
                yield from stream_plain_completion(
                    model,
                    tokenizer,
                    request.model,
                    repo,
                    prompt_messages,
                    request.max_tokens,
                    extract_chat_template_kwargs(request),
                    personal_benchmark=request.personal_benchmark,
                    context_window=request.context_window,
                    allow_recovery=not request.stream,
                    residency=residency,
                )
        finally:
            with state_lock:
                if promoted_to_active:
                    active_requests = max(0, active_requests - 1)
                else:
                    queued_requests = max(0, queued_requests - 1)

    return event_stream()


def openai_chat_completions_stream(request: ChatCompletionsRequest):
    def event_stream():
        stream_id = None
        model = request.model
        created = int(time.time())
        for raw_event in chat_completions_stream(request):
            event = json.loads(raw_event)
            stream_id = event.get("id") or stream_id or f"chatcmpl-{uuid.uuid4().hex}"
            created = event.get("created") or created
            model = event.get("model") or model
            if event.get("type") == "delta":
                chunk = {
                    "id": stream_id,
                    "object": "chat.completion.chunk",
                    "created": created,
                    "model": model,
                    "choices": [
                        {
                            "index": 0,
                            "delta": {"content": event.get("delta", "")},
                            "finish_reason": None,
                        }
                    ],
                }
                yield f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n"
                continue
            if event.get("type") == "done":
                chunk = {
                    "id": stream_id,
                    "object": "chat.completion.chunk",
                    "created": created,
                    "model": model,
                    "choices": [
                        {
                            "index": 0,
                            "delta": {},
                            "finish_reason": event.get("finish_reason"),
                        }
                    ],
                    "usage": event.get("usage"),
                }
                yield f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n"
                yield "data: [DONE]\n\n"
                continue
            if event.get("type") == "error":
                error = {
                    "error": {
                        "type": "runtime_error",
                        "message": event.get("error") or "Local stream failed.",
                    }
                }
                yield f"data: {json.dumps(error, ensure_ascii=False)}\n\n"
                yield "data: [DONE]\n\n"

    return event_stream()


def read_json_body(handler: BaseHTTPRequestHandler) -> dict[str, Any]:
    content_length = int(handler.headers.get("Content-Length") or "0")
    raw_body = handler.rfile.read(content_length) if content_length > 0 else b""
    if not raw_body:
        return {}
    try:
        parsed = json.loads(raw_body.decode("utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid JSON body: {exc}") from exc
    if not isinstance(parsed, dict):
        raise HTTPException(status_code=400, detail="Request body must be a JSON object.")
    return parsed


@contextmanager
def admit_mlx_request(connection):
    """Wait outside the MLX worker and drop disconnected queued clients."""
    global queued_requests
    with state_lock:
        queued_requests += 1
    acquired = False
    try:
        try:
            acquired = mlx_request_lock.acquire(blocking=False)
            while not acquired:
                acquired = mlx_request_lock.acquire(timeout=0.25)
                # The request body has already been read. Never consume a
                # pipelined request when checking for a closed connection.
                if isinstance(connection, socket.socket) and select.select([connection], [], [], 0)[0]:
                    if not connection.recv(1, socket.MSG_PEEK):
                        raise BrokenPipeError
        finally:
            with state_lock:
                queued_requests -= 1
        yield
    finally:
        if acquired:
            mlx_request_lock.release()


class GatewayRequestHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "LocalMLXGateway/0.5.0"

    def log_message(self, format: str, *args):
        print(f"[http] {self.address_string()} - {format % args}", flush=True)

    def send_json(self, status_code: int, payload: dict[str, Any]):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def send_ndjson_stream(self, iterator):
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        self.close_connection = True
        for chunk in iterator:
            data = chunk.encode("utf-8") if isinstance(chunk, str) else bytes(chunk)
            self.wfile.write(data)
            self.wfile.flush()

    def send_sse_stream(self, iterator):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache, no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        self.close_connection = True
        for chunk in iterator:
            data = chunk.encode("utf-8") if isinstance(chunk, str) else bytes(chunk)
            self.wfile.write(data)
            self.wfile.flush()

    def dispatch_get(self, path: str):
        if path == "/health":
            return 200, health()
        if path == "/v1/models":
            return 200, list_models()
        raise HTTPException(status_code=404, detail=f"Unknown route: {path}")

    def dispatch_post(self, path: str, payload: dict[str, Any]):
        if path == "/v1/models/prewarm":
            return 200, prewarm_model(PrewarmModelRequest.from_payload(payload))
        if path == "/v1/models/release":
            return 200, release_model()
        if path == "/v1/tools/run":
            return 200, run_direct_tool(DirectToolRequest.from_payload(payload))
        if path == "/v1/tools/confirmations/reject":
            return 200, reject_direct_confirmation(RejectConfirmationRequest.from_payload(payload))
        if path == "/v1/chat/completions":
            request = ChatCompletionsRequest.from_payload(payload)
            if request.stream:
                return "sse", openai_chat_completions_stream(request)
            return 200, chat_completions(request)
        if path == "/v1/chat/completions/stream":
            return "stream", chat_completions_stream(ChatCompletionsRequest.from_payload(payload, managed_stream=True))
        raise HTTPException(status_code=404, detail=f"Unknown route: {path}")

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        try:
            status_code, payload = self.dispatch_get(path)
            self.send_json(status_code, payload)
        except HTTPException as exc:
            self.send_json(exc.status_code, {"detail": exc.detail})
        except Exception as exc:  # pragma: no cover - server edge
            print(f"[http] GET {path} failed error={exc}", flush=True)
            self.send_json(500, {"detail": str(exc)})

    def run_mlx_post(self, path, payload):
        with admit_mlx_request(self.connection):
            status, response = mlx_worker.submit(self.dispatch_post, path, payload).result()
            if status not in ("stream", "sse"):
                return status, response

            def chunks():
                # next() and close() both execute lazy MLX code. The handler
                # owns all socket I/O and requests only one chunk at a time.
                while True:
                    chunk = mlx_worker.submit(next, response, None).result()
                    if chunk is None:
                        return
                    yield chunk

            try:
                # These stream responses close the connection. Limit individual
                # writes to a stalled local client, never the model's compute.
                if self.connection.gettimeout() is None:
                    self.connection.settimeout(30)
                if status == "stream":
                    self.send_ndjson_stream(chunks())
                else:
                    self.send_sse_stream(chunks())
            except TimeoutError:
                self.close_connection = True
                print(f"[http] POST {path} stream timed out", flush=True)
            finally:
                mlx_worker.submit(response.close).result()
            return None

    def do_POST(self):
        path = self.path.split("?", 1)[0]
        try:
            payload = read_json_body(self)
            if path in MLX_ROUTES:
                result = self.run_mlx_post(path, payload)
                if result is None:
                    return
            else:
                result = self.dispatch_post(path, payload)
            self.send_json(*result)
        except HTTPException as exc:
            self.send_json(exc.status_code, {"detail": exc.detail})
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True
            print(f"[http] POST {path} client disconnected", flush=True)
        except Exception as exc:  # pragma: no cover - server edge
            print(f"[http] POST {path} failed error={exc}", flush=True)
            self.send_json(500, {"detail": str(exc)})


class ReusableThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True


if __name__ == "__main__":
    server = ReusableThreadingHTTPServer(("127.0.0.1", 4000), GatewayRequestHandler)
    server.daemon_threads = True
    print("[boot] local_model_gateway serving on http://127.0.0.1:4000", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        mlx_worker.shutdown(wait=True, cancel_futures=True)
