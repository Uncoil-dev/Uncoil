"""Agents and steps written as generators: one run per stream, and the caller sees exactly what the plain function gives."""
import asyncio
import contextvars
import gc
import inspect
import json
import threading
import time
import types

import django.conf
import flask
import pytest
from django.http import FileResponse, StreamingHttpResponse
from starlette.responses import JSONResponse, StreamingResponse
from werkzeug.test import create_environ

import uncoil
from uncoil import GuardPolicy, GuardStopError, UncoilClient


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


def one_run(client, *steps):
    """Check that everything sent is one run with these steps under one root, sent last, and return the root."""
    root = client.sent[-1]
    assert [s["toolName"] for s in client.sent] == [*steps, root["toolName"]]
    assert root["spanType"] in ("run_end", "error") and not root.get("parentSpanId")
    assert {s["runId"] for s in client.sent} == {root["runId"]}
    assert all(s["parentSpanId"] == root["spanId"] for s in client.sent[:-1])
    return root


def nothing_left_open():
    assert uncoil.current_run_id() == "unknown" and uncoil.current_span_id() is None and uncoil.current_guard() is None


def agent_for(client, kind, body=None, **options):
    """The same agent as a normal or an async generator, with a function that turns either into a plain iterator."""
    def steps():
        with uncoil.span("model", type="llm"):
            pass
        yield "a"
        with uncoil.span("search", type="tool"):
            pass
        yield "b"
    body = body or steps
    if kind == "sync":
        @uncoil.trace_agent(client=client, **options)
        def agent():
            yield from body()
        return agent

    @uncoil.trace_agent(client=client, **options)
    async def agent():
        for item in body():
            await asyncio.sleep(0)
            yield item
    return agent


def take(stream, count=None):
    """Read `count` items (or all) and close the stream."""
    if inspect.isgenerator(stream):
        items = []
        for item in stream:
            items.append(item)
            if len(items) == count: break
        stream.close()
        return items

    async def read():
        items = []
        async for item in stream:
            items.append(item)
            if len(items) == count: break
        await stream.aclose()
        nothing_left_open()
        return items
    return asyncio.run(read())


both = pytest.mark.parametrize("kind", ["sync", "async"])


@both
def test_a_finished_stream_is_one_run(client, kind):
    agent = agent_for(client, kind)
    assert take(agent()) == ["a", "b"]
    root = one_run(client, "model", "search")
    assert root["spanType"] == "run_end" and json.loads(root["output"]) == ["a", "b"]
    nothing_left_open()


@both
def test_a_stream_stopped_early_ends_as_a_finished_run_with_what_it_sent(client, kind):
    assert take(agent_for(client, kind)(), 1) == ["a"]
    root = one_run(client, "model")
    assert root["spanType"] == "run_end" and json.loads(root["output"]) == ["a"] and root["metadata"]["cancelled"] is True
    nothing_left_open()


@both
def test_a_tool_that_breaks_halfway_fails_the_run_it_belongs_to(client, kind):
    boom = ValueError("search is down")

    def body():
        yield "a"
        with uncoil.span("search", type="tool"):
            raise boom

    with pytest.raises(ValueError) as caught:
        take(agent_for(client, kind, body)())
    assert caught.value is boom and boom.__context__ is None
    root = one_run(client, "search")
    assert root["spanType"] == "error" and root["errorMessage"] == "search is down"
    nothing_left_open()


def test_a_dropped_stream_ends_its_run(client):
    stream = agent_for(client, "sync")()
    next(stream)
    del stream
    gc.collect()
    assert one_run(client, "model")["spanType"] == "run_end"


@pytest.mark.parametrize("cleanup", [False, True])
def test_a_dropped_async_stream_ends_its_run(client, cleanup):
    closed = []
    problems = []

    @uncoil.trace_agent(client=client)
    async def agent():
        try:
            yield "a"
            yield "b"
        finally:
            if cleanup: await asyncio.sleep(0)
            closed.append(True)

    async def main(keep):
        asyncio.get_running_loop().set_exception_handler(lambda _, context: problems.append(context))
        stream = agent()
        async for _ in stream:
            break
        if keep: held.append(stream)
        del stream
        if not keep: await asyncio.sleep(0.01)

    # Dropped while the loop runs, and still open when the loop shuts down.
    for keep in (False, True):
        held = []
        asyncio.run(main(keep))
    assert closed == [True, True] and problems == []
    assert [s["spanType"] for s in client.sent] == ["run_end", "run_end"]


