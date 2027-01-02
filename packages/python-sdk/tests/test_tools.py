import asyncio
import json

import pytest
from test_steps import Recorder
from uncoil import trace_tools


def tool_spans(recorder):
    return [s for s in recorder.sent if s.get("spanType") == "tool_call"]


def test_returns_same_keys_and_result():
    recorder = Recorder()
    tools = trace_tools({"add": lambda a, b: a + b, "neg": lambda x: -x}, client=recorder)
    assert set(tools) == {"add", "neg"}
    assert tools["add"](2, 3) == 5
    assert tools["neg"](4) == -4


def test_non_callable_values_pass_through():
    recorder = Recorder()
    tools = trace_tools({"version": "1.0", "run": lambda: 1}, client=recorder)
    assert tools["version"] == "1.0"
    assert tools["run"]() == 1


def test_records_tool_span_with_name_and_output():
    recorder = Recorder()
    tools = trace_tools({"echo": lambda text: text.upper()}, client=recorder)
    tools["echo"]("hi")
    spans = tool_spans(recorder)
    assert len(spans) == 1
    assert spans[0]["toolName"] == "echo"
    assert spans[0]["output"] == "HI"
    assert spans[0]["input"] == "hi"
    assert spans[0]["latencyMs"] >= 0


def test_multiple_args_and_kwargs_are_recorded_together():
    recorder = Recorder()
    tools = trace_tools({"join": lambda a, b, sep="-": f"{a}{sep}{b}"}, client=recorder)
    assert tools["join"]("x", "y", sep="+") == "x+y"
    recorded = tool_spans(recorder)[0]["input"]
    assert json.loads(recorded) == {"args": ["x", "y"], "kwargs": {"sep": "+"}}


def test_exception_is_recorded_and_reraised():
    recorder = Recorder()

    def boom(value):
        raise ValueError("bad " + value)

    tools = trace_tools({"boom": boom}, client=recorder)
    with pytest.raises(ValueError, match="bad x"):
        tools["boom"]("x")
    span = tool_spans(recorder)[0]
    assert span["errorType"] == "ValueError"
    assert span["errorMessage"] == "bad x"


def test_telemetry_failure_does_not_change_tool_behavior():
    class Broken(Recorder):
        def _send_span(self, span):
            raise RuntimeError("ingest down")

    tools = trace_tools({"inc": lambda n: n + 1}, client=Broken())
    assert tools["inc"](1) == 2


def test_wrapper_preserves_function_metadata():
    def documented(x):
        """Does a thing."""
        return x

    wrapped = trace_tools({"documented": documented}, client=Recorder())["documented"]
    assert wrapped.__name__ == "documented"
    assert wrapped.__doc__ == "Does a thing."


def test_async_tool_is_awaited_and_recorded():
    recorder = Recorder()

    async def fetch(url):
        return "body:" + url

    tools = trace_tools({"fetch": fetch}, client=recorder)
    assert asyncio.run(tools["fetch"]("u")) == "body:u"
    span = tool_spans(recorder)[0]
    assert span["toolName"] == "fetch" and span["output"] == "body:u"


def test_async_tool_exception_is_recorded_and_reraised():
    recorder = Recorder()

    async def fail():
        raise KeyError("missing")

    tools = trace_tools({"fail": fail}, client=recorder)
    with pytest.raises(KeyError):
        asyncio.run(tools["fail"]())
    assert tool_spans(recorder)[0]["errorType"] == "KeyError"


def test_callable_object_with_async_call_is_awaited_before_recording():
    recorder = Recorder()

    class Fetcher:
        async def __call__(self, url):
            await asyncio.sleep(0)
            return "body:" + url

    tools = trace_tools({"fetch": Fetcher()}, client=recorder)
    assert asyncio.run(tools["fetch"]("u")) == "body:u"
    span = tool_spans(recorder)[0]
    assert span["output"] == "body:u"


def test_callable_object_with_async_call_records_its_failure():
    recorder = Recorder()

    class Failing:
        async def __call__(self):
            raise KeyError("missing")

    tools = trace_tools({"fail": Failing()}, client=recorder)
    with pytest.raises(KeyError):
        asyncio.run(tools["fail"]())
    assert tool_spans(recorder)[0]["errorType"] == "KeyError"


def test_error_message_has_secrets_redacted():
    recorder = Recorder()

    def call_api(token):
        raise RuntimeError("401 for Authorization: Bearer abcdefghijklmnop1234567890")

    tools = trace_tools({"call_api": call_api}, client=recorder)
    with pytest.raises(RuntimeError):
        tools["call_api"]("t")
    message = tool_spans(recorder)[0]["errorMessage"]
    assert "abcdefghijklmnop1234567890" not in message


@pytest.mark.asyncio
async def test_async_tool_cut_off_by_a_timeout_is_recorded_as_an_error():
    recorder = Recorder()

    async def slow(seconds):
        await asyncio.sleep(seconds)

    tools = trace_tools({"slow": slow}, client=recorder)
    with pytest.raises(asyncio.TimeoutError):
        await asyncio.wait_for(tools["slow"](5), timeout=0.01)
    spans = tool_spans(recorder)
    assert len(spans) == 1
    assert spans[0]["toolName"] == "slow"
    assert spans[0]["errorType"] == "CancelledError"


def test_mcp_error_result_is_recorded_as_failed_and_returned_unchanged():
    recorder = Recorder()
    result = {"isError": True, "content": [{"type": "text", "text": "rate limited"}]}

    class Result:
        isError = True
        content = [type("Part", (), {"text": "object failure"})()]

    async def search():
        return result

    tools = trace_tools(
        {"search": search, "obj": lambda: Result(), "ok": lambda: {"isError": False, "content": []}},
        client=recorder,
    )
    assert asyncio.run(tools["search"]()) is result
    tools["obj"]()
    tools["ok"]()
    spans = tool_spans(recorder)
    assert spans[0]["errorType"] == "Exception" and spans[0]["errorMessage"] == "rate limited"
    assert spans[1]["errorMessage"] == "object failure"
    assert "errorType" not in spans[2]


def test_exception_without_a_message_is_recorded_by_its_name():
    recorder = Recorder()

    def slow(): raise TimeoutError()

    with pytest.raises(TimeoutError):
        trace_tools({"slow": slow}, client=recorder)["slow"]()
    assert tool_spans(recorder)[0]["errorMessage"] == "TimeoutError"


def test_a_tool_step_is_dated_from_when_the_tool_started(monkeypatch):
    import time
    from datetime import datetime
    recorder = Recorder()
    monkeypatch.setattr(time, "time", iter([1000.0, 1002.0]).__next__)
    trace_tools({"slow": lambda: 1}, client=recorder)["slow"]()
    step = tool_spans(recorder)[0]
    assert datetime.fromisoformat(step["createdAt"]).timestamp() == 1000.0 and step["latencyMs"] == 2000
