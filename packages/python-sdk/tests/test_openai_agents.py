import io
import asyncio
import importlib
import json
import sys

import pytest

import uncoil
from test_steps import Recorder

agents_tracing = pytest.importorskip("agents.tracing")


@pytest.fixture(autouse=True)
def all_text(monkeypatch):
    """These tests look at text that is only sent with this setting on. test_all_text.py covers the default."""
    monkeypatch.setenv("UNCOIL_CAPTURE_ALL_TEXT", "true")


@pytest.fixture
def run():
    """Run Agents SDK tracing primitives (no network) through the Uncoil processor."""
    recorder = Recorder()
    processor = uncoil.openai_agents_processor(client=recorder)
    agents_tracing.set_trace_processors([processor])
    yield recorder, processor
    agents_tracing.set_trace_processors([])


def by_type(recorder, kind):
    return [s for s in recorder.sent if s["spanType"] == kind]


def test_missing_optional_dependency_raises_helpful_error(monkeypatch):
    monkeypatch.setitem(sys.modules, "agents", None)
    monkeypatch.setitem(sys.modules, "agents.tracing", None)
    monkeypatch.delitem(sys.modules, "uncoil.openai_agents", raising=False)
    with pytest.raises(ImportError, match=r"uncoil-sdk\[openai-agents\]"):
        importlib.import_module("uncoil.openai_agents")


def test_trace_with_agent_tool_model_and_handoff_forms_one_run(run):
    recorder, processor = run
    with agents_tracing.trace("support"):
        with agents_tracing.agent_span("triage", handoffs=["billing"], tools=["lookup"]):
            with agents_tracing.generation_span(
                input=[{"role": "user", "content": "refund?"}], output=[{"role": "assistant", "content": "ok"}],
                model="m-1", usage={"input_tokens": 9, "output_tokens": 3},
            ):
                pass
            with agents_tracing.function_span("lookup", input='{"id": 7}') as tool:
                tool.span_data.output = "found"
            with agents_tracing.handoff_span(from_agent="triage", to_agent="billing"):
                pass

    root, = by_type(recorder, "run_end")
    agent, = by_type(recorder, "agent")
    llm, = by_type(recorder, "llm_call")
    tool = next(s for s in by_type(recorder, "tool_call") if s["toolName"] == "lookup")
    handoff = next(s for s in by_type(recorder, "tool_call") if s["toolName"].startswith("handoff"))
    assert root["toolName"] == "support" and root["spanId"] == agent["parentSpanId"]
    assert {s["runId"] for s in recorder.sent} == {root["runId"]}
    assert llm["parentSpanId"] == tool["parentSpanId"] == agent["spanId"]
    assert (llm["modelId"], llm["inputTokens"], llm["outputTokens"]) == ("m-1", 9, 3)
    assert tool["input"] == '{"id": 7}' and tool["output"] == "found"
    assert handoff["toolName"] == "handoff: triage -> billing"
    assert agent["metadata"]["tools"] == ["lookup"] and processor.steps == {}


def test_a_trace_joins_the_run_of_the_traced_function_around_it_unless_it_is_for_another_project_or_session():
    recorder, other = Recorder(), Recorder()
    other.api_key = "another-project"
    agents_tracing.set_trace_processors([uncoil.openai_agents_processor(), uncoil.openai_agents_processor(client=other)])
    ids = []

    @uncoil.trace_agent(client=recorder, name="bot")
    def answer():
        for name in ("one", "two"):
            with agents_tracing.trace(name) as trace:
                ids.append(trace.trace_id)
                with agents_tracing.agent_span("triage"): pass
        with agents_tracing.trace("three", group_id="another-chat"): pass

    try:
        answer()
    finally:
        agents_tracing.set_trace_processors([])
    chat, root = by_type(recorder, "run_end")
    assert (root["toolName"], chat["toolName"], chat["sessionId"]) == ("bot", "three", "another-chat")
    assert {s["runId"] for s in recorder.sent if s is not chat} == {root["runId"]} != {chat["runId"]}
    for trace_id in ids:
        joined, = [s for s in recorder.sent if s["spanId"] == trace_id]
        agent, = [s for s in recorder.sent if s.get("parentSpanId") == trace_id]
        assert (joined["spanType"], joined["parentSpanId"], agent["toolName"]) == ("agent", root["spanId"], "triage")
    assert [(s["runId"], s.get("parentSpanId")) for s in by_type(other, "run_end")][:2] == [(trace_id, None) for trace_id in ids]