@both
def test_a_stream_that_is_never_read_records_nothing(client, kind):
    stream = agent_for(client, kind)()
    if kind == "sync":
        stream.close()
    else:
        asyncio.run(stream.aclose())
    assert client.sent == []


def test_two_streams_read_in_turns_stay_apart(client):
    @uncoil.trace_agent(client=client)
    def agent(name):
        for i in range(3):
            with uncoil.span(f"{name}{i}"):
                yield f"{name}{i}"

    assert [pair for pair in zip(agent("x"), agent("y"))] == [("x0", "y0"), ("x1", "y1"), ("x2", "y2")]
    runs = {}
    for s in client.sent: runs.setdefault(s["runId"], []).append(s["toolName"])
    assert sorted(runs.values()) == [["x0", "x1", "x2", "agent"], ["y0", "y1", "y2", "agent"]]
    nothing_left_open()


def test_two_async_streams_read_in_turns_by_one_task_stay_apart(client):
    @uncoil.trace_agent(client=client)
    async def agent(name):
        for i in range(2):
            with uncoil.span(f"{name}{i}"):
                await asyncio.sleep(0)
                yield i

    async def main():
        x, y = agent("x"), agent("y")
        for _ in range(2):
            await x.__anext__()
            await y.__anext__()
        for stream in (x, y):
            with pytest.raises(StopAsyncIteration):
                await stream.__anext__()

    asyncio.run(main())
    runs = {}
    for s in client.sent: runs.setdefault(s["runId"], []).append(s["toolName"])
    assert sorted(runs.values()) == [["x0", "x1", "agent"], ["y0", "y1", "agent"]]


def test_what_the_caller_does_between_items_is_not_part_of_the_run(client):
    stream = agent_for(client, "sync")()
    next(stream)
    nothing_left_open()
    with uncoil.span("caller", client=client):
        pass
    list(stream)
    root = client.sent[-1]
    caller = next(s for s in client.sent if s["toolName"] == "caller")
    assert caller["runId"] != root["runId"]


def test_a_stream_read_from_a_new_thread_context_each_time_is_one_run(client):
    # Web servers read a normal generator this way: every item in a worker thread with its own copy of the context.
    @uncoil.trace_agent(client=client, session_id="s1")
    def agent():
        with uncoil.span("model", type="llm"):
            yield "a"
            yield "b"
        with uncoil.span("search", type="tool"):
            yield "c"

    stream, got = agent(), []

    def read():
        try:
            got.append(next(stream))
        except BaseException as error:
            got.append(type(error))

    for _ in range(4):
        context = contextvars.copy_context()
        thread = threading.Thread(target=context.run, args=(read,))
        thread.start()
        thread.join()
    assert got == ["a", "b", "c", StopIteration]
    one_run(client, "model", "search")
    assert {s["sessionId"] for s in client.sent} == {"s1"}


def test_a_streaming_step_survives_a_new_context_each_time(client):
    @uncoil.observe(client=client, type="tool")
    def tool():
        yield 1
        yield 2

    stream = tool()
    assert [contextvars.copy_context().run(next, stream, None) for _ in range(3)] == [1, 2, None]
    assert client.sent[0]["spanType"] == "tool" and json.loads(client.sent[0]["output"]) == [1, 2]


def test_steps_between_the_items_of_a_streaming_tool_belong_to_the_agent(client):
    @uncoil.observe(type="tool")
    def tool():
        yield 1

    @uncoil.trace_agent(client=client)
    def agent():
        for item in tool():
            with uncoil.span("model", type="llm"):
                yield item

    assert list(agent()) == [1]
    one_run(client, "model", "tool")


def test_send_throw_and_the_return_value_reach_the_agent(client):
    def plain():
        got = yield "start"
        try:
            yield got
        except KeyError as error:
            yield f"caught {error}"
        return "result"

    def drive(stream):
        seen = [next(stream), stream.send("hi"), stream.throw(KeyError("k"))]
        with pytest.raises(StopIteration) as end:
            next(stream)
        return seen + [end.value.value]

    traced = uncoil.trace_agent(client=client)(plain)
    assert inspect.isgeneratorfunction(traced)
    assert drive(traced()) == drive(plain()) == ["start", "hi", "caught 'k'", "result"]
    one_run(client)


