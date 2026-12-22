#!/usr/bin/env python3
import os
import sys
from pathlib import Path

REPO_ID = os.environ.get("MODELSCOPE_REPO_ID", "haozi667788/first-llm-studio")
TOKEN = os.environ.get("MODELSCOPE_API_TOKEN") or os.environ.get("MODELSCOPE_TOKEN")
REVISION = os.environ.get("MODELSCOPE_REVISION")
SYNC_REMOTE_REPO = os.environ.get("MODELSCOPE_SYNC_REMOTE", "1").lower() not in {
    "0",
    "false",
    "no",
}
USE_UPLOAD_CACHE = os.environ.get("MODELSCOPE_USE_CACHE", "0").lower() not in {
    "0",
    "false",
    "no",
}
ROOT = Path(__file__).resolve().parents[1]
PACKAGE_DIR = ROOT / "dist" / "modelscope-first-llm-studio"

if not PACKAGE_DIR.exists():
    print(f"Package directory not found: {PACKAGE_DIR}", file=sys.stderr)
    print("Run ./scripts/prepare-modelscope-package.sh first.", file=sys.stderr)
    sys.exit(1)

try:
    from modelscope.hub.api import HubApi
except Exception as exc:
    print("modelscope SDK is not installed. Try: pip install modelscope", file=sys.stderr)
    print(str(exc), file=sys.stderr)
    sys.exit(1)

api = HubApi()
TOKEN = TOKEN or getattr(api, "token", None)

if not TOKEN:
    print(
        "MODELSCOPE_API_TOKEN is required when the ModelScope SDK is not logged in.",
        file=sys.stderr,
    )
    sys.exit(1)

if hasattr(api, "session") and hasattr(api.session, "request"):
    _original_request = api.session.request

    def _request_with_timeout(method, url, **kwargs):
        kwargs["timeout"] = 600
        return _original_request(method, url, **kwargs)

    api.session.request = _request_with_timeout
api.create_repo(
    repo_id=REPO_ID,
    token=TOKEN,
    visibility="public",
    repo_type="model",
    chinese_name="First LLM Studio｜本地优先 LLM 工作台",
    license="LicenseRef-MITNC-1.0",
    exist_ok=True,
    create_default_config=False,
)

version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
commit_message = os.environ.get(
    "MODELSCOPE_COMMIT_MESSAGE",
    f"Sync First LLM Studio v{version}",
)
commit_description = os.environ.get(
    "MODELSCOPE_COMMIT_DESCRIPTION",
    "Upload the committed Git tree so ModelScope and GitHub stay file-identical.",
)

try:
    commit_info = api.upload_folder(
        repo_id=REPO_ID,
        folder_path=str(PACKAGE_DIR),
        commit_message=commit_message,
        commit_description=commit_description,
        token=TOKEN,
        repo_type="model",
        revision=REVISION,
        sync_remote_repo=SYNC_REMOTE_REPO,
        use_cache=USE_UPLOAD_CACHE,
    )
    print(getattr(commit_info, "commit_url", commit_info))
except Exception as exc:
    print(f"upload_folder failed, falling back to per-file upload: {exc}", file=sys.stderr)
    files = sorted(path for path in PACKAGE_DIR.rglob("*") if path.is_file())
    last_result = None
    for file_path in files:
        repo_path = file_path.relative_to(PACKAGE_DIR).as_posix()
        last_result = api.upload_file(
            path_or_fileobj=str(file_path),
            path_in_repo=repo_path,
            repo_id=REPO_ID,
            token=TOKEN,
            repo_type="model",
            commit_message=f"Update {repo_path}",
            commit_description=commit_description,
            disable_tqdm=True,
        )
        print(f"uploaded {repo_path}", flush=True)
    print(getattr(last_result, "commit_url", last_result))