@pytest.mark.parametrize("workflow, expected", [("support", "support"), ("Agent workflow", "triage")])
def test_a_run_goes_by_its_workflow_or_else_its_first_agent(run, workflow, expected):
    recorder, _ = run
    with agents_tracing.trace(workflow):
        with agents_tracing.agent_span("triage"):
            with agents_tracing.function_span("lookup", input="{}"): pass
        with agents_tracing.agent_span("billing"): pass
    assert len(recorder.sent) == 4 and {s["traceName"] for s in recorder.sent} == {expected}


def test_a_name_from_the_app_wins_over_the_workflow_name():
    recorder = Recorder()
    agents_tracing.set_trace_processors([uncoil.openai_agents_processor(client=recorder, name="mine")])
    try:
        with agents_tracing.trace("support"): pass
    finally:
        agents_tracing.set_trace_processors([])
    assert [s["traceName"] for s in recorder.sent] == ["mine"]


def test_failed_span_records_its_error_and_the_run_still_ends(run):
    recorder, processor = run
    with agents_tracing.trace("flow"):
        with agents_tracing.function_span("charge", input="{}") as tool:
            tool.set_error({"message": "card declined", "data": None})

    failed, = [s for s in recorder.sent if s.get("errorType")]
    assert failed["toolName"] == "charge" and failed["errorMessage"] == "card declined"
    assert by_type(recorder, "run_end") and processor.steps == {}


def test_model_spans_count_toward_the_cost_cap_and_a_finished_run_is_not_failed():
    # The Agents SDK logs processor errors instead of raising them, so nothing stopped this run and it finished.
    recorder = Recorder()
    processor = uncoil.openai_agents_processor(client=recorder, calculate_cost=lambda usage: 0.4)
    agents_tracing.set_trace_processors([processor])
    try:
        with uncoil.span("planner", type="agent", client=recorder, run_id="run-guard", root=True, guard=uncoil.GuardPolicy(max_cost_usd=1)):
            with agents_tracing.trace("support"):
                for _ in range(5):
                    with agents_tracing.generation_span(input=[], output=[], model="m-1", usage={"input_tokens": 1, "output_tokens": 1}):
                        pass
    finally:
        agents_tracing.set_trace_processors([])
    assert any(s.get("toolName") == "guard_stop" for s in recorder.sent)
    stop, = [s for s in recorder.sent if s.get("toolName") == "guard_stop"]
    assert stop["metadata"]["guardReceipt"]["reason"] == "max_cost_usd"
    assert recorder.sent[-1]["spanType"] == "run_end"


# How a trace ends. `fake_run` opens spans the way the Agents SDK does: an error passes through the open agent span.

@pytest.fixture
def old_sdk(monkeypatch):
    """Before 0.18.3 the Agents SDK left private text in agent errors when `trace_include_sensitive_data` was off."""
    monkeypatch.setattr("uncoil.openai_agents._AGENT_ERRORS_ARE_SAFE", False)