def test_asend_and_athrow_reach_the_agent(client):
    @uncoil.trace_agent(client=client)
    async def agent():
        got = yield "start"
        try:
            yield got
        except KeyError as error:
            yield f"caught {error}"

    async def main():
        stream = agent()
        return [await stream.__anext__(), await stream.asend("hi"), await stream.athrow(KeyError("k"))] + [i async for i in stream]

    assert inspect.isasyncgenfunction(agent)
    assert asyncio.run(main()) == ["start", "hi", "caught 'k'"]
    one_run(client)


def test_the_agents_own_context_variables_behave_as_without_tracing(client):
    user = contextvars.ContextVar("user", default="nobody")

    def plain():
        yield user.get()
        yield user.get()
        user.set("set by agent")
        yield user.get()

    def drive(function):
        stream = function()
        seen = [next(stream)]
        user.set("kim")
        return seen + [next(stream), next(stream), user.get()]

    traced = uncoil.trace_agent(client=client)(plain)
    assert contextvars.copy_context().run(drive, traced) == contextvars.copy_context().run(drive, plain)


def test_items_are_passed_on_as_they_come_and_the_run_lasts_as_long_as_the_stream(client):
    @uncoil.trace_agent(client=client)
    def agent():
        for i in range(3):
            time.sleep(0.03)
            yield i

    started = time.monotonic()
    stream = agent()
    next(stream)
    assert time.monotonic() - started < 0.08
    list(stream)
    assert client.sent[-1]["latencyMs"] >= 85


@both
def test_the_step_limit_and_the_guard_cover_the_whole_stream(client, kind):
    def body():
        for i in range(5):
            with uncoil.span(f"step{i}"):
                pass
            yield i

    with pytest.raises(uncoil.StepLimitError):
        take(agent_for(client, kind, body, max_steps=2)())
    with pytest.raises(GuardStopError):
        take(agent_for(client, kind, body, guard=GuardPolicy(max_steps=2, loop=False))())
    roots = [s for s in client.sent if s["toolName"] == "agent"]
    assert [r["errorType"] for r in roots] == ["StepLimitError", "GuardStopError"]
    nothing_left_open()


def test_last_run_id_is_the_streams_run_after_an_agent_inside_it(client):
    @uncoil.trace_agent(client=client)
    def helper():
        return 1

    @uncoil.trace_agent(client=client)
    def agent():
        helper()
        yield 1

    list(agent())
    assert uncoil.last_run_id() == client.sent[-1]["runId"]


def test_a_reader_that_leaves_while_the_agent_is_waiting_does_not_fail_the_run(client):
    # A web server cancels the task when the browser goes away.
    seen = []

    @uncoil.trace_agent(client=client)
    async def agent():
        yield "a"
        try:
            await asyncio.sleep(10)
        except asyncio.CancelledError:
            seen.append("cancelled")
            raise

    async def read():
        async for _ in agent():
            pass

    async def main():
        task = asyncio.ensure_future(read())
        await asyncio.sleep(0.01)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

    asyncio.run(main())
    root = one_run(client)
    assert seen == ["cancelled"] and root["spanType"] == "run_end" and root["metadata"]["cancelled"] is True


def test_the_wait_before_an_abandoned_stream_is_closed_is_not_part_of_the_run(client):
    @uncoil.trace_agent(client=client)
    def agent():
        with uncoil.span("model", type="llm"):
            try:
                yield "a"
            finally:
                with uncoil.span("cleanup"):
                    time.sleep(0.02)

    stream = agent()
    next(stream)
    time.sleep(0.2)
    stream.close()
    took = {s["toolName"]: s["latencyMs"] for s in client.sent}
    assert all(20 <= took[name] < 120 for name in ("cleanup", "model", "agent"))


# Agents that return a stream made elsewhere: a generator, or a FastAPI (Starlette) response.

def returning_agent(client, kind, make, **options):
    """An agent without a `yield` of its own, async or not, that runs one step and returns what `make` gives."""
    if kind == "sync":
        @uncoil.trace_agent(client=client, **options)
        def agent():
            with uncoil.span("plan"):
                pass
            return make()
        return agent

    @uncoil.trace_agent(client=client, **options)
    async def agent():
        with uncoil.span("plan"):
            pass
        return make()
    return lambda: asyncio.run(agent())


def chunks(fail=False, closed=None):
    try:
        yield "a"
        with uncoil.span("search", type="tool"):
            if fail: raise ValueError("search is down")
        yield "b"
    finally:
        if closed is not None: closed.append(True)


