import os
import threading
import collections.abc
import asyncio
import json
import pytest
import uncoil
from uncoil import UncoilClient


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
    step = only_step(client)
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