async def fake_run(name="bot", error=None, sensitive=True, steps=1, inside=None, mark=True):
    """One agent run with model calls, and a tool that runs `inside`. With `mark` the SDK puts the error on the agent."""
    with agents_tracing.agent_span(name) as agent:
        for _ in range(steps):
            await asyncio.sleep(0)
            text = {"input": [{"role": "user", "content": "q"}], "output": [{"content": "a"}]} if sensitive else {}
            with agents_tracing.generation_span(model="m-1", **text):
                pass
        if inside:
            with agents_tracing.function_span("ask", input="{}" if sensitive else None):
                await inside()
        if error:
            if mark: agent.set_error({"message": "Error in agent run", "data": {"error": str(error)}})
            raise error


def ended(recorder):
    root, = [s for s in recorder.sent if not s.get("parentSpanId")]
    return root


def traced(work):
    async def main():
        with agents_tracing.trace("flow"):
            await work()
    return asyncio.run(main())


@pytest.mark.parametrize("mark", [True, False])
def test_a_crashed_run_is_a_failed_run_also_when_the_sdk_leaves_the_error_off_the_agent(run, mark):
    recorder, processor = run
    with pytest.raises(ValueError):
        traced(lambda: fake_run(error=ValueError("order missing"), mark=mark))
    root, agent = ended(recorder), next(s for s in recorder.sent if s["toolName"] == "bot")
    assert root["spanType"] == "error" and root["errorType"] == "ValueError"
    assert "order missing" in root["errorMessage"] and "order missing" in agent["errorMessage"]
    assert processor.steps == processor.open == processor.runs == {}


@pytest.mark.parametrize("mark", [True, False])
def test_private_text_stays_out_of_errors_when_sensitive_data_is_off(run, old_sdk, mark):
    recorder, _ = run
    with pytest.raises(ValueError):
        traced(lambda: fake_run(error=ValueError("SECRET"), sensitive=False, mark=mark))
    assert ended(recorder)["spanType"] == "error" and ended(recorder)["errorType"] == "ValueError"
    assert "SECRET" not in json.dumps(recorder.sent)


def test_a_failed_tool_shows_its_cause_only_when_tool_inputs_are_allowed(run, old_sdk):
    recorder, _ = run
    for given in ('{"id": 7}', None):
        with agents_tracing.trace("flow"), agents_tracing.agent_span("bot"):
            with agents_tracing.function_span("charge", input=given) as tool:
                tool.set_error({"message": "Error running tool", "data": {"error": "SECRET"}})
    assert [s["errorMessage"] for s in recorder.sent if s["toolName"] == "charge"] == ["Error running tool: SECRET", "Error running tool"]


def test_an_agent_called_as_a_tool_does_not_unlock_the_text_of_its_caller(run, old_sdk):
    recorder, _ = run
    with pytest.raises(ValueError):
        traced(lambda: fake_run(error=ValueError("SECRET"), sensitive=False, inside=lambda: fake_run("sub")))
    assert ended(recorder)["spanType"] == "error" and "SECRET" not in json.dumps(recorder.sent)


async def swallow(*work):
    await asyncio.gather(*work, return_exceptions=True)


def test_an_agent_that_works_next_to_a_failed_one_does_not_hide_the_failure(run):
    recorder, _ = run
    bad = lambda: fake_run("bad", ValueError("bad broke"))
    traced(lambda: swallow(bad(), fake_run("good", steps=5)))
    traced(lambda: swallow(bad(), fake_run("main", steps=5, inside=lambda: fake_run("sub"))))
    roots = [s for s in recorder.sent if not s.get("parentSpanId")]
    assert [(s["spanType"], s["errorType"]) for s in roots] == [("error", "ValueError")] * 2


def test_two_traces_side_by_side_keep_their_own_result(run):
    recorder, _ = run

    async def one(name, error=None):
        with agents_tracing.trace(name):
            await fake_run(name, error, steps=3)

    asyncio.run(swallow(one("bad", ValueError("bad broke")), one("good")))
    assert {s["toolName"]: s["spanType"] for s in recorder.sent if not s.get("parentSpanId")} == {"bad": "error", "good": "run_end"}