async def async_chunks(fail=False, closed=None):
    try:
        yield "a"
        await asyncio.sleep(0)
        with uncoil.span("search", type="tool"):
            if fail: raise ValueError("search is down")
        yield "b"
    finally:
        if closed is not None: closed.append(True)


made = pytest.mark.parametrize("make", [chunks, async_chunks])


@both
@made
def test_an_agent_that_returns_a_generator_is_one_run_until_it_is_read(client, kind, make):
    stream = returning_agent(client, kind, make, session_id="s1")()
    assert (inspect.isgenerator if make is chunks else inspect.isasyncgen)(stream)
    assert [s["toolName"] for s in client.sent] == ["plan"]
    nothing_left_open()
    assert take(stream) == ["a", "b"]
    root = one_run(client, "plan", "search")
    assert root["spanType"] == "run_end" and json.loads(root["output"]) == ["a", "b"]
    assert {s["sessionId"] for s in client.sent} == {"s1"}
    if kind == "sync": assert uncoil.last_run_id() == root["runId"]
    nothing_left_open()


@made
def test_a_returned_generator_that_breaks_or_is_left_early(client, make):
    with pytest.raises(ValueError, match="search is down"):
        take(returning_agent(client, "sync", lambda: make(fail=True))())
    root = one_run(client, "plan", "search")
    assert root["spanType"] == "error" and root["errorMessage"] == "search is down"

    client.sent.clear()
    closed = []
    assert take(returning_agent(client, "sync", lambda: make(closed=closed))(), 1) == ["a"]
    root = one_run(client, "plan")
    assert root["spanType"] == "run_end" and root["metadata"]["cancelled"] is True and closed == [True]


@made
def test_a_returned_generator_that_nobody_reads_ends_its_run(client, make):
    stream = returning_agent(client, "sync", make)()
    del stream
    gc.collect()
    root = one_run(client, "plan")
    assert root["spanType"] == "run_end" and root["metadata"]["cancelled"] is True
    nothing_left_open()


def test_two_returned_generators_read_in_turns_stay_apart(client):
    def steps(name):
        for i in range(2):
            with uncoil.span(f"{name}{i}"):
                yield i

    @uncoil.trace_agent(client=client)
    def agent(name):
        return steps(name)

    assert list(zip(agent("x"), agent("y"))) == [(0, 0), (1, 1)]
    runs = {}
    for s in client.sent: runs.setdefault(s["runId"], []).append(s["toolName"])
    assert sorted(runs.values()) == [["x0", "x1", "agent"], ["y0", "y1", "agent"]]


def test_a_tool_that_returns_a_generator_is_one_step(client):
    @uncoil.observe(type="tool")
    def tool():
        return chunks()

    @uncoil.trace_agent(client=client)
    def agent():
        return list(tool())

    assert agent() == ["a", "b"]
    search, step, root = client.sent
    assert search["parentSpanId"] == step["spanId"] and step["parentSpanId"] == root["spanId"]
    assert json.loads(step["output"]) == ["a", "b"]


def test_an_old_style_coroutine_is_still_awaitable(client):
    @types.coroutine
    def old():
        yield from asyncio.sleep(0).__await__()
        return "done"

    @uncoil.trace_agent(client=client)
    def agent():
        return old()

    async def main():
        return await agent(), await uncoil.trace_agent(client=client)(old)()

    assert asyncio.run(main()) == ("done", "done")


def serve(response, leave_after=None):
    """Send a response the way a web server does. Returns the messages; with `leave_after` the browser goes away after that
    many chunks."""
    messages, left = [], None

    async def receive():
        await left.wait()
        return {"type": "http.disconnect"}

    async def send(message):
        messages.append(message)
        if leave_after and sum(bool(m.get("body")) for m in messages) == leave_after:
            asyncio.get_running_loop().call_later(0.05, left.set)

    async def main():
        nonlocal left
        left = asyncio.Event()
        await response({"type": "http", "method": "GET"}, receive, send)

    try:
        asyncio.run(main())
    except Exception as error:
        return messages, error
    return messages, None


