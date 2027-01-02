import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import collections.abc
import asyncio
import json
import pytest
import uncoil
from uncoil import UncoilClient


@pytest.fixture(autouse=True)
def all_text(monkeypatch):
    """These tests look at text that is only sent with this setting on. test_all_text.py covers the default."""
    monkeypatch.setenv("UNCOIL_CAPTURE_ALL_TEXT", "true")


class Recorder(UncoilClient):
    def __init__(self):
        super().__init__(api_key="uncoil_sk_live_eu_test")
        self.sent = []

    def _send_span(self, span):
        self.sent.append(span)


@pytest.fixture
def client():
    return Recorder()


def only_step(client):
    assert len(client.sent) == 1
    return client.sent[0]


def test_positional_call_records_a_list_of_arguments(client):
    @uncoil.observe(type="tool", client=client)
    def add(a, b):
        return a + b

    assert add(2, 3) == 5
    step = client.sent[0]
    assert step["toolName"] == "add" and step["spanType"] == "tool"
    assert json.loads(step["input"]) == [2, 3]
    assert json.loads(step["output"]) == 5


def test_keyword_call_records_args_and_kwargs(client):
    @uncoil.observe(client=client)
    def search(query, limit=10):
        return [query] * limit

    search("docs", limit=2)
    assert json.loads(only_step(client)["input"]) == {"args": ["docs"], "kwargs": {"limit": 2}}


def test_capture_input_off_records_no_input(client):
    @uncoil.observe(capture_input=False, client=client)
    def echo(value):
        return value

    assert echo("private") == "private"
    step = only_step(client)
    assert step["input"] == ""
    assert step["output"] == "private"


def test_capture_output_off_records_no_output(client):
    @uncoil.observe(capture_output=False, client=client)
    def echo(value):
        return value

    assert echo("private") == "private"
    step = only_step(client)
    assert step["input"] == '["private"]'
    assert step["output"] == ""


def test_async_functions_are_recorded_like_sync_ones(client):
    @uncoil.observe(name="lookup", client=client)
    def lookup_sync(key, fresh=False):
        return {"key": key}

    @uncoil.observe(name="lookup", client=client)
    async def lookup_async(key, fresh=False):
        return {"key": key}

    lookup_sync("a", fresh=True)
    assert asyncio.run(lookup_async("a", fresh=True)) == {"key": "a"}
    sync_step, async_step = client.sent
    for field in ("toolName", "spanType", "input", "output"):
        assert async_step[field] == sync_step[field]
    assert json.loads(async_step["input"]) == {"args": ["a"], "kwargs": {"fresh": True}}


def test_generator_steps_stay_open_while_iterating(client):
    @uncoil.observe(name="stream", client=client)
    def stream(n):
        for i in range(n):
            with uncoil.span("chunk", client=client):
                yield i

    assert list(stream(2)) == [0, 1]
    outer = client.sent[-1]
    assert outer["toolName"] == "stream"
    assert json.loads(outer["output"]) == [0, 1]
    chunks = [s for s in client.sent if s["toolName"] == "chunk"]
    assert len(chunks) == 2
    assert {c["parentSpanId"] for c in chunks} == {outer["spanId"]}


def test_async_generator_errors_are_recorded_and_raised(client):
    @uncoil.observe(name="astream", client=client)
    async def astream():
        yield 1
        raise RuntimeError("boom")

    async def consume():
        return [item async for item in astream()]

    with pytest.raises(RuntimeError, match="boom"):
        asyncio.run(consume())
    step = only_step(client)
    assert step["toolName"] == "astream" and step["errorType"] == "RuntimeError"


@pytest.mark.skipif(not hasattr(os, "fork"), reason="needs fork")
def test_forked_child_does_not_resend_or_wait_on_the_parents_queued_spans():
    gate = threading.Event()

    class Blocking(UncoilClient):
        def _post_span(self, span):
            gate.wait(5)

    blocking = Blocking(api_key="uncoil_sk_live_eu_test")
    for _ in range(3):
        blocking._send_span({"spanId": "s"})
    read_end, write_end = os.pipe()
    pid = os.fork()
    if pid == 0:
        try:
            os.write(write_end, f"{blocking._queue.qsize()} {blocking.flush(0.2)}".encode())
        finally:
            os._exit(0)
    os.waitpid(pid, 0)
    gate.set()
    os.close(write_end)
    queued, flushed = os.read(read_end, 100).decode().split()
    os.close(read_end)
    assert (queued, flushed) == ("0", "True")