def test_a_failure_the_code_recovered_from_does_not_fail_the_run(run):
    recorder, _ = run

    async def retry():
        try:
            await fake_run(error=ValueError("first"))
        except ValueError:
            await fake_run()

    async def broken_sub():
        await swallow(fake_run("sub", ValueError("sub broke")))

    traced(retry)
    traced(lambda: fake_run("main", inside=broken_sub))
    try:
        raise KeyError("an older error")
    except KeyError:
        traced(fake_run)
    assert [s["spanType"] for s in recorder.sent if not s.get("parentSpanId")] == ["run_end"] * 3


def test_an_error_in_the_code_around_the_agents_fails_the_run(run):
    recorder, _ = run

    async def work():
        await fake_run()
        raise ValueError("could not save")

    with pytest.raises(ValueError):
        traced(work)
    assert (ended(recorder)["errorType"], ended(recorder)["errorMessage"]) == ("ValueError", "could not save")


def test_a_run_stopped_by_a_timeout_is_a_failed_run(run):
    recorder, _ = run

    async def main():
        with agents_tracing.trace("flow"):
            await fake_run(inside=lambda: asyncio.sleep(10))

    with pytest.raises(asyncio.TimeoutError):
        asyncio.run(asyncio.wait_for(main(), 0.05))
    assert (ended(recorder)["spanType"], ended(recorder)["errorType"]) == ("error", "CancelledError")


REDACTED = {"message": "Error running tool (non-fatal)", "data": {"error": "Tool execution failed. Error details are redacted."}}


def guarded_run(recorder, calls, hooks=False, **policy):
    """Play (input, output, error) tool calls the way the Agents SDK does: arguments arrive after the span started, and
    every model answer has a new id. With `hooks`, the stop is raised before each model call, as RunHooks can."""
    ran = []

    def model(turn):
        guard = uncoil.current_guard()
        if hooks and guard.stopped: raise uncoil.GuardStopError(guard.stopped)
        with agents_tracing.generation_span(input=[{"turn": turn}], output=[{"id": f"r{turn}"}], model="m-1"): pass

    with uncoil.span("planner", type="agent", client=recorder, run_id="run-1", root=True, guard=uncoil.GuardPolicy(**policy)):
        with agents_tracing.trace("flow"):
            for turn, (given, output, error) in enumerate(calls):
                model(turn)
                with agents_tracing.function_span("lookup") as tool:
                    tool.span_data.input, tool.span_data.output = given, output
                    if error: tool.set_error(error)
                ran.append(given)
            model(len(calls))
    return ran


def test_loop_stop_sees_repeats_across_model_turns_and_hooks_can_end_the_run(run):
    recorder, _ = run
    with pytest.raises(uncoil.GuardStopError) as stop:
        guarded_run(recorder, [("x", "none", None)] * 8, hooks=True, loop={"max_tool_repeats": 3})
    assert stop.value.reason == "repeated_action"
    assert len([s for s in by_type(recorder, "tool_call") if s["toolName"] == "lookup"]) == 5


def test_an_endless_repeat_is_named_once_and_stops_the_run_only_with_a_limit(run, capsys, monkeypatch):
    recorder, _ = run
    assert len(guarded_run(recorder, [("x", "none", None)] * 30, hooks=True)) == 30
    assert capsys.readouterr().err.count("max_tool_repeats") == 1
    monkeypatch.setattr(sys, "stderr", io.StringIO())
    sys.stderr.close()
    assert len(guarded_run(recorder, [("x", "none", None)] * 30, hooks=True)) == 30
    monkeypatch.undo()
    with pytest.raises(uncoil.GuardStopError) as stop:
        guarded_run(recorder, [("x", "none", None)] * 30, hooks=True, loop={"max_tool_repeats": 10})
    assert (stop.value.reason, stop.value.limit) == ("repeated_action", 10)