@both
@made
def test_a_streamed_response_is_one_run_and_stays_the_same_response(client, kind, make):
    def respond():
        response = StreamingResponse(make(), status_code=201, media_type="text/event-stream", headers={"x-a": "1"})
        response.set_cookie("a", "1")
        response.set_cookie("b", "2")
        made_here.append(response)
        return response

    made_here = []
    response = returning_agent(client, kind, respond)()
    assert response is made_here[0]
    messages, error = serve(response)
    assert error is None and (messages, None) == serve(respond())
    root = one_run(client, "plan", "search")
    assert root["spanType"] == "run_end" and root["output"] == "ab"
    nothing_left_open()


@made
def test_a_tool_that_breaks_in_a_streamed_response_fails_the_run(client, make):
    messages, error = serve(returning_agent(client, "async", lambda: StreamingResponse(make(fail=True)))())
    assert [m["body"] for m in messages[1:]] == [b"a"]
    assert "search is down" in str(getattr(error, "exceptions", [error])[0])
    root = one_run(client, "plan", "search")
    assert root["spanType"] == "error" and root["errorMessage"] == "search is down"


def test_a_closed_tab_cancels_the_work_and_does_not_fail_the_run(client):
    seen = []

    async def body():
        yield "a"
        try:
            await asyncio.sleep(10)
        except asyncio.CancelledError:
            seen.append("cancelled")
            raise

    started = time.monotonic()
    serve(returning_agent(client, "async", lambda: StreamingResponse(body()))(), leave_after=1)
    assert seen == ["cancelled"] and time.monotonic() - started < 5
    root = one_run(client, "plan")
    assert root["spanType"] == "run_end" and root["output"] == "a" and root["metadata"]["cancelled"] is True


def test_the_output_of_a_response_that_is_not_text_is_its_size(client):
    async def body():
        yield b"\xff\x00"
        yield memoryview(b"\x01")

    messages, _ = serve(returning_agent(client, "async", lambda: StreamingResponse(body(), media_type="audio/mpeg"))())
    assert b"".join(m["body"] for m in messages[1:]) == b"\xff\x00\x01"
    assert client.sent[-1]["output"] == "[audio/mpeg, 3 bytes]"


def test_a_character_cut_in_two_chunks_is_whole_in_the_output(client):
    text = "blåbær".encode()

    async def body():
        for i in range(len(text)):
            yield text[i:i + 1]

    serve(returning_agent(client, "async", lambda: StreamingResponse(body(), media_type="text/plain"))())
    assert client.sent[-1]["output"] == "blåbær"


def test_a_response_body_that_is_no_generator_is_read_and_closed(client):
    class Body:
        closed = 0

        def __aiter__(self):
            return self

        async def __anext__(self):
            return "x"

        async def aclose(self):
            self.closed += 1

    body = Body()

    async def main():
        @uncoil.trace_agent(client=client)
        async def agent():
            return StreamingResponse(body)
        stream = (await agent()).body_iterator
        assert await stream.__anext__() == "x"
        await stream.aclose()

    asyncio.run(main())
    assert body.closed == 1 and client.sent[-1]["metadata"]["cancelled"] is True


def test_a_response_sent_in_one_piece_ends_its_run_at_once(client):
    returning_agent(client, "async", lambda: JSONResponse({"a": 1}))()
    assert one_run(client, "plan")["spanType"] == "run_end"


def test_a_response_that_does_not_let_its_body_be_replaced_is_left_alone(client):
    class ReadOnly(JSONResponse):
        body_iterator = property(lambda self: async_chunks())

    response = ReadOnly({})
    assert returning_agent(client, "async", lambda: response)() is response
    assert one_run(client, "plan")["spanType"] == "run_end"


@pytest.mark.parametrize("read_before, read_after", [(0, 1), (1, 1), (1, 0)])
@pytest.mark.parametrize("how", ["garbage collector", "loop shutdown"])
def test_the_agents_async_cleanup_finishes_when_a_stream_in_a_reference_cycle_is_dropped(client, how, read_before, read_after):
    log = []

    async def body():
        try:
            yield "a"
            yield "b"
            yield "c"
        finally:
            for _ in range(3):
                await asyncio.sleep(0.001)
            log.append("cleaned up")

    @uncoil.trace_agent(client=client)
    async def agent():
        stream = body()
        for _ in range(read_before):
            await stream.__anext__()
        return stream

    class Holder:
        pass

    async def main():
        asyncio.get_running_loop().set_exception_handler(lambda _, context: log.append(context))
        holder = Holder()
        holder.me, holder.stream = holder, await agent()
        for _ in range(read_after):
            await holder.stream.__anext__()
        if how == "loop shutdown": return holder
        del holder
        gc.collect()
        await asyncio.sleep(0.05)

    kept = asyncio.run(main())
    del kept
    gc.collect()
    assert log == ["cleaned up"]
    root = one_run(client)
    assert root["spanType"] == "run_end" and root["metadata"]["cancelled"] is True