@pytest.mark.skipif(not hasattr(os, "fork") or not uncoil._HAS_HTTPX, reason="needs fork and httpx")
def test_forked_children_do_not_share_the_parents_connection():
    # On a shared connection, one child can read the cost answer meant for another run.
    seen = []

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"  # keeps the connection open between requests

        def do_POST(self):
            run_id = json.loads(self.rfile.read(int(self.headers["Content-Length"])))["runId"]
            seen.append((run_id, self.client_address))
            answer = json.dumps({"allowed": True, "reason": run_id}).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(answer)))
            self.end_headers()
            self.wfile.write(answer)

        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        client = UncoilClient(api_key="uncoil_sk_live_eu_test", host=f"http://127.0.0.1:{server.server_port}", spool=False)
        for _ in range(2):
            assert client._check_caps({}, "parent", None)["reason"] == "parent"
        children = []
        for index in range(4):
            pid = os.fork()
            if pid == 0:
                try:
                    os._exit(0 if client._check_caps({}, f"child-{index}", None)["reason"] == f"child-{index}" else 1)
                finally:
                    os._exit(2)
            children.append(pid)
        assert [os.waitpid(pid, 0)[1] for pid in children] == [0, 0, 0, 0]
        assert client._check_caps({}, "parent", None)["reason"] == "parent"
    finally:
        server.shutdown()
        server.server_close()
    assert len({address for run_id, address in seen if run_id == "parent"}) == 1  # the parent keeps its connection
    assert len({address for _, address in seen}) == 5


def test_methods_do_not_record_self_or_cls_as_input(client):
    class Tools:
        @uncoil.observe(client=client)
        def search(self, query):
            return query

        @classmethod
        @uncoil.observe(client=client)
        def lookup(cls, key):
            return key

        @staticmethod
        @uncoil.observe(client=client)
        def plain(value):
            return value

    Tools().search("a")
    Tools.lookup("b")
    Tools.plain("c")
    assert [json.loads(step["input"]) for step in client.sent] == [["a"], ["b"], ["c"]]


@pytest.mark.parametrize("factory", [uncoil.observe, uncoil.trace_agent])
def test_decorator_factories_keep_the_decorated_signature_for_type_checkers(factory):
    """A decorator typed Callable[[F], F] lets mypy keep the arguments and result of the wrapped function."""
    import typing

    returned = typing.get_type_hints(factory)["return"]
    assert typing.get_origin(returned) is collections.abc.Callable
    (params, result) = typing.get_args(returned)
    assert len(params) == 1 and isinstance(params[0], typing.TypeVar)
    assert result is params[0]


class _InstantHttp:
    def __init__(self):
        self.posted = 0

    def post(self, *args, **kwargs):
        self.posted += 1
        return type("Response", (), {"status_code": 200, "headers": {}})()


class _DeadHttp:
    """A transport that hangs until the test releases it."""

    def __init__(self):
        self.release = threading.Event()

    def post(self, *args, **kwargs):
        self.release.wait(30)
        raise ConnectionError("dead network")


def _time_calls(fn, count):
    import time
    start = time.perf_counter()
    for i in range(count):
        fn(i)
    return (time.perf_counter() - start) * 1000


def test_overhead_per_span_stays_under_budget():
    spans, budget_ms = 10_000, 0.5
    client = UncoilClient(api_key="uncoil_sk_live_xxxxxxxxxxxx")
    client._http = _InstantHttp()

    def work(n):
        return n + 1

    wrapped = uncoil.observe(client=client)(work)
    _time_calls(wrapped, 500)  # warm up
    client.flush(timeout=30)
    bare = _time_calls(work, spans)
    with_spans = _time_calls(wrapped, spans)
    added = (with_spans - bare) / spans
    print(f"python overhead: {added:.4f} ms/span over {spans} spans (budget {budget_ms})")
    assert added < budget_ms
    assert client.flush(timeout=60)
    # The bounded queue may drop spans when the sender falls behind, so only require that sending works.
    assert client._http.posted > 0


def test_dead_network_never_blocks_the_caller():
    client = UncoilClient(api_key="uncoil_sk_live_xxxxxxxxxxxx")
    dead = client._http = _DeadHttp()
    client._report = lambda error: None
    wrapped = uncoil.observe(client=client)(lambda n: n * 2)
    try:
        per_span = _time_calls(wrapped, 2_000) / 2_000
        print(f"python dead-network: {per_span:.4f} ms/span")
        assert wrapped(21) == 42
        assert per_span < 2.5
    finally:
        # Free the sender and drop the queued spans so later tests that flush are not held up.
        dead.release.set()
        while not client._queue.empty():
            try:
                client._queue.get_nowait()
                client._span_done()
            except Exception:
                break
        client.flush(timeout=5)


def test_trace_agent_records_the_call_arguments_as_the_root_input(client):
    @uncoil.trace_agent(client=client, name="support")
    def support(question, tier="free"):
        return "30 days"

    @uncoil.trace_agent(client=client, name="support-async")
    async def support_async(question):
        return "30 days"

    @uncoil.trace_agent(client=client, name="support-stream")
    async def support_stream(question):
        yield "30 days"

    async def drain():
        return [item async for item in support_stream("How long?")]

    support("How many days?", tier="pro")
    asyncio.run(support_async("How long?"))
    asyncio.run(drain())
    roots = {step["toolName"]: json.loads(step["input"]) for step in client.sent}
    assert roots["support"] == {"args": ["How many days?"], "kwargs": {"tier": "pro"}}
    assert roots["support-async"] == ["How long?"]
    assert roots["support-stream"] == ["How long?"]


def test_coroutine_functions_are_found_without_the_function_python_will_remove(monkeypatch):
    monkeypatch.delattr(asyncio, "iscoroutinefunction")
    seen = Recorder()

    @uncoil.observe(client=seen)
    async def lookup(): return 1

    assert asyncio.run(lookup()) == 1
