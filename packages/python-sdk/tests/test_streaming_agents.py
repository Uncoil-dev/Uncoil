"""Agents and steps written as generators: one run per stream, and the caller sees exactly what the plain function gives."""
import asyncio
import contextvars
import gc
import inspect
import json
import threading
import time

import pytest

import uncoil
from uncoil import GuardPolicy, GuardStopError, UncoilClient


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
