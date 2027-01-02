import json
import logging
import re
import signal
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer, ThreadingHTTPServer

import httpx
import pytest
import uncoil
from uncoil import UncoilClient


@pytest.fixture(autouse=True)
def all_text(monkeypatch):
    """These tests look at text that is only sent with this setting on. test_all_text.py covers the default."""
    monkeypatch.setenv("UNCOIL_CAPTURE_ALL_TEXT", "true")

KEY = "uncoil_sk_live_xxxxxxxxxxxx"
MAX_ID = 200


def problem(body):
    """Mirrors the required-field checks of the ingest route (src/lib/ingest-payload.ts)."""
    for key in ("spanId", "runId", "spanType", "createdAt"):
        if not isinstance(body.get(key), str) or not body[key]:
            return f"{key} must be a string"
    if len(body["spanId"]) > MAX_ID or len(body["runId"]) > MAX_ID:
        return "id too long"
    latency = body.get("latencyMs")
    if isinstance(latency, bool) or not isinstance(latency, (int, float)) or latency < 0:
        return "latencyMs must be a non-negative number"
    if not any(k in body for k in ("input", "output", "attachments")):
        return "input, output or attachments is required"
    for key in ("costUsd", "inputTokens", "outputTokens", "ttftMs", "retryCount"):
        if key in body and (isinstance(body[key], bool) or not isinstance(body[key], (int, float)) or body[key] < 0):
            return f"{key} must be a non-negative number"
    for key in ("modelId", "toolName", "parentSpanId", "sessionId", "endUserId", "environment", "release", "traceName", "errorType", "errorMessage"):
        if key in body and not isinstance(body[key], str):
            return f"{key} must be a string"
    if "tags" in body and (not isinstance(body["tags"], list) or not all(isinstance(t, str) for t in body["tags"])):
        return "tags must be an array of strings"
    if "tags" in body and (len(body["tags"]) > 20 or any(len(t) > 64 for t in body["tags"])):
        return "tags must have at most 20 entries of up to 64 characters"
    if "metadata" in body and not isinstance(body["metadata"], dict):
        return "metadata must be an object"
    return None


