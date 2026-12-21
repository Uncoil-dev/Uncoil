"""CrewAI over the wire against the mock provider, traced by uncoil.init() inside a traced run."""
import os

import pytest

import uncoil
from mock_provider import text, tool

crewai = pytest.importorskip("crewai")
from crewai import Agent, Crew, Task, LLM
from crewai.tools import tool as crew_tool

os.environ.setdefault("CREWAI_DISABLE_TELEMETRY", "true")
os.environ.setdefault("OTEL_SDK_DISABLED", "true")
os.environ.setdefault("CREWAI_TRACING_ENABLED", "false")


def llm(spans):
    return [s for s in spans if s["spanType"] == "llm_call"]


def crew_for(provider, tools=()):
    model = LLM(model="openai/gpt-4o-mini", base_url=provider.url + "/v1", api_key="k", temperature=0)
    agent = Agent(role="Analyst", goal="answer", backstory="careful", llm=model, tools=list(tools), allow_delegation=False, verbose=False)
    task = Task(description="Say hello", expected_output="a greeting", agent=agent)
    return Crew(agents=[agent], tasks=[task], verbose=False)


def test_crew_kickoff_inside_trace_agent_is_one_run_with_the_model_call(provider, ingest, client):
    provider.queue(text("Thought: I now know the final answer\nFinal Answer: hello", 40, 12))
    uncoil.init(client=client)

    @uncoil.trace_agent(client=client, name="crew-run", session_id="crew-s")
    def go():
        return crew_for(provider).kickoff()

    go()
    assert client.flush(10) and not ingest.rejected and not client.problems
    spans = ingest.single_run()
    ingest.check_tree(spans)
    calls = llm(spans)
    assert calls and sum(c["inputTokens"] for c in calls) == 40
    assert {s.get("sessionId") for s in spans} == {"crew-s"}


def test_failed_model_call_is_recorded_when_the_crew_raises(provider, ingest, client):
    from mock_provider import fail
    provider.queue(*[fail(400, "bad request body")] * 6)
    uncoil.init(client=client)
    with pytest.raises(Exception):
        with uncoil.span("crew-run", type="agent", client=client, root=True):
            crew_for(provider).kickoff()
    assert client.flush(10) and not ingest.rejected
    assert any("bad request body" in (s.get("errorMessage") or "") for s in ingest.received)
