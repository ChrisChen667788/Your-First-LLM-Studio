import io
import json
import socket
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import Mock, patch

from scripts import local_model_gateway as gateway


CHAT = "/v1/chat/completions"
PROMPT = {"model": "base", "messages": [{"role": "user", "content": "你好"}]}


def invoke(path, payload, consume=None, connection=None):
    """Run the real handler on a fresh connection without a listener or MLX."""
    handler = gateway.GatewayRequestHandler.__new__(gateway.GatewayRequestHandler)
    handler.path = path
    raw = json.dumps(payload).encode()
    handler.headers = {"Content-Length": str(len(raw))}
    handler.rfile = io.BytesIO(raw)
    handler.connection = connection or Mock()
    if connection is None:
        handler.connection.gettimeout.return_value = None
    handler.send_json = Mock()
    handler.send_ndjson_stream = consume or list
    handler.send_sse_stream = consume or list
    handler.do_POST()
    return handler


class ThreadAffinityTests(unittest.TestCase):
    def setUp(self):
        worker = ThreadPoolExecutor(max_workers=1)
        self.addCleanup(worker.shutdown)
        patcher = patch.multiple(gateway, mlx_worker=worker, queued_requests=0, active_requests=0)
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_warmup_swap_stream_and_release_stay_on_one_thread_across_connections(self):
        work = []
        writers = []

        def record(step):
            work.append((step, threading.current_thread()))

        def load(alias):
            record("load " + alias)
            return "repo", object(), object()

        def generate(*args, **kwargs):
            record("generate")
            return "ok", {"prompt_tokens": 2, "completion_tokens": 1, "total_tokens": 3}

        def generate_stream(*args, **kwargs):
            record("first")
            yield '{"type":"delta","delta":"answer"}'
            record("last")
            yield '{"type":"done","finish_reason":"stop"}'

        def write(chunks):
            for chunk in chunks:
                writers.append(threading.current_thread())

        def post(*args):
            with ThreadPoolExecutor(max_workers=1) as client:
                return client.submit(invoke, *args).result(timeout=3)

        with patch.multiple(
            gateway, get_loaded_runtime=load, generate_with_usage=generate, stream_plain_completion=generate_stream,
            generate_once=lambda *a: record("warmup") or "READY", release_loaded_runtime=lambda: record("release"),
        ):
            post("/v1/models/prewarm", {"model": "base", "warm_generate": True})
            post(CHAT, PROMPT)
            post(CHAT + "/stream", {**PROMPT, "model": "adapter"}, write)
            post(CHAT, {**PROMPT, "model": "adapter", "stream": True}, write)
            post("/v1/models/release", {})
        self.assertEqual([step for step, _ in work], [
            "load base", "warmup", "load base", "generate",
            "load adapter", "first", "last", "load adapter", "first", "last", "release",
        ])
        self.assertEqual(len({thread for _, thread in work}), 1)
        self.assertEqual(len(set(writers)), 2)
        self.assertNotIn(work[0][1], writers)

    def test_disconnect_closes_in_generation_thread_and_unblocks_waiter(self):
        first_sent, disconnected = threading.Event(), threading.Event()
        trace = []

        def generate(*a, **kw):
            try:
                trace.append(("next", threading.current_thread()))
                yield '{"type":"delta","delta":"ok"}'
                raise AssertionError("A disconnected client must not advance generation")
            finally:
                trace.append(("close", threading.current_thread()))

        def write(stream):
            next(stream)
            first_sent.set()
            disconnected.wait(3)
            raise BrokenPipeError

        with patch.multiple(
            gateway, get_loaded_runtime=lambda alias: ("repo", object(), object()), stream_plain_completion=generate,
            refresh_model_repos=lambda: None, run_direct_tool=lambda req: {"ok": True},
            release_loaded_runtime=lambda: trace.append(("release", threading.current_thread())),
        ), ThreadPoolExecutor(max_workers=3) as clients:
            first = clients.submit(invoke, CHAT + "/stream", PROMPT, write)
            self.assertTrue(first_sent.wait(2))
            try:
                release = clients.submit(invoke, "/v1/models/release", {})
                until = time.monotonic() + 1
                while gateway.health()["queue_depth"] == 0 and time.monotonic() < until:
                    time.sleep(0.005)
                state = gateway.health()
                self.assertEqual((state["busy"], state["active_requests"], state["queue_depth"]), (True, 1, 1))
                tool = clients.submit(invoke, "/v1/tools/run", {"tool_name": "test"}).result(timeout=1)
                tool.send_json.assert_called_once_with(200, {"ok": True})
                self.assertFalse(release.done())
            finally:
                disconnected.set()
            first.result(timeout=2).send_json.assert_not_called()
            release.result(timeout=2).send_json.assert_called_once()
            self.assertFalse(gateway.health()["busy"])
            self.assertFalse(gateway.inference_lock.locked())
        self.assertEqual([step for step, _ in trace], ["next", "close", "release"])
        self.assertEqual(len({thread for _, thread in trace}), 1)

    def test_disconnected_waiter_does_not_generate_or_leak_queue_depth(self):
        reader, client = socket.socketpair()
        with reader, client, patch.object(gateway, "get_loaded_runtime") as load, ThreadPoolExecutor(1) as queue:
            with gateway.mlx_request_lock:
                client.close()
                result = queue.submit(invoke, CHAT, PROMPT, connection=reader).result(timeout=2)
                result.send_json.assert_not_called()
                load.assert_not_called()
                self.assertEqual(gateway.queued_requests, 0)
                self.assertTrue(gateway.mlx_request_lock.locked())

    def test_runtime_error_is_reported_once_and_never_retried(self):
        with patch.object(gateway, "get_loaded_runtime", side_effect=RuntimeError("stream unavailable")) as load:
            failed = invoke(CHAT + "/stream", PROMPT)
            failed.send_json.assert_called_once_with(500, {"detail": "stream unavailable"})
            load.assert_called_once_with("base")
            self.assertEqual((gateway.queued_requests, gateway.active_requests), (0, 0))