@pytest.fixture
def ingest_server():
    received, rejected, auth = [], [], []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            auth.append(self.headers.get("Authorization"))
            error = None if self.path == "/api/ingest" else "not found"
            if error is None and self.headers.get("Authorization") != f"Bearer {KEY}":
                error = "unauthorized"
            error = error or problem(body)
            if error:
                rejected.append({"error": error, "body": body})
            else:
                received.append(body)
            payload = json.dumps({"error": error} if error else {"ok": True}).encode()
            self.send_response(400 if error else 200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

    server = HTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{server.server_port}", received, rejected, auth
    server.shutdown()
    thread.join()


def test_traced_run_reaches_ingest_in_the_expected_shape(ingest_server):
    host, received, rejected, auth = ingest_server
    warnings = []
    client = UncoilClient(api_key=KEY, host=host, session_id="session_1", end_user_id="user_1", on_error=lambda e: warnings.append(str(e)))

    @uncoil.trace_agent(client=client, name="weather-agent")
    def agent(question):
        uncoil.llm_call(question, "It is 4C in Oslo.", "test-model", 0.002, 120, client=client, input_tokens=12, output_tokens=4)
        return uncoil.tool_call("get_weather", {"city": "Oslo"}, {"tempC": 4}, 30, client=client)

    agent("Weather in Oslo?")
    assert client.flush(10)

    assert rejected == [] and warnings == []
    assert set(auth) == {f"Bearer {KEY}"}
    assert len({s["runId"] for s in received}) == 1
    assert len({s["spanId"] for s in received}) == len(received)
    root = next(s for s in received if "parentSpanId" not in s)
    assert root["traceName"] == "weather-agent" and root["endUserId"] == "user_1" and root["sessionId"] == "session_1"
    assert json.loads(root["input"]) == ["Weather in Oslo?"]
    llm = next(s for s in received if s["spanType"] == "llm_call")
    assert llm["inputTokens"] == 12 and llm["outputTokens"] == 4 and llm["costUsd"] == 0.002
    assert llm["parentSpanId"] == root["spanId"]
    tool = next(s for s in received if s.get("toolName") == "get_weather")
    assert tool["parentSpanId"] == root["spanId"]


def test_failed_run_keeps_original_request_separate_from_tool_arguments(ingest_server):
    host, received, rejected, _ = ingest_server
    client = UncoilClient(api_key=KEY, host=host, capture_content=True)

    @uncoil.trace_agent(client=client, name="shipping")
    def quote(destination):
        with uncoil.span("lookup", type="tool", input={"country": "Norway"}, client=client):
            raise ValueError("Expected country code")

    with pytest.raises(ValueError, match="Expected country code"):
        quote("Oslo, Norway")
    assert client.flush(10)
    assert not rejected
    root = next(s for s in received if not s.get("parentSpanId"))
    tool = next(s for s in received if s.get("parentSpanId") == root["spanId"])
    assert root["spanType"] == "error"
    assert json.loads(root["input"]) == ["Oslo, Norway"]
    assert json.loads(tool["input"]) == {"country": "Norway"}


def test_tags_over_the_ingest_limits_are_trimmed_with_one_warning(ingest_server):
    host, received, rejected, _ = ingest_server
    codes = []
    tags = ["x" * 70] + [f"tag-{i}" for i in range(24)]
    client = UncoilClient(api_key=KEY, host=host, tags=tags, on_error=lambda e: codes.append(e.code))

    @uncoil.trace_agent(client=client, name="tagged-agent", tags=tags)
    def agent():
        uncoil.tool_call("lookup", {}, {}, 5, client=client)

    agent()
    agent()
    assert client.flush(10)

    assert rejected == []
    assert len(received) == 4
    for span in received:
        assert span["tags"] == ["x" * 64] + tags[1:20]
    assert codes == ["bad_tags"]


def test_requests_fallback_waits_as_long_as_the_httpx_path(ingest_server, monkeypatch):
    host, received, rejected, _ = ingest_server
    client = UncoilClient(api_key=KEY, host=host)
    client._http = None  # as when httpx is not installed
    timeouts = []
    real_post = uncoil._requests_fallback.post

    def post(*args, **kwargs):
        timeouts.append(kwargs.get("timeout"))
        return real_post(*args, **kwargs)

    monkeypatch.setattr(uncoil._requests_fallback, "post", post)
    uncoil.llm_call("hi", "hello", "test-model", 0.001, 50, client=client)
    assert client.flush(10)

    assert len(received) == 2 and rejected == []
    assert timeouts == [uncoil.INGEST_TIMEOUT_SECONDS] * 2 and uncoil.INGEST_TIMEOUT_SECONDS == 10


def test_long_metadata_values_are_trimmed_like_the_ts_sdk(ingest_server):
    host, received, rejected, _ = ingest_server
    client = UncoilClient(api_key=KEY, host=host, metadata={"team": "search"})
    uncoil.tool_call("load", "in", "out", 5, client=client, metadata={"doc": "x" * 2_000_000, "rows": [{"id": 1}] * 2_000, "n": 7})
    assert client.flush(10)

    assert rejected == []
    meta = received[0]["metadata"]
    assert re.fullmatch(r"x+… \[truncated 199\d{4} chars\] …x+", meta["doc"]) and len(meta["doc"]) <= 10_000
    rows = json.loads(meta["rows"])
    assert rows[0] == rows[-1] == {"id": 1} and "items left out" in str(rows) and len(meta["rows"]) <= 10_000
    assert meta["n"] == 7 and meta["team"] == "search"


def test_spans_left_on_disk_by_a_crashed_process_are_sent_on_the_next_start(ingest_server, tmp_path):
    import os
    import socket
    host, received, rejected, _ = ingest_server
    with socket.socket() as probe:  # a port with nothing listening stands in for a network outage
        probe.bind(("127.0.0.1", 0))
        dead_host = f"http://127.0.0.1:{probe.getsockname()[1]}"
    offline = UncoilClient(api_key=KEY, host=dead_host, spool=str(tmp_path), on_error=lambda e: None)
    offline.ingest(spanType="tool_call", toolName="get_weather", runId="run-1", input={"city": "Oslo"}, output={"tempC": 4}, latencyMs=30, costUsd=0)
    assert not offline.flush(0.5)
    files = os.listdir(tmp_path)
    assert len(files) == 1
    assert "get_weather" in (tmp_path / files[0]).read_text()
    # Rename the file as if the process that wrote it had exited.
    os.rename(tmp_path / files[0], tmp_path / files[0].replace(f".{os.getpid()}.", ".999999999."))

    other_key = UncoilClient(api_key="uncoil_sk_live_zzzzzzzzzzzz", host=host, spool=str(tmp_path))
    assert other_key.flush(10) and received == []

    client = UncoilClient(api_key=KEY, host=host, spool=str(tmp_path))
    assert client.flush(10)
    assert rejected == [] and [s.get("toolName") for s in received] == ["get_weather"]
    assert os.listdir(tmp_path) == []


@pytest.mark.parametrize("settings, sends_text", [({"capture_content": False}, False), ({"redact": {"patterns": ["SECRETTEXT"]}}, False), ({}, True)])
def test_spans_left_on_disk_follow_the_settings_of_the_run_that_sends_them(ingest_server, tmp_path, settings, sends_text):
    host, received, rejected, _ = ingest_server
    text = "SECRETTEXT of bob@example.com"
    cut = "y" * 10_000 + "\u2026 [truncated 50 chars]"
    from uncoil.spool import Spool
    prefix = Spool.create(KEY, str(tmp_path)).prefix
    with open(tmp_path / f"{prefix}.999999999.1-0.jsonl", "w", encoding="utf-8") as handle:
        # A list of tool calls that was too long to send was saved as one text.
        for calls in ([{"name": "search", "arguments": text}], json.dumps([{"name": "search", "arguments": text}])):
            handle.write(json.dumps({"spanId": f"s-{type(calls).__name__}", "runId": "r1", "spanType": "llm_call", "createdAt": "2026-01-01T00:00:00Z", "latencyMs": 1, "inputTokens": 7,
                                     "input": text, "output": cut, "errorMessage": text, "stackTrace": text, "metadata": {"toolCalls": calls},
                                     "attachments": [{"type": "image", "mediaType": "image/png", "data": "SECRETIMAGE"}]}) + "\n")
    client = UncoilClient(api_key=KEY, host=host, spool=str(tmp_path), **settings)
    assert client.flush(10)
    assert rejected == [] and [s["inputTokens"] for s in received] == [7, 7]
    bodies = [json.dumps(s) for s in received]
    assert not any("SECRETIMAGE" in body or "bob@example" in body for body in bodies)  # pictures are off and emails are masked by default
    assert [("SECRETTEXT" in body) for body in bodies] == [sends_text] * 2
    if sends_text: assert received[0]["output"] == cut  # cut once, not again


@pytest.mark.parametrize("env, spool, files", [
    (None, None, 0), ("maybe", None, 0), ("off", None, 0), ("on", False, 0), ("on", " off ", 0), ("on", " ", 0),
    ("on", None, 1), (None, True, 1), (None, "true", 1),
])
def test_spans_go_to_disk_only_when_the_app_asks_for_it(tmp_path, monkeypatch, env, spool, files):
    import os
    import socket
    monkeypatch.setenv("UNCOIL_SPOOL_DIR", str(tmp_path))
    monkeypatch.delenv("UNCOIL_SPOOL", raising=False)
    if env:
        monkeypatch.setenv("UNCOIL_SPOOL", env)
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        dead_host = f"http://127.0.0.1:{probe.getsockname()[1]}"
    errors = []
    client = UncoilClient(api_key=KEY, host=dead_host, spool=spool, on_error=errors.append)
    uncoil.tool_call("get_weather", {"city": "Oslo"}, {"tempC": 4}, 30, client=client)
    assert not client.flush(0.5)
    assert len(os.listdir(tmp_path)) == files
    assert ("sent at the next start" if files else "are dropped") in str(errors[0])
    assert ("set UNCOIL_SPOOL=on" in str(errors[0])) == (spool is None and env is None)  # only when the app has not decided itself


def test_old_files_are_deleted_whatever_key_or_crash_left_them(tmp_path):
    import os
    from uncoil.spool import Spool
    names = ["aaaaaaaaaaaa.1.1-0.jsonl", "aaaaaaaaaaaa.1.1-1.jsonl.claim-7", "aaaaaaaaaaaa.1.1-2.jsonl.tmp"]
    new = [name.replace("a" * 12, "b" * 12) for name in names]
    for name in [*names, *new, "notes.txt"]:
        (tmp_path / name).write_text("{}")
    for name in [*names, "notes.txt"]:
        os.utime(tmp_path / name, (1, 1))
    assert Spool.create(KEY, str(tmp_path)).take_abandoned()[0] == []
    assert sorted(os.listdir(tmp_path)) == [*new, "notes.txt"]


def test_a_forked_child_writes_its_own_spool_file(tmp_path, monkeypatch):
    import os
    from uncoil.spool import Spool
    spool = Spool(str(tmp_path), "abcdefabcdef")
    spool.write("parent-span", '{"spanId": "parent-span"}')
    parent_file = spool.file
    monkeypatch.setattr(os, "getpid", lambda: 424242)
    spool.write("child-span", '{"spanId": "child-span"}')
    spool.compact()
    assert spool.file != parent_file
    assert "parent-span" in open(parent_file).read() and "child-span" not in open(parent_file).read()


EXIT_SCRIPT = """
import time, uncoil, httpx
class Slow:
    left = {answers}
    def post(self, *args, **kwargs):
        if Slow.left <= 0:
            time.sleep(60)
        Slow.left -= 1
        time.sleep({delay})
        return httpx.Response({status}, headers={{"Retry-After": "30"}})
client = uncoil.UncoilClient(api_key="uncoil_sk_live_xxxxxxxxxxxx", spool={spool!r})
client._http = Slow()
@uncoil.observe(client=client)
def quick(i):
    return i
for i in range({steps}):
    quick(i)
"""


def run_exit_script(**options):
    import time
    started = time.monotonic()
    done = subprocess.run([sys.executable, "-c", EXIT_SCRIPT.format(**{"spool": False, "status": 202, "steps": 100, "delay": 0.03, **options})], capture_output=True, text=True, timeout=40)
    assert done.returncode == 0, done.stderr
    if options.get("status", 202) == 202:
        assert done.stdout == ""  # a script's own output stays clean
    return done.stderr, time.monotonic() - started


def test_a_short_script_without_flush_sends_every_step_while_uncoil_keeps_answering():
    out, _ = run_exit_script(answers=1000, steps=85)  # 85 steps of 30 ms: past the two seconds an unreachable server gets
    assert "before" not in out


def test_a_script_that_ends_with_unsent_steps_says_so_and_does_not_hang(tmp_path):
    out, seconds = run_exit_script(answers=20)
    assert "The program ended before 80 spans were sent. They are lost." in out
    assert seconds < 8
    out, _ = run_exit_script(answers=20, spool=str(tmp_path))
    assert "80 spans were sent. They are saved on this machine" in out


def test_refused_steps_do_not_hold_up_the_end_of_a_script():
    out, _ = run_exit_script(answers=1000, status=401, steps=900)
    assert "spans were sent" in out


def test_a_quick_script_gets_199_steps_in_before_it_ends():
    out, seconds = run_exit_script(answers=1000, steps=199, delay=0.08)  # one at a time this takes 16 seconds
    assert "before" not in out
    assert seconds < 6


def test_a_script_does_not_wait_at_exit_for_a_pause_that_outlasts_it():
    out, seconds = run_exit_script(answers=1000, status=429)
    assert "The program ended before 100 spans were sent" in out
    assert seconds < 2.5


def test_a_long_queue_ends_well_before_a_container_is_killed():
    out, seconds = run_exit_script(answers=1000, steps=900, delay=0.1)
    assert "spans were sent" in out
    assert seconds < 8


class LimitedServer:
    """Takes ``limit`` spans per window like the ingest route, then answers 429 until the window is over."""

    def __init__(self, limit, window, code="rate_limit_exceeded", latency=0.0):
        import time
        self.pause, self.latency = time.sleep, latency
        self.now, self.limit, self.window, self.code = time.monotonic, limit, window, code
        self.lock, self.opened, self.used = threading.Lock(), 0.0, 0
        self.ids, self.refused = [], 0

    def post(self, url, headers=None, json=None, **kwargs):
        import httpx
        with self.lock:
            now = self.now()
            if now - self.opened >= self.window:
                self.opened, self.used = now, 0
            self.used += 1
            if self.used <= self.limit:
                self.ids.append(json["spanId"])
                accepted = True
            else:
                accepted, self.refused = False, self.refused + 1
            wait = self.window - (now - self.opened)
        if accepted:
            self.pause(self.latency)
            return httpx.Response(202)
        return httpx.Response(429, headers={"Retry-After": str(wait), "X-RateLimit-Limit": str(self.limit)}, json={"code": self.code})


def limited_client(server, spool):
    seen = []
    client = UncoilClient(api_key=KEY, spool=spool, on_error=seen.append)
    client._http = server
    return client, seen


def test_steps_over_the_per_minute_limit_wait_and_each_arrives_once(tmp_path):
    server = LimitedServer(limit=60, window=1.0)
    client, seen = limited_client(server, str(tmp_path))
    ids = [f"s{i}" for i in range(200)]
    for span_id in ids:
        client.ingest(spanId=span_id, runId="r", spanType="tool", input="x")
    assert client.flush(20)
    assert sorted(server.ids) == sorted(ids)
    # Waiting spans do not keep knocking, which would pause a Free key: one burst, then one request open at a time.
    assert server.refused <= client.MAX_SENDERS + 4
    assert [e.code for e in seen] == ["rate_limited"]
    assert list(tmp_path.iterdir()) == []


def test_no_step_is_held_back_while_newer_ones_go_out_after_a_refusal(tmp_path):
    server = LimitedServer(limit=60, window=1.0, latency=0.005)
    client, _ = limited_client(server, str(tmp_path))
    for i in range(200):
        client.ingest(spanId=f"s{i}", runId="r", spanType="tool", input="x")
    assert client.flush(20)
    sent = [int(span_id[1:]) for span_id in server.ids]
    overtaken = max(sum(later > step for later in sent[:place]) for place, step in enumerate(sent))
    assert overtaken <= 4 * client.MAX_SENDERS


def test_a_small_limit_leaves_one_request_open_at_a_time_after_a_refusal(tmp_path):
    server = LimitedServer(limit=5, window=0.2)
    client, _ = limited_client(server, str(tmp_path))
    for i in range(10):
        client.ingest(spanId=f"s{i}", runId="r", spanType="tool", input="x")
    assert client.flush(20) and server.refused
    assert client._max_open == 1


def test_a_large_limit_keeps_all_senders_after_a_refusal(tmp_path):
    from uncoil import SMALL_LIMIT_PER_MINUTE
    server = LimitedServer(limit=5, window=0.2)
    client, _ = limited_client(server, str(tmp_path))
    post = server.post

    def post_with_large_limit(*args, **kwargs):
        response = post(*args, **kwargs)
        if response.status_code == 429:
            response.headers["X-RateLimit-Limit"] = str(SMALL_LIMIT_PER_MINUTE)
        return response
    server.post = post_with_large_limit
    for i in range(10):
        client.ingest(spanId=f"s{i}", runId="r", spanType="tool", input="x")
    assert client.flush(20) and server.refused
    assert client._max_open == client.MAX_SENDERS


def test_flush_returns_at_once_when_the_pause_is_longer_than_its_timeout(tmp_path):
    import time
    server = LimitedServer(limit=4, window=4.0)
    client, _ = limited_client(server, str(tmp_path))
    ids = [f"s{i}" for i in range(5)]
    for span_id in ids:
        client.ingest(spanId=span_id, runId="r", spanType="tool", input="x")
    started = time.monotonic()
    assert client.flush(3) is False
    assert time.monotonic() - started < 1
    # A step left waiting would also make uncoil.flush(), which covers every client, return False in later tests.
    assert client.flush(20)
    assert server.ids == ids


def test_a_used_up_plan_is_not_asked_again_for_the_same_step(tmp_path):
    server = LimitedServer(limit=0, window=30.0, code="plan_limit_reached")
    client, seen = limited_client(server, str(tmp_path))
    client.ingest(spanId="s1", runId="r", spanType="tool", input="x")
    assert client.flush(5)
    assert server.refused == 1 and [e.code for e in seen] == ["plan_limit_reached"]


def test_waiting_steps_are_not_sent_once_the_plan_is_used_up(tmp_path):
    server = LimitedServer(limit=0, window=30.0, code="daily_limit_reached")
    client, seen = limited_client(server, str(tmp_path))
    for i in range(300):
        client.ingest(spanId=f"s{i}", runId="r", spanType="tool", input="x")
    assert client.flush(5)
    client.ingest(spanId="later", runId="r", spanType="tool", input="x")
    assert client.flush(5)
    assert server.refused <= client.MAX_SENDERS
    assert [e.code for e in seen] == ["daily_limit_reached"]
    assert sum(len(path.read_text().splitlines()) for path in tmp_path.iterdir()) == 301  # kept for a later start


def test_a_problem_that_many_senders_hit_at_once_is_reported_once():
    class SlowSet(set):
        def __contains__(self, item):
            import time
            found = super().__contains__(item)
            time.sleep(0.02)
            return found

    seen = []
    client = UncoilClient(api_key=KEY, spool=False, on_error=seen.append)
    client._warned = SlowSet()
    threads = [threading.Thread(target=client._check_response, args=(429,)) for _ in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert [e.code for e in seen] == ["rate_limited"]


def test_a_full_spool_file_is_not_rewritten_for_every_step(tmp_path, monkeypatch):
    from uncoil import spool as spool_module
    spool = spool_module.Spool.create(KEY, str(tmp_path))
    rewrites = []
    compact = spool._compact
    monkeypatch.setattr(spool, "_compact", lambda: (rewrites.append(1), compact()))

    def line(span_id):
        return json.dumps({"spanId": span_id, "input": "x" * 100_000})

    fits = spool_module.MAX_SPOOL_FILE_BYTES // (len(line("s100")) + 1)
    for i in range(fits + 200):
        spool.write(f"s{100 + i}", line(f"s{100 + i}"))
    assert rewrites == []
    for i in range(fits // 2):
        spool.done(f"s{100 + i}")
    for i in range(20):
        spool.write(f"n{i}", line(f"n{i}"))
    assert len(rewrites) == 1
    saved = next(tmp_path.iterdir()).read_text()
    assert '"n19"' in saved and '"s100"' not in saved


def test_a_few_steps_are_still_sent_in_order(tmp_path):
    server = LimitedServer(limit=1000, window=30.0)
    client, _ = limited_client(server, str(tmp_path))
    ids = [f"s{i}" for i in range(9)]
    for span_id in ids:
        client.ingest(spanId=span_id, runId="r", spanType="tool", input="x")
    assert client.flush(5)
    assert server.ids == ids


@pytest.mark.parametrize("method", ["fork", "forkserver", "spawn"])
def test_a_worker_process_sends_its_steps_before_it_ends(tmp_path, method):
    import http.server
    import multiprocessing
    if method not in multiprocessing.get_all_start_methods(): pytest.skip("not on this system")
    got = []

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_POST(self):
            got.append(json.loads(self.rfile.read(int(self.headers["Content-Length"])))["spanType"])
            self.send_response(202), self.send_header("Content-Length", "2"), self.end_headers()
            self.wfile.write(b"{}")

        def log_message(self, *args): pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    script = tmp_path / "batch.py"
    script.write_text(f"""
import multiprocessing, uncoil
@uncoil.trace_agent(client=uncoil.UncoilClient(api_key="uncoil_sk_live_xxxxxxxxxxxx", host="http://127.0.0.1:{server.server_port}"))
def agent(n): return n
if __name__ == "__main__":
    workers = [multiprocessing.get_context("{method}").Process(target=agent, args=(n,)) for n in range(3)]
    for worker in workers: worker.start()
    for worker in workers: worker.join()
""")
    subprocess.run([sys.executable, str(script)], check=True, timeout=60)
    server.shutdown()
    assert got == ["run_end"] * 3


@pytest.mark.parametrize("value, kept", [
    (float("nan"), "nan"), ({"a": [1, float("inf")], "b": 2}, {"a": [1, "inf"], "b": 2}), ({(1, 2): 3}, {"(1, 2)": 3}),
    ("half \ud83d", "half ?"), ({"half \ud83d": ["\ud83d"]}, {"half ?": ["?"]}), ([10 ** 5000], ["[int could not be read]"]),
])
def test_metadata_that_json_cannot_hold_does_not_lose_the_step(value, kept):
    sent = uncoil._cap_metadata({"score": value, ("a", "b"): 1, "plain": 1})
    assert sent["plain"] == sent["('a', 'b')"] == 1
    assert sent["score"] == kept
    json.dumps(sent, allow_nan=False, ensure_ascii=False).encode("utf-8")


@pytest.mark.parametrize("way", ["span", "observe", "trace_agent", "log handler"])
def test_an_app_that_traces_the_http_client_gets_no_steps_of_the_sdks_own_requests(ingest_server, monkeypatch, way):
    host, received, rejected, _ = ingest_server
    client = UncoilClient(api_key=KEY, host=host, project_id="p1")
    send, calls = httpx.Client.send, []

    def recorded(*args, **kwargs):
        calls.append(1)
        if way == "log handler":
            with uncoil.span("log", client=client): return None
        return send(*args, **kwargs)

    if way == "span":
        def traced(*args, **kwargs):
            with uncoil.span("http", client=client): return recorded(*args, **kwargs)
    elif way == "observe": traced = uncoil.observe(client=client)(recorded)
    else: traced = uncoil.trace_agent(client)(recorded)
    if way == "log handler":
        handler = logging.Handler()
        handler.emit = recorded
        log = logging.getLogger("httpx")
        monkeypatch.setattr(log, "handlers", [handler])
        monkeypatch.setattr(log, "level", logging.INFO)
        monkeypatch.setattr(log, "_cache", {})
    else:
        monkeypatch.setattr(httpx.Client, "send", traced)

    with uncoil.span("step", client=client): pass
    client.feedback("run", True)
    assert client.flush(5)
    client.feedback("run", True)
    time.sleep(0.2)
    assert len(calls) >= 2 and client.flush(5)
    assert [step["toolName"] for step in received] == ["step"]


def test_a_redact_function_that_calls_traced_code_adds_no_steps(ingest_server):
    host, received, rejected, _ = ingest_server

    @uncoil.trace_agent()
    def scrub(text):
        with uncoil.span("inner", type="llm") as step: step.set(model="m", cost_usd=1)
        return text.replace("secret", "***")

    client = UncoilClient(api_key=KEY, host=host, redact={"fn": scrub})

    @uncoil.trace_agent(client)
    def agent(text): return text

    assert agent("a secret") == "a secret"
    assert client.flush(5) and uncoil.last_run_id() == received[0]["runId"]
    assert [step["output"] for step in received] == ["a ***"]


@pytest.mark.parametrize("ask", [lambda client: client.guard_halt("run"), lambda client: client.get_prompt("greeting")])
def test_an_answer_that_keeps_dripping_is_given_up_on(monkeypatch, ask):
    monkeypatch.setattr(uncoil, "HALT_CHECK_TIMEOUT_SECONDS", 0.3)
    monkeypatch.setattr(uncoil, "PROMPT_TIMEOUT_SECONDS", 0.3)
    listener = socket.create_server(("127.0.0.1", 0))

    def drip():
        connection, _ = listener.accept()
        with connection:
            for byte in b"HTTP/1.1 200 OK\r\nX-Slow: " + b"1" * 40:
                connection.sendall(bytes([byte]))
                time.sleep(0.05)

    threading.Thread(target=drip, daemon=True).start()
    client = UncoilClient(api_key=KEY, host=f"http://127.0.0.1:{listener.getsockname()[1]}")
    started = time.monotonic()
    with listener, pytest.raises(TimeoutError):
        ask(client)
    assert time.monotonic() - started < 1.5


def test_an_error_raised_by_a_signal_handler_leaves_no_lock_held(ingest_server):
    host, received, rejected, _ = ingest_server
    script = f"""
import sys, threading, uncoil
client = uncoil.UncoilClient(api_key={KEY!r}, host={host!r})
with uncoil.span("first", client=client): pass
assert client.flush(5)

def interrupt(frame, event, arg):
    # What a handler that raises does at the worst moment: a plain lock is taken and nothing protects it yet.
    if event == "return" and frame.f_code is threading.Condition.__enter__.__code__ and type(frame.f_locals["self"]._lock) is type(threading.Lock()):
        sys.setprofile(None)
        raise TimeoutError

sys.setprofile(interrupt)
try:
    with uncoil.span("second", client=client): pass
except TimeoutError:
    pass
finally:
    sys.setprofile(None)
with uncoil.span("third", client=client): pass
assert client.flush(3)
"""
    subprocess.run([sys.executable, "-c", script], check=True, timeout=10)
    assert [step["toolName"] for step in received][-1] == "third"


@pytest.mark.skipif(not hasattr(signal, "SIGALRM"), reason="needs signals")
def test_a_signal_handler_can_record_and_flush_while_a_step_is_being_queued(ingest_server):
    host, received, rejected, _ = ingest_server
    script = f"""
import signal, threading, uncoil
client = uncoil.UncoilClient(api_key={KEY!r}, host={host!r})

class Interrupts(threading.Thread):  # looked at while the lock around the senders is held
    def is_alive(self):
        signal.raise_signal(signal.SIGALRM)
        return False

def handler(number, frame):
    with uncoil.span("in the handler", client=client): pass
    client.flush(0.2)

signal.signal(signal.SIGALRM, handler)
client._senders = {{Interrupts()}}
with uncoil.span("step", client=client): pass
client._senders = {{sender for sender in client._senders if type(sender) is threading.Thread}}
assert client.flush(5)
"""
    subprocess.run([sys.executable, "-c", script], check=True, timeout=15)
    assert sorted(step["toolName"] for step in received) == ["in the handler", "step"]


@pytest.fixture
def answering():
    """A local address that gives each request the next of a list of answers, and the last one from then on."""
    servers = []

    def start(*answers):
        seen = []

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args): pass

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                status, headers, text = answers[min(len(seen), len(answers) - 1)]
                seen.append((status, body["spanId"]))
                self.send_response(status)
                for name, value in headers.items(): self.send_header(name, value)
                self.end_headers()
                try:
                    for piece in text: self.wfile.write(piece)
                except OSError: pass

            do_GET = do_POST

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        servers.append(server)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        return f"http://127.0.0.1:{server.server_port}", seen

    yield start
    for server in servers:
        server.shutdown()
        server.server_close()


TAKEN = (200, {"Content-Type": "application/json", "Content-Length": "2"}, [b"{}"])


def test_a_404_page_of_a_proxy_is_tried_again_and_stays_on_disk(answering, tmp_path, monkeypatch):
    monkeypatch.setattr(UncoilClient, "FIRST_OUTAGE_PAUSE_SECONDS", 0.05)
    page = (404, {"Content-Type": "text/html", "Content-Length": "13", "Retry-After": "0"}, [b"<h1>none</h1>"])
    host, seen = answering(page, page, page, TAKEN)
    errors = []
    client = UncoilClient(api_key=KEY, host=host, on_error=errors.append, spool=str(tmp_path))
    client.ingest(spanType="tool", runId="r", spanId="kept", input="x", output="y", latencyMs=1)
    assert client.flush(20)
    assert seen[-1] == (200, "kept") and [e.code for e in errors] == ["network"]
    assert "404 page that is not from Uncoil" in str(errors[0]) and "host setting" in errors[0].hint


def test_steps_are_kept_when_uncoil_says_wait_zero_seconds(answering):
    busy = (429, {"Content-Type": "application/json", "Content-Length": "2", "Retry-After": "0"}, [b"{}"])
    host, seen = answering(busy, busy, TAKEN)
    client = UncoilClient(api_key=KEY, host=host, on_error=lambda error: None, spool=False)
    started = time.monotonic()
    client.ingest(spanType="tool", runId="r", spanId="kept", input="x", output="y", latencyMs=1)
    assert client.flush(20) and [status for status, _ in seen] == [429, 429, 200]
    assert time.monotonic() - started > 1.9


def test_an_answer_that_never_ends_is_read_up_to_a_limit(answering):
    def endless():
        while True: yield b" " * 65_536
    host, seen = answering((400, {"Content-Type": "application/json"}, endless()))
    errors = []
    client = UncoilClient(api_key=KEY, host=host, on_error=errors.append, spool=False)
    client.ingest(spanType="tool", runId="r", input="x", output="y", latencyMs=1)
    assert client.flush(5) and [e.code for e in errors] == ["rejected"]


def test_a_proxy_setting_that_cannot_be_used_does_not_end_the_app(monkeypatch, capsys):
    for name in ("http_proxy", "HTTP_PROXY"): monkeypatch.setenv(name, "nonsense://user:hunter22@127.0.0.1:1")
    client = UncoilClient(api_key=KEY, host="http://127.0.0.1:9")

    @uncoil.trace_agent(client=client)
    def agent(): return "done"

    assert agent() == "done" and client.flush(1)
    warnings = capsys.readouterr().err
    assert warnings.count("Uncoil Warning") == 1 and "proxy settings" in warnings and "hunter22" not in warnings


@pytest.mark.parametrize("options", [{"api_key": KEY, "enabled": False}, {"api_key": ""}])
def test_a_client_that_sends_nothing_opens_no_http_client(monkeypatch, options):
    monkeypatch.delenv("UNCOIL_API_KEY", raising=False)
    monkeypatch.setattr(httpx, "Client", lambda **kw: pytest.fail("opened a client"))
    client = UncoilClient(**options)
    assert client.get_prompt("greeting", fallback={"template": "Hi"}) == {"template": "Hi"}


def test_a_step_keeps_its_length_when_the_machine_sets_its_clock_back(ingest_server, monkeypatch):
    host, received, *_ = ingest_server
    client = UncoilClient(api_key=KEY, host=host, spool=False)
    clock, real = {"shift": 0.0}, time.time
    monkeypatch.setattr(time, "time", lambda: real() + clock["shift"])
    with uncoil.span("step", client=client, guard=uncoil.SpendGuard(uncoil.GuardPolicy(max_duration_ms=60_000))):
        clock["shift"] = 3_600.0
        time.sleep(0.02)
        with uncoil.span("inner", client=client): clock["shift"] = -3_600.0
    assert client.flush(5)
    assert all(0 <= step["latencyMs"] < 5_000 for step in received) and received[-1]["latencyMs"] >= 20
