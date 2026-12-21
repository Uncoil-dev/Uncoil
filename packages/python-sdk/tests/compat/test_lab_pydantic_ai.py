"""Pydantic AI over the wire (OpenAI and Anthropic providers) against the mock provider, traced by uncoil.init()."""
import asyncio

import pytest

import uncoil
from mock_provider import fail, text, tool

pydantic_ai = pytest.importorskip("pydantic_ai")
from pydantic import BaseModel
from pydantic_ai import Agent
from pydantic_ai.models.openai import OpenAIChatModel
from pydantic_ai.providers.openai import OpenAIProvider


def model(provider):
    import openai
    return OpenAIChatModel("mock-1", provider=OpenAIProvider(openai_client=openai.AsyncOpenAI(base_url=provider.url + "/v1", api_key="k", max_retries=0)))


def llm(spans):
    return [s for s in spans if s["spanType"] == "llm_call"]


def test_tool_loop_inside_trace_agent_is_one_run_with_two_model_calls(provider, ingest, client):
    provider.queue(tool("get_weather", {"city": "Oslo"}, "call_1", 30, 8), text("4C in Oslo", 50, 5))
    uncoil.init(client=client)
    agent = Agent(model(provider))

    @agent.tool_plain
    def get_weather(city: str) -> str:
        with uncoil.span("get_weather", type="tool", input={"city": city}, client=client) as step:
            step.set_output("4C")
        return "4C"

    @uncoil.trace_agent(client=client, name="weather-agent", session_id="s-1")
    def go():
        return agent.run_sync("weather in Oslo?").output

    assert go() == "4C in Oslo"
    assert client.flush(10) and not ingest.rejected and not client.problems
    spans = ingest.single_run()
    ingest.check_tree(spans)
    assert sorted(s["inputTokens"] for s in llm(spans)) == [30, 50]
    assert {s.get("sessionId") for s in spans} == {"s-1"}


def test_streamed_text_run_reports_usage(provider, ingest, client):
    provider.queue(text("alpha beta gamma", 14, 4))
    uncoil.init(client=client)
    agent = Agent(model(provider))

    async def go():
        with uncoil.span("run", type="agent", client=client, root=True):
            async with agent.run_stream("go") as result:
                return [piece async for piece in result.stream_text(debounce_by=None)]

    asyncio.run(go())
    assert client.flush(10) and not ingest.rejected
    calls = llm(ingest.single_run())
    assert len(calls) == 1 and (calls[0]["outputTokens"]) == 4


def test_structured_output_run_records_the_call(provider, ingest, client):
    class City(BaseModel):
        name: str
        population: int

    provider.queue(tool("final_result", {"name": "Oslo", "population": 700000}, "call_f", 22, 9))
    uncoil.init(client=client)
    agent = Agent(model(provider), output_type=City)
    with uncoil.span("run", type="agent", client=client, root=True):
        result = agent.run_sync("largest city in Norway?")
    assert result.output.name == "Oslo"
    assert client.flush(10) and not ingest.rejected
    call, = llm(ingest.single_run())
    assert (call["inputTokens"], call["outputTokens"]) == (22, 9) and "final_result" in call["output"]


def test_provider_failure_is_recorded_and_raised(provider, ingest, client):
    provider.queue(fail(400, "prompt too long"))
    uncoil.init(client=client)
    agent = Agent(model(provider))
    with pytest.raises(Exception):
        with uncoil.span("run", type="agent", client=client, root=True):
            agent.run_sync("hi")
    assert client.flush(10) and not ingest.rejected
    assert any("prompt too long" in (s.get("errorMessage") or "") for s in ingest.received)