def test_different_calls_with_redacted_errors_and_finished_polling_are_not_loops(run):
    recorder, _ = run
    assert len(guarded_run(recorder, [(q, None, REDACTED) for q in "abcd"], loop={"max_tool_repeats": 3})) == 4
    guarded_run(recorder, [("x", "pending", None)] * 3 + [("x", "finished", None)], loop={"max_tool_repeats": 3})
    # Long numbers count as the same in the text comparison, but these are different records.
    guarded_run(recorder, [('{"id": 100000%d}' % n, None, REDACTED) for n in range(5)], loop={"max_tool_repeats": 3})
    # With sensitive data off the SDK sends neither inputs nor outputs, so nothing can be called a repeat.
    guarded_run(recorder, [("", None, None)] * 5, loop={"max_tool_repeats": 3})
    guarded_run(recorder, [("", None, REDACTED)] * 5, loop={"max_tool_repeats": 3})
    assert [s for s in recorder.sent if s["toolName"] == "guard_stop"] == []


def test_a_run_that_finishes_past_a_stop_it_never_saw_completes_with_every_step(run, capsys):
    recorder, _ = run
    assert len(guarded_run(recorder, [(q, q, None) for q in "abcd"], max_steps=3, loop=False)) == 4
    assert len(by_type(recorder, "tool_call")) == 4
    assert [s["toolName"] for s in by_type(recorder, "error")] == ["guard_stop"]
    assert recorder.sent[-1]["spanType"] == "run_end" and recorder.sent[-1]["toolName"] == "planner"
    assert capsys.readouterr().err.count("The run will go on") == 1


def test_a_killed_run_ends_as_stopped_even_if_it_finished(run):
    recorder, _ = run
    with pytest.raises(uncoil.GuardStopError):
        with uncoil.span("planner", type="agent", client=recorder, run_id="run-1", root=True, guard=uncoil.GuardPolicy()):
            with agents_tracing.trace("flow"), agents_tracing.generation_span(model="m-1"):
                uncoil.current_guard().kill("Stopped by hand.")


def test_a_broken_guardrail_fails_a_streamed_run_that_only_sees_a_cancelled_agent(run):
    recorder, _ = run

    async def guardrail():
        with agents_tracing.guardrail_span("moderation"):
            await asyncio.sleep(0)
            raise ValueError("database down")

    async def streamed(agent_ends):
        # The SDK runs the guardrail next to the model call and gives its error to the reader, not to the agent.
        with agents_tracing.agent_span("bot"):
            await swallow(guardrail())
            if not agent_ends: raise asyncio.CancelledError()

    async def answered():
        await swallow(streamed(True))
        await fake_run("second try")

    for agent_ends in (True, False):
        try:
            traced(lambda: streamed(agent_ends))
        except asyncio.CancelledError:
            pass
    traced(answered)
    traced(lambda: fake_run("main", inside=lambda: streamed(True)))
    roots = [(s["spanType"], s.get("errorType")) for s in recorder.sent if not s.get("parentSpanId")]
    assert roots == [("error", "ValueError")] * 2 + [("run_end", None)] * 2


@pytest.mark.parametrize("code, ends_as", [(1, "error"), (0, "run_end")])
def test_a_program_that_exits_with_an_error_inside_a_trace_fails_the_run(run, code, ends_as):
    recorder, _ = run
    with pytest.raises(SystemExit):
        with agents_tracing.trace("flow"):
            raise SystemExit(code)
    assert ended(recorder)["spanType"] == ends_as


def test_a_handoff_is_named_for_the_agent_that_the_sdk_fills_in_later(run):
    recorder, _ = run
    with agents_tracing.trace("support"):
        with agents_tracing.agent_span("triage"):
            with agents_tracing.handoff_span(from_agent="triage") as handoff:
                handoff.span_data.to_agent = "billing"
    assert by_type(recorder, "tool_call")[0]["toolName"] == "handoff: triage -> billing"
