import asyncio

import pytest

import uncoil
from test_steps import Recorder

sdk = pytest.importorskip("claude_agent_sdk")
from uncoil.claude_agent import UncoilClaudeAgent  # noqa: E402


@pytest.fixture(autouse=True)
def off():
    yield
    uncoil.uninit()


def kinds(recorder, kind):
    return [s for s in recorder.sent if s["spanType"] == kind]


async def stream(*messages):
    for message in messages:
        yield message


def turn(text, tool=None, message_id="msg_1"):
    content = [sdk.TextBlock(text=text)] + ([sdk.ToolUseBlock(id="tool_1", name="Read", input={"path": "a.txt"})] if tool else [])
    return sdk.AssistantMessage(content=content, model="claude-sonnet-4-5", usage={"input_tokens": 12, "output_tokens": 5}, message_id=message_id, stop_reason="end_turn")


def done(**fields):
    base = dict(subtype="success", duration_ms=10, duration_api_ms=8, is_error=False, num_turns=2, session_id="s1", total_cost_usd=0.0123, result="all done")
    return sdk.ResultMessage(**{**base, **fields})


def run(coro):
    return asyncio.run(coro)


async def drain(tracer, messages, **kwargs):
    return [m async for m in tracer.watch(messages, **kwargs)]


def test_a_turn_counts_cached_tokens_in_its_input():
    recorder = Recorder()
    message = turn("hi")
    message.usage = {"input_tokens": 8, "output_tokens": 5, "cache_read_input_tokens": 4, "cache_creation_input_tokens": 3}
    run(drain(UncoilClaudeAgent(client=recorder), stream(message, done())))
    call, = kinds(recorder, "llm_call")
    assert (call["inputTokens"], call["outputTokens"]) == (15, 5)


def two_block_run():
    """Two model calls; the first arrives as a text message and a tool_use message with the same id and usage."""
    usage = {"input_tokens": 8, "output_tokens": 5, "cache_read_input_tokens": 4, "cache_creation_input_tokens": 3}
    first, tool, second = turn("reading"), turn("", tool=True), turn("done", message_id="msg_2")
    tool.content = tool.content[1:]
    for message in (first, tool, second): message.usage = dict(usage)
    return first, tool, second


def test_the_run_total_is_marked_as_including_its_model_calls():
    recorder = Recorder()
    run(drain(UncoilClaudeAgent(client=recorder), stream(*two_block_run(), done())))
    calls = kinds(recorder, "llm_call")
    assert [(c["spanId"], c["output"], c["inputTokens"], c["outputTokens"]) for c in calls] == [("msg_1", "reading", 15, 5), ("msg_2", "done", 15, 5)]
    # Ingest prices these from their tokens and takes that off the total.
    assert all("costUsd" not in c and c["metadata"]["costInRunTotal"] for c in calls)
    root = recorder.sent[-1]
    assert (root["spanType"], root["costUsd"], root["metadata"]["costIncludesSteps"], root["metadata"]["reportedCostUsd"]) == ("run_end", 0.0123, True, 0.0123)


def test_a_model_call_is_sent_while_the_run_is_still_going():
    recorder = Recorder()

    async def scenario():
        sent = []
        async for _ in UncoilClaudeAgent(client=recorder).watch(stream(*two_block_run(), turn("last", message_id="msg_3"))): sent.append(len(kinds(recorder, "llm_call")))
        return sent

    # A call can span several messages, so it goes out when it calls a tool or the next call starts.
    assert run(scenario()) == [0, 1, 1, 2]
    assert len(kinds(recorder, "llm_call")) == 3


def test_a_run_without_a_total_claims_none():
    recorder = Recorder()
    run(drain(UncoilClaudeAgent(client=recorder), stream(*two_block_run(), done(total_cost_usd=None))))
    assert "costUsd" not in recorder.sent[-1] and "costIncludesSteps" not in recorder.sent[-1]["metadata"]


def test_hooks_cover_tool_lifecycle_events():
    hooks = UncoilClaudeAgent(client=Recorder()).hooks()
    assert set(hooks) == {"PreToolUse", "PostToolUse", "PostToolUseFailure", "Stop"}
    assert all(isinstance(matcher, sdk.HookMatcher) for group in hooks.values() for matcher in group)


def test_run_links_tool_and_model_spans_under_one_root_with_cost():
    recorder = Recorder()
    tracer = UncoilClaudeAgent(client=recorder, name="reader")

    async def scenario():
        gen = tracer.watch(stream(turn("reading", tool=True), done()), prompt="read it")
        first = await gen.__anext__()
        await tracer._pre({"tool_name": "Read", "tool_input": {"path": "a.txt"}}, "tool_1", None)
        await tracer._post({"tool_response": "contents"}, "tool_1", None)
        return [first, *[m async for m in gen]]

    messages = run(scenario())
    assert len(messages) == 2
    tool, = kinds(recorder, "tool_call")
    llm, = kinds(recorder, "llm_call")
    root, = kinds(recorder, "run_end")
    assert (tool["toolName"], tool["output"], tool["spanId"]) == ("Read", "contents", "tool_1")
    assert (llm["modelId"], llm["inputTokens"], llm["outputTokens"], llm["output"]) == ("claude-sonnet-4-5", 12, 5, "reading")
    assert root["toolName"] == "reader" and root["costUsd"] == 0.0123 and root["input"] == "read it" and root["output"] == "all done"
    assert tool["parentSpanId"] == llm["parentSpanId"] == root["spanId"]
    assert {s["runId"] for s in recorder.sent} == {tracer.run_id}


def test_failed_tool_and_error_result_are_recorded_as_errors():
    recorder = Recorder()
    tracer = UncoilClaudeAgent(client=recorder)

    async def scenario():
        gen = tracer.watch(stream(done(is_error=True, subtype="error_max_turns", errors=["too many turns"])))
        await tracer._pre({"tool_name": "Bash", "tool_input": {}}, "t2", None)
        await tracer._failed({"error": "exit 1"}, "t2", None)
        return [m async for m in gen]

    run(scenario())
    tool, = kinds(recorder, "tool_call")
    root, = kinds(recorder, "error")
    assert (tool["toolName"], tool["errorMessage"]) == ("Bash", "exit 1")
    assert root["errorMessage"] == "too many turns"


def test_stream_stopped_early_marks_open_steps_cancelled():
    recorder = Recorder()
    tracer = UncoilClaudeAgent(client=recorder)

    async def scenario():
        gen = tracer.watch(stream(turn("hi"), done()))
        await gen.__anext__()
        await tracer._pre({"tool_name": "Read", "tool_input": {}}, "t3", None)
        await gen.aclose()

    run(scenario())
    tool, = kinds(recorder, "tool_call")
    root, = kinds(recorder, "error")
    assert tool["metadata"]["cancelled"] and root["metadata"]["cancelled"]
