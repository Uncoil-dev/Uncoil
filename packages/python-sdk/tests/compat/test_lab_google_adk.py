"""Google ADK (Gemini wire format) against the mock provider, traced through uncoil.wrap_google_genai."""
import asyncio

import pytest

import uncoil
from mock_provider import text, tool

adk = pytest.importorskip("google.adk")
from google.adk.agents import LlmAgent
from google.adk.models.google_llm import Gemini
from google.adk.runners import InMemoryRunner
from google.genai import types


def make_runner(provider, client, tools=()):
    model = Gemini(model="gemini-2.0-flash", base_url=provider.url)
    model.api_client = uncoil.wrap_google_genai(model.api_client, client=client)
    agent = LlmAgent(name="helper", model=model, instruction="be brief", tools=list(tools))
    return InMemoryRunner(agent=agent, app_name="lab")


async def ask(runner, prompt, user="u1"):
    session = await runner.session_service.create_session(app_name="lab", user_id=user)
    message = types.Content(role="user", parts=[types.Part(text=prompt)])
    return [event async for event in runner.run_async(user_id=user, session_id=session.id, new_message=message)]


def get_weather(city: str) -> dict:
    """Weather for a city."""
    return {"temp": "4C"}


def test_tool_loop_records_both_model_calls_with_usage_and_the_tool_request(provider, ingest, client, monkeypatch):
    monkeypatch.setenv("GOOGLE_API_KEY", "k")
    provider.queue(tool("get_weather", {"city": "Oslo"}, "c1", 30, 8), text("4C in Oslo", 50, 5))
    runner = make_runner(provider, client, [get_weather])

    async def go():
        with uncoil.span("adk-run", type="agent", client=client, root=True):
            return await ask(runner, "weather in Oslo?")

    events = asyncio.run(go())
    assert any("4C in Oslo" in str(e.content) for e in events if e.content)
    assert client.flush(10) and not ingest.rejected and not client.problems
    spans = ingest.single_run()
    ingest.check_tree(spans)
    calls = sorted((s for s in spans if s["spanType"] == "llm_call"), key=lambda s: s["createdAt"])
    assert [c["inputTokens"] for c in calls] == [30, 50] and [c["outputTokens"] for c in calls] == [8, 5]
    assert "get_weather" in calls[0]["output"] or "get_weather" in str(calls[0]["metadata"])
