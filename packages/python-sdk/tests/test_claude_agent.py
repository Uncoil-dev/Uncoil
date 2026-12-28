import asyncio
import json

import pytest

import uncoil
from test_steps import Recorder

sdk = pytest.importorskip("claude_agent_sdk")
from uncoil import _unfinished  # noqa: E402
from uncoil.claude_agent import UncoilClaudeAgent  # noqa: E402


@pytest.fixture(autouse=True)
def all_text(monkeypatch):
    """These tests look at text that is only sent with this setting on. test_all_text.py covers the default."""
    monkeypatch.setenv("UNCOIL_CAPTURE_ALL_TEXT", "true")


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
    # A known zero, so a server that does not know the mark counts only the total. Others price the calls from their tokens.
    assert all((c["costUsd"], c["metadata"]["costKnown"], c["metadata"]["costInRunTotal"]) == (0, True, True) for c in calls)


def test_what_the_apps_own_cost_function_says_about_a_model_call_does_not_add_to_the_run_total():
    recorder = Recorder()
    run(drain(UncoilClaudeAgent(client=recorder, calculate_cost=lambda _: 0.01), stream(*two_block_run(), done())))
    calls = kinds(recorder, "llm_call")
    assert [(c["costUsd"], c["metadata"]["turnCostUsd"]) for c in calls] == [(0, 0.01), (0, 0.01)]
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
    assert set(hooks) == {"UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "Stop"}
    assert all(isinstance(matcher, sdk.HookMatcher) for group in hooks.values() for matcher in group)


def test_a_tools_input_stays_out_of_the_model_call_when_inputs_are_off():
    recorder = Recorder()
    tracer = UncoilClaudeAgent(client=recorder, capture_input=False)
    tracer.hooks()
    run(drain(tracer, stream(turn("reading", tool=True), done())))
    call, = kinds(recorder, "llm_call")[0]["metadata"]["toolCalls"]
    assert "name" in call and "arguments" not in call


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


def test_a_turn_lasts_from_when_claude_was_asked_until_its_tool_starts():
    from datetime import datetime
    recorder = Recorder()
    tracer = UncoilClaudeAgent(client=recorder)
    call, answer = turn("", tool=True), turn("done", message_id="msg_2")
    call.content = call.content[1:]

    async def messages():
        await asyncio.sleep(0.05)
        await tracer._prompt({}, None, None)
        await asyncio.sleep(0.05)
        # The hook runs before the message that holds the call is read.
        await tracer._pre({"tool_name": "Read", "tool_input": {"path": "a.txt"}}, "tool_1", None)
        await asyncio.sleep(0.03)
        yield call
        await tracer._post({"tool_response": "contents"}, "tool_1", None)
        await asyncio.sleep(0.05)
        yield answer
        yield done()

    run(drain(tracer, messages()))
    span = lambda sent: (datetime.fromisoformat(sent["createdAt"].replace("Z", "+00:00")).timestamp(), sent["latencyMs"] / 1000)
    (first, first_took), (second, second_took) = map(span, kinds(recorder, "llm_call"))
    (tool, tool_took), = map(span, kinds(recorder, "tool_call"))
    assert first_took > 0.04 and second_took > 0.04
    assert first + first_took <= tool + 0.002 and tool + tool_took <= second + 0.002


def test_without_hooks_a_turn_starts_after_the_tool_result():
    from datetime import datetime
    recorder, result_at = Recorder(), []

    async def messages():
        yield turn("", tool=True)
        await asyncio.sleep(0.05)
        result_at.append(datetime.now().timestamp())
        yield sdk.UserMessage(content="tool result")
        yield turn("done", message_id="msg_2")
        yield done()

    run(drain(UncoilClaudeAgent(client=recorder), messages()))
    second = kinds(recorder, "llm_call")[1]
    assert datetime.fromisoformat(second["createdAt"].replace("Z", "+00:00")).timestamp() >= result_at[0] - 0.002


def test_a_turn_that_only_calls_a_tool_has_the_call_as_output():
    def recorded(**options):
        recorder, message = Recorder(), turn("", tool=True)
        message.content = message.content[1:]
        run(drain(UncoilClaudeAgent(client=recorder, **options), stream(message, done())))
        return kinds(recorder, "llm_call")[0]

    assert json.loads(recorded()["output"]) == [{"type": "tool_use", "id": "tool_1", "name": "Read", "input": {"path": "a.txt"}}]
    assert "a.txt" not in json.dumps(recorded(capture_output=False))


@pytest.mark.parametrize("options,fields,message", [
    ({}, dict(result="There's an issue with the selected model"), "There's an issue with the selected model"),
    ({}, dict(result=None), "Claude API error"),
    (dict(capture_output=False), dict(result="There's an issue with the selected model"), "Claude API error"),
    ({}, dict(result=None, subtype="error_max_turns"), "error_max_turns"),
])
def test_a_failed_api_call_names_its_cause(options, fields, message):
    # The Agent SDK reports it as subtype "success" with is_error set, and the reason in the result text.
    recorder = Recorder()
    run(drain(UncoilClaudeAgent(client=recorder, **options), stream(done(is_error=True, **fields))))
    assert recorder.sent[-1]["spanType"] == "error" and recorder.sent[-1]["errorMessage"] == message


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


class FakeAgent:
    """Plays the Agent SDK: runs the hooks around each tool call and obeys their answers, as the real CLI does."""
    def __init__(self, tracer, turns, hooks=True, command=lambda i: {"command": str(i)}, error=None):
        self.hooks = tracer.hooks() if hooks else {}
        self.turns, self.command, self.error, self.model_calls, self.tools_run = turns, command, error, 0, 0

    async def hook(self, event, **data):
        for matcher in self.hooks.get(event, []):
            answer = await matcher.hooks[0](data, data.get("tool_use_id"), None)
            if answer.get("continue_") is False: return answer
        return {}

    async def query(self):
        if await self.hook("UserPromptSubmit"):
            yield done(result="")
            return
        for i in range(1, self.turns + 1):
            self.model_calls += 1
            # The real SDK sends one message per content block, with the same id and usage.
            yield turn("part one ", message_id=f"msg_{i}")
            yield turn("part two", tool=True, message_id=f"msg_{i}")
            refused = await self.hook("PreToolUse", tool_name="Bash", tool_input=self.command(i), tool_use_id=f"tool_{i}")
            if refused.get("hookSpecificOutput", {}).get("permissionDecision") != "deny":
                self.tools_run += 1
                if self.error: await self.hook("PostToolUseFailure", error=self.error, tool_use_id=f"tool_{i}")  # the CLI ignores the answer
                else: refused = refused or await self.hook("PostToolUse", tool_response="ok", tool_use_id=f"tool_{i}")
            yield sdk.UserMessage(content="tool result")
            if refused:
                yield done(result="")
                return
        self.model_calls += 1
        yield turn("the answer", message_id="msg_last")
        yield done(result="the answer")


def guarded(guard, turns=5, **options):
    recorder = Recorder()

    async def scenario():
        tracer = UncoilClaudeAgent(client=recorder, calculate_cost=lambda _: 1)
        fake = FakeAgent(tracer, turns, **options)
        outcome["fake"] = fake

        @uncoil.trace_agent(client=recorder, name="agent", guard=guard)
        async def agent():
            result = None
            async for message in tracer.watch(fake.query(), "go"):
                if isinstance(message, sdk.ResultMessage): result = message.result
            return result
        return await agent()
    outcome = {}
    try: outcome["answer"] = run(scenario())
    except uncoil.GuardStopError as stop: outcome["stop"] = stop
    outcome["root"] = next(s for s in recorder.sent if s.get("input") == "go")
    outcome["sent"] = recorder.sent
    return outcome


@pytest.mark.parametrize("policy, reason, model_calls, tools_run", [
    (dict(max_cost_usd=3), "max_cost_usd", 3, 2),
    (dict(max_steps=3), "max_steps", 2, 1),
    (dict(max_steps=4), "max_steps", 2, 2),
])
def test_a_limit_stops_the_agent_before_its_next_call(policy, reason, model_calls, tools_run):
    outcome = guarded(uncoil.GuardPolicy(**policy))
    assert outcome["stop"].receipt["reason"] == reason
    assert (outcome["fake"].model_calls, outcome["fake"].tools_run) == (model_calls, tools_run)
    assert (outcome["root"]["spanType"], outcome["root"]["errorType"]) == ("error", "GuardStopError")


def test_a_run_that_ends_exactly_at_its_limit_keeps_its_answer():
    outcome = guarded(uncoil.GuardPolicy(max_steps=3, max_cost_usd=2), turns=1)
    assert outcome["answer"] == "the answer"
    assert [s["output"] for s in outcome["sent"] if s["spanType"] == "llm_call"] == ["part one part two", "the answer"]


def test_without_hooks_the_agent_is_not_stopped_but_keeps_its_answer_and_warns(capsys):
    outcome = guarded(uncoil.GuardPolicy(max_steps=2), hooks=False)
    assert outcome["answer"] == "the answer"
    assert "hooks=tracer.hooks()" in capsys.readouterr().err


def test_only_real_loops_are_stopped():
    same = lambda i: {"command": "status"}
    assert guarded(uncoil.GuardPolicy(), turns=8, command=same)["answer"] == "the answer"
    assert guarded(uncoil.GuardPolicy(), turns=14, command=same)["answer"] == "the answer"
    assert guarded(uncoil.GuardPolicy(loop={"max_tool_repeats": 10}), turns=14, command=same)["stop"].receipt["reason"] == "repeated_action"
    assert guarded(uncoil.GuardPolicy(), error="File does not exist.")["answer"] == "the answer"
    assert guarded(uncoil.GuardPolicy(), command=same, error="File does not exist.")["stop"].receipt["reason"] == "repeated_error"


def test_a_limit_reached_at_a_failed_tool_stops_at_the_next_tool_call(capsys):
    outcome = guarded(uncoil.GuardPolicy(max_steps=2), error="disk full")
    assert outcome["stop"].receipt["reason"] == "max_steps"
    assert (outcome["fake"].model_calls, outcome["fake"].tools_run) == (2, 1)
    assert outcome["root"]["errorType"] == "GuardStopError"
    assert "hooks" not in capsys.readouterr().err


def test_a_finished_agent_does_not_hide_the_stop_of_the_next_one():
    recorder = Recorder()

    async def ask(name, wait=0.0):
        tracer = UncoilClaudeAgent(client=recorder)
        async for message in tracer.watch(FakeAgent(tracer, 0).query(), name):
            if isinstance(message, sdk.AssistantMessage) and wait: await asyncio.sleep(wait)

    @uncoil.trace_agent(client=recorder, name="agent", guard=uncoil.GuardPolicy(max_duration_ms=100))
    async def agent():
        await ask("first", wait=0.2)
        await ask("second")
    with pytest.raises(uncoil.GuardStopError): run(agent())
    roots = {s["input"]: s["spanType"] for s in recorder.sent if s.get("input") in ("first", "second")}
    assert roots == {"first": "run_end", "second": "error"}


def test_a_partial_turn_is_sent_at_its_end_and_a_subagent_turn_only_counts():
    recorder, guard = Recorder(), uncoil.guard.SpendGuard()
    tracer = UncoilClaudeAgent(client=recorder)
    tracer.guard = guard
    event = lambda **e: sdk.types.StreamEvent(uuid="u", session_id="s", event=e)
    tool, subagent = turn("a", tool=True), turn("sub", message_id="msg_sub")
    subagent.parent_tool_use_id = "tool_1"
    tool.usage = {"input_tokens": 8, "output_tokens": 1, "cache_read_input_tokens": 4}

    async def scenario():
        sent = []
        async for _ in tracer.watch(stream(event(type="message_start", message={"id": "msg_1"}), tool, event(type="message_delta", usage={"output_tokens": 50}), event(type="message_stop"), subagent, done())):
            sent.append(len(kinds(recorder, "llm_call")))
        return sent
    assert run(scenario()) == [0, 0, 0, 1, 1, 1]
    call, = kinds(recorder, "llm_call")
    assert (call["spanId"], call["inputTokens"], call["outputTokens"]) == ("msg_1", 12, 50)
    assert (guard._steps, guard._tokens) == (2, 62 + 17)


def test_a_subagent_turn_is_never_reported_as_unfinished():
    tracer = UncoilClaudeAgent(client=Recorder())
    subagent = turn("sub", message_id="msg_sub")
    subagent.parent_tool_use_id = "tool_1"

    async def watched():
        async for _ in tracer.watch(stream(subagent)):
            return list(_unfinished._open)
    assert run(watched()) == [tracer.root_id]


def test_final_token_counts_from_partial_messages_count_once():
    guard = uncoil.guard.SpendGuard()
    tracer = UncoilClaudeAgent(client=Recorder())
    tracer.guard = guard
    event = lambda **e: sdk.types.StreamEvent(uuid="u", session_id="s", event=e)
    messages = stream(event(type="message_start", message={"id": "msg_1"}), turn("a"), turn("b"), event(type="message_delta", usage={"output_tokens": 50}, delta={"stop_reason": "end_turn"}), done())
    run(drain(tracer, messages))
    assert (guard._steps, guard._tokens) == (1, 62)
