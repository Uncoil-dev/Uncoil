import importlib
import sys

import pytest

import uncoil
from test_steps import Recorder

agents_tracing = pytest.importorskip("agents.tracing")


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
    stop, = [s for s in recorder.sent if s.get("toolName") == "guard_stop"]
    assert stop["metadata"]["guardReceipt"]["reason"] == "max_cost_usd"
    assert recorder.sent[-1]["spanType"] == "run_end"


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


def test_an_endless_repeat_stops_after_ten_calls_by_default(run):
    recorder, _ = run
    with pytest.raises(uncoil.GuardStopError) as stop:
        guarded_run(recorder, [("x", "none", None)] * 30, hooks=True)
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
