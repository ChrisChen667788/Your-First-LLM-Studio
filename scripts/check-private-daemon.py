"""Run a small installed Ollama model under macOS outbound restrictions.

The sibling TypeScript probe tests Studio against its fixed address. This
complementary test isolates a separate daemon and its runner on a spare port.
No user daemon, model directory or configuration is changed.
"""
import errno
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time

POLICY = ('(version 1)(allow default)(deny network-outbound)'
          '(allow network-outbound (remote tcp "localhost:*"))')


def clone_model(model, dest):
    if not re.fullmatch(r"[a-z0-9][a-z0-9._-]*:[a-z0-9][a-z0-9._-]*", model):
        raise ValueError("Choose an installed library model with an explicit tag.")
    source = Path(os.environ.get("OLLAMA_MODELS") or Path.home() / ".ollama/models").resolve()
    path = Path("manifests/registry.ollama.ai/library", *model.split(":"))
    raw = (source / path).read_bytes()
    manifest = json.loads(raw)
    rows = [manifest["config"], *manifest["layers"]]
    if not 0 < sum(row["size"] for row in rows) <= 2 * 1024**3:
        raise ValueError("This smoke test only accepts models up to 2 GiB.")
    if not any(row["mediaType"] == "application/vnd.ollama.image.model" for row in rows):
        raise ValueError("No installed model layer.")
    (dest / path).parent.mkdir(parents=True)
    (dest / path).write_bytes(raw)
    (dest / "blobs").mkdir()
    for row in rows:
        if not re.fullmatch(r"sha256:[0-9a-f]{64}", row["digest"]):
            raise ValueError("Invalid layer digest.")
        blob = Path("blobs", row["digest"].replace(":", "-"))
        origin = source / blob
        if origin.is_symlink() or not origin.resolve().is_relative_to(source) or origin.stat().st_size != row["size"]:
            raise ValueError("Invalid model file.")
        if not (dest / blob).exists():
            subprocess.run(["/bin/cp", "-c", origin, dest / blob], check=True)
        with (dest / blob).open("rb") as handle:
            digest = hashlib.file_digest(handle, "sha256").hexdigest()
        if digest != row["digest"][7:]:
            raise ValueError("Installed model layer failed verification.")
    return hashlib.sha256(raw).hexdigest()


def query(port, path, body=None, timeout=4):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        conn.request("POST" if body else "GET", path, json.dumps(body) if body else None,
                     {"Content-Type": "application/json"})
        res = conn.getresponse()
        if res.status != 200:
            raise RuntimeError(f"Local request failed with HTTP {res.status}.")
        return json.loads(res.read(2**20))
    finally:
        conn.close()


def exercise(ollama, model, digest):
    with socket.socket() as sock:
        sock.settimeout(3)
        # Another loopback address. The test must fail before any packet is sent.
        code = sock.connect_ex(("127.0.0.2", 11434))
        if code not in (errno.EPERM, errno.EACCES):
            raise RuntimeError("Kernel denied-connection control failed.")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    os.environ["OLLAMA_HOST"] = f"127.0.0.1:{port}"
    child = subprocess.Popen([ollama, "serve"], start_new_session=True,
                             stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        deadline = time.monotonic() + 60
        while child.poll() is None and time.monotonic() < deadline:
            try:
                models = query(port, "/api/tags")["models"]
                break
            except ConnectionRefusedError:
                time.sleep(0.25)
        else:
            raise RuntimeError("The isolated daemon did not start.")
        if len(models) != 1 or models[0]["name"] != model or models[0]["digest"] != digest:
            raise RuntimeError("The isolated service did not report the verified artifact.")
        reply = query(port, "/v1/chat/completions", {
            "model": model, "stream": False, "max_tokens": 24, "reasoning_effort": "none",
            "messages": [{"role": "user", "content": "Return just the number for 2+2."}]
        }, timeout=240)
        if not reply["choices"][0]["message"]["content"].strip() or child.poll() is not None:
            raise RuntimeError("No response from the isolated model.")
        print(json.dumps(dict(daemon="ollama", policy="localhost-tcp", control=errno.errorcode[code],
                              verifiedLayers=True, manifestMatched=True, reply=True)))
    finally:
        try:
            os.killpg(child.pid, signal.SIGTERM)
            child.wait(10)
        except subprocess.TimeoutExpired:
            os.killpg(child.pid, signal.SIGKILL)
            child.wait()
        except ProcessLookupError:
            child.wait()


def main():
    if sys.platform != "darwin" or sys.version_info < (3, 11):
        raise SystemExit("Requires macOS, Python 3.11+ and a local Ollama installation.")
    if len(sys.argv) == 5 and sys.argv[1] == "--child":
        exercise(*sys.argv[2:])
        return
    ollama = shutil.which("ollama")
    if not ollama or len(sys.argv) != 2:
        raise SystemExit("Usage: python scripts/check-private-daemon.py <installed-model:tag>")
    with tempfile.TemporaryDirectory(prefix="studio-ollama-") as tmp:
        root = Path(tmp).resolve()
        digest = clone_model(sys.argv[1], root / "models")
        env = dict(HOME=str(root), TMPDIR=str(root), PATH="/usr/bin:/bin:/usr/sbin:/sbin",
                   OLLAMA_MODELS=str(root / "models"), OLLAMA_NO_CLOUD="1", OLLAMA_NUM_PARALLEL="1",
                   OLLAMA_CONTEXT_LENGTH="2048")
        subprocess.run(["/usr/bin/sandbox-exec", "-p", POLICY, sys.executable, "-I", __file__,
                        "--child", ollama, sys.argv[1], digest], env=env, check=True)


if __name__ == "__main__":
    main()
