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


def test_model_spans_count_toward_the_cost_cap_and_the_run_ends_as_stopped():
    # The Agents SDK logs processor errors instead of raising them, so the stop is raised when the guarded run ends.
    recorder = Recorder()
    processor = uncoil.openai_agents_processor(client=recorder, calculate_cost=lambda usage: 0.4)
    agents_tracing.set_trace_processors([processor])
    try:
        with pytest.raises(uncoil.GuardStopError):
            with uncoil.span("planner", type="agent", client=recorder, run_id="run-guard", root=True, guard=uncoil.GuardPolicy(max_cost_usd=1)):
                with agents_tracing.trace("support"):
                    for _ in range(5):
                        with agents_tracing.generation_span(input=[], output=[], model="m-1", usage={"input_tokens": 1, "output_tokens": 1}):
                            pass
    finally:
        agents_tracing.set_trace_processors([])
    assert any(s.get("toolName") == "guard_stop" for s in recorder.sent)