class SlowSender(UncoilClient):
    """A client whose spans take a moment to arrive, or never do."""

    def __init__(self, seconds):
        super().__init__(api_key="uncoil_sk_live_eu_test", spool=False)
        self.seconds, self.arrived = seconds, []

    def _post_span(self, span):
        time.sleep(self.seconds)
        self.arrived.append(span["toolName"])
        return True


@pytest.mark.parametrize("make", [chunks, async_chunks])
@pytest.mark.parametrize("flushes", ["in the agent", "after the agent", "in another request", "never"])
def test_the_end_of_a_stream_waits_for_the_last_spans_only_when_the_route_flushed(make, flushes):
    client = SlowSender(0.05)
    ticks = []

    @uncoil.trace_agent(client=client)
    async def agent():
        if flushes == "in the agent": uncoil.flush()
        return StreamingResponse(make())

    async def other_request():
        uncoil.flush()

    async def tick():
        while True:
            ticks.append(time.monotonic())
            await asyncio.sleep(0.005)

    async def main():
        other = asyncio.ensure_future(other_request()) if flushes == "in another request" else None
        response = await agent()
        if flushes == "after the agent": uncoil.flush()
        if other: await other
        ticker = asyncio.ensure_future(tick())
        body = [chunk async for chunk in response.body_iterator]
        arrived = list(client.arrived)
        ticker.cancel()
        return body, arrived

    body, arrived = asyncio.run(main())
    waits = flushes in ("in the agent", "after the agent")
    assert body == ["a", "b"] and (arrived == ["search", "agent"]) is waits
    if waits: assert len(ticks) > 5  # the event loop kept running
    client.flush()


def test_a_normal_generator_read_after_a_flush_ends_when_its_spans_are_sent():
    client = SlowSender(0.02)
    stream = uncoil.trace_agent(client=client)(lambda: chunks())()
    client.flush()
    assert list(stream) == ["a", "b"] and client.arrived == ["search", "<lambda>"]


def test_the_end_of_a_stream_does_not_wait_long_for_a_slow_network_and_not_at_all_for_a_reader_that_left(monkeypatch):
    monkeypatch.setattr("uncoil._streams.END_WAIT_SECONDS", 0.1)
    client = SlowSender(0.6)
    agent = uncoil.trace_agent(client=client)(lambda: chunks())
    for leave, longest in ((False, 0.4), (True, 0.08)):
        stream = agent()
        client.flush(0)
        started = time.monotonic()
        next(stream)
        stream.close() if leave else list(stream)
        assert time.monotonic() - started < longest


django.conf.settings.configure()


def flask_response(body):
    return flask.Response(body, 201, {"x-a": "1"}, mimetype="text/event-stream")


def django_response(body):
    return StreamingHttpResponse(body, status=201, headers={"x-a": "1", "Content-Type": "text/event-stream"})


def serve_wsgi(response, count=None):
    """Read a Flask or Django response the way a web server does: all of it or `count` pieces, and then always close it."""
    body = response(create_environ(), lambda *_: None) if isinstance(response, flask.Response) else response
    pieces = []
    try:
        if count != 0:
            for piece in body:
                pieces.append(piece)
                if len(pieces) == count: break
    except ValueError as error:
        pieces.append(str(error))
    finally:
        body.close()
    return response.status_code, sorted(response.headers.items()), pieces


wsgi = pytest.mark.parametrize("respond", [flask_response, django_response])


@both
@wsgi
@pytest.mark.parametrize("fail", [False, True])
def test_a_flask_or_django_response_is_one_run_and_reads_the_same(client, kind, respond, fail):
    made_here = []

    def view():
        made_here.append(respond(chunks(fail=fail)))
        return made_here[-1]

    response = returning_agent(client, kind, view)()
    assert response is made_here[0]
    nothing_left_open()
    answer = serve_wsgi(response)
    assert answer == serve_wsgi(view()) and answer[2] == ([b"a", "search is down"] if fail else [b"a", b"b"])
    root = one_run(client, "plan", "search")
    assert (root["spanType"], root["output"]) == (("error", "search is down") if fail else ("run_end", "ab"))
    assert "cancelled" not in root["metadata"]
    nothing_left_open()


class LibraryStream:
    """A stream object of a library: no generator, and with a close() of its own that records a step."""

    def __init__(self):
        self.left, self.closed = ["a", "b"], []

    def __iter__(self):
        return self

    def __next__(self):
        if not self.left: raise StopIteration
        return self.left.pop(0)

    def close(self):
        self.closed.append(uncoil.current_run_id())


@wsgi
@pytest.mark.parametrize("count", [0, 1, None])
def test_the_body_of_a_flask_or_django_response_is_closed_once(client, respond, count):
    body = LibraryStream()
    response = returning_agent(client, "sync", lambda: respond(body))()
    assert serve_wsgi(response, count)[2] == [b"a", b"b"][:count]
    root = one_run(client, "plan")
    assert root["spanType"] == "run_end" and root["output"] == "ab"[:count]
    assert root["metadata"].get("cancelled") == (None if count is None else True)
    # A stream that was left early is closed while its run is still open.
    assert body.closed == ["unknown" if count is None else root["runId"]]
    nothing_left_open()


@wsgi
def test_a_visitor_that_leaves_stops_everything_the_agent_was_reading(client, respond):
    log = []

    def model():
        try:
            while True: yield "a"
        finally:
            log.append("closed")

    response = returning_agent(client, "sync", lambda: respond(token for token in model()))()
    gc.disable()
    try:
        try:
            raise OSError("broken pipe")  # what the server is dealing with when it closes the body
        except OSError:
            serve_wsgi(response, 1)
        assert log == ["closed"]
    finally:
        gc.enable()
    assert one_run(client, "plan")["metadata"]["cancelled"] is True


@pytest.mark.parametrize("fail", [False, True])
def test_a_django_response_with_an_async_body_is_one_run(client, fail):
    async def read(response):
        pieces = []
        try:
            async for piece in response: pieces.append(piece)
        except ValueError as error:
            pieces.append(str(error))
        return pieces

    def body():
        return async_chunks(fail=fail)

    response = returning_agent(client, "async", lambda: django_response(body()))()
    assert asyncio.run(read(response)) == asyncio.run(read(django_response(body())))
    root = one_run(client, "plan", "search")
    assert (root["spanType"], root["output"]) == (("error", "search is down") if fail else ("run_end", "ab"))


@pytest.mark.parametrize("more", [(201,), ({"x-a": "1"},), (201, {"x-a": "1"})])
def test_a_flask_view_may_return_its_stream_with_a_status_and_headers(client, more):
    app = flask.Flask(__name__)

    @app.route("/")
    @uncoil.trace_agent(client=client)
    def agent():
        return (chunks(), *more)

    answer = app.test_client().get("/")
    assert answer.data == b"ab" and answer.status_code == (201 if 201 in more else 200)
    assert answer.headers.get("x-a") == ("1" if more[-1] != 201 else None)
    root = one_run(client, "search")
    assert root["spanType"] == "run_end" and json.loads(root["output"]) == ["a", "b"]


def test_a_tuple_with_a_generator_outside_flask_is_left_as_it_is(client):
    made_here = (chunks(), 1)
    assert returning_agent(client, "sync", lambda: made_here)() is made_here
    assert one_run(client, "plan")["spanType"] == "run_end"


def test_a_file_that_the_server_sends_itself_is_left_as_it_is(client):
    with flask.Flask(__name__).test_request_context():
        response = returning_agent(client, "sync", lambda: flask.send_file(__file__))()
    assert type(response.response).__name__ == "FileWrapper"
    response.close()
    made_here = FileResponse(open(__file__, "rb"))
    body = made_here._iterator
    assert returning_agent(client, "sync", lambda: made_here)()._iterator is body
    made_here.close()
    assert [s["spanType"] for s in client.sent if not s.get("parentSpanId")] == ["run_end", "run_end"]


@wsgi
@pytest.mark.parametrize("inside", [True, False])
def test_a_flask_or_django_answer_is_complete_before_the_last_spans_are_waited_for(respond, inside):
    client = SlowSender(0.05)

    @uncoil.trace_agent(client=client, name="agent")
    def view():
        if inside: client.flush()
        return respond(chunks())

    response = view()
    if not inside: client.flush()
    body = response.iter_encoded() if isinstance(response, flask.Response) else response
    assert list(body) == [b"a", b"b"] and client.arrived == []
    response.close()
    assert client.arrived == ["search", "agent"]
