"""OpenAI Agents SDK: real Runner against the mock provider, traced by uncoil.openai_agents_processor()."""
import asyncio
import json

import pytest

import uncoil
from mock_provider import text, tool

agents = pytest.importorskip("agents")
from agents import Agent, Runner, function_tool, set_default_openai_client, set_default_openai_api, set_tracing_disabled, ModelSettings
from agents.tracing import set_trace_processors
import openai


@pytest.fixture(autouse=True)
def all_text(monkeypatch):
    """These tests look at text that is only sent with this setting on. test_all_text.py covers the default."""
    monkeypatch.setenv("UNCOIL_CAPTURE_ALL_TEXT", "true")


@pytest.fixture
def sdk(provider, ingest, client):
    set_default_openai_client(openai.AsyncOpenAI(base_url=provider.url + "/v1", api_key="k", max_retries=0), use_for_tracing=False)
    set_default_openai_api("chat_completions")
    set_tracing_disabled(False)
    set_trace_processors([uncoil.openai_agents_processor(client=client)])
    yield provider, ingest, client
    set_trace_processors([])


def by(spans, kind):
    return [s for s in spans if s["spanType"] == kind]


def run(coro):
    return asyncio.run(coro)


def test_tool_loop_produces_one_run_with_model_and_tool_steps(sdk):
    provider, ingest, client = sdk
    provider.queue(tool("get_weather", {"city": "Oslo"}, "call_1", 30, 8), text("It is 4C in Oslo.", 50, 7))

    @function_tool
    def get_weather(city: str) -> str:
        return f"4C in {city}"

    agent = Agent(name="weather", instructions="be brief", tools=[get_weather], model="mock-1")
    result = run(Runner.run(agent, "weather in Oslo?"))
    assert "4C" in result.final_output
    assert client.flush(10) and not ingest.rejected and not client.problems
    spans = ingest.single_run()
    ingest.check_tree(spans)
    assert [s["inputTokens"] for s in sorted(by(spans, "llm_call"), key=lambda s: s["createdAt"])] == [30, 50]
    tools = [s for s in by(spans, "tool_call") if s["toolName"] == "get_weather"]
    assert len(tools) == 1 and "Oslo" in tools[0]["input"] and "4C" in tools[0]["output"]
    assert len(by(spans, "run_end")) == 1


def test_handoff_to_a_second_agent_stays_in_the_same_run(sdk):
    provider, ingest, client = sdk
    provider.queue(tool("transfer_to_billing", {}, "call_h", 20, 4), text("Refund issued.", 30, 5))
    billing = Agent(name="billing", instructions="refund", model="mock-1")
    triage = Agent(name="triage", instructions="route", handoffs=[billing], model="mock-1")
    result = run(Runner.run(triage, "refund me"))
    assert result.final_output == "Refund issued."
    assert client.flush(10) and not ingest.rejected
    spans = ingest.single_run()
    ingest.check_tree(spans)
    names = {s.get("toolName") for s in spans}
    assert {"triage", "billing"} <= names or any("billing" in (n or "") for n in names)
    assert any((s.get("toolName") or "").startswith("handoff") for s in spans)
    assert len(by(spans, "llm_call")) == 2


def test_failing_tool_is_recorded_as_a_failed_step(sdk):
    provider, ingest, client = sdk
    provider.queue(tool("charge", {"amount": 5}, "call_c"), text("sorry, could not charge", 20, 5))

    @function_tool(failure_error_function=None)
    def charge(amount: int) -> str:
        raise RuntimeError("card declined")

    agent = Agent(name="payer", instructions="x", tools=[charge], model="mock-1")
    with pytest.raises(Exception):
        run(Runner.run(agent, "pay"))
    assert client.flush(10) and not ingest.rejected
    spans = ingest.single_run()
    failed = [s for s in spans if s.get("errorType")]
    assert any("card declined" in (s.get("errorMessage") or "") for s in failed)
    assert by(spans, "run_end") or any(s["spanType"] == "error" for s in spans)


def test_structured_output_agent_records_the_final_object(sdk):
    provider, ingest, client = sdk
    from pydantic import BaseModel

    class Verdict(BaseModel):
        approved: bool
        reason: str

    provider.queue(text(json.dumps({"approved": True, "reason": "ok"}), 22, 9))
    agent = Agent(name="judge", instructions="x", output_type=Verdict, model="mock-1")
    result = run(Runner.run(agent, "check"))
    assert result.final_output.approved is True
    assert client.flush(10) and not ingest.rejected
    call, = by(ingest.single_run(), "llm_call")
    assert (call["inputTokens"], call["outputTokens"]) == (22, 9)


def test_streamed_run_is_captured_with_usage(sdk):
    provider, ingest, client = sdk
    provider.queue(text("hello from the stream", 17, 5))
    # The Agents SDK asks the provider for streamed usage only when include_usage is set.
    stream_settings = ModelSettings(include_usage=True)
    agent = Agent(name="streamer", instructions="x", model="mock-1", model_settings=stream_settings)

    async def go():
        streamed = Runner.run_streamed(agent, "hi")
        async for _ in streamed.stream_events():
            pass
        return streamed.final_output

    assert run(go()) == "hello from the stream"
    assert client.flush(10) and not ingest.rejected
    spans = ingest.single_run()
    call, = by(spans, "llm_call")
    assert call["inputTokens"] == 17 and call["outputTokens"] == 5


def test_two_concurrent_runs_never_mix_their_steps(sdk):
    provider, ingest, client = sdk
    provider.queue(*[text(f"answer {i}", 10, 2) for i in range(6)])
    agent = Agent(name="pair", instructions="x", model="mock-1")

    async def go():
        await asyncio.gather(*(Runner.run(agent, f"q{i}") for i in range(6)))

    run(go())
    assert client.flush(10) and not ingest.rejected
    runs = ingest.runs()
    assert len(runs) == 6
    for spans in runs.values():
        ingest.check_tree(spans)
        assert len(by(spans, "llm_call")) == 1


def test_session_and_user_ids_from_trace_metadata_reach_the_run(sdk):
    provider, ingest, client = sdk
    provider.queue(text("hi", 5, 1))
    from agents import trace
    agent = Agent(name="sess", instructions="x", model="mock-1")

    async def go():
        with trace("chat", group_id="session-42", metadata={"end_user_id": "u-7"}):
            await Runner.run(agent, "hello")

    run(go())
    assert client.flush(10)
    root = next(s for s in ingest.single_run() if not s.get("parentSpanId"))
    assert root.get("sessionId") == "session-42"


def test_provider_error_surfaces_and_the_run_still_ends(sdk):
    provider, ingest, client = sdk
    from mock_provider import fail
    provider.queue(fail(500, "upstream exploded"))
    agent = Agent(name="boom", instructions="x", model="mock-1")
    with pytest.raises(Exception):
        run(Runner.run(agent, "hi"))
    assert client.flush(10) and not ingest.rejected
    spans = ingest.single_run()
    assert any("upstream exploded" in (s.get("errorMessage") or "") or s.get("errorType") for s in spans)


def looping(provider):
    """An agent that calls its tool until the turn limit stops it."""
    provider.queue(*[tool("again", {}, f"call_{i}", 5, 1) for i in range(2)])

    @function_tool
    def again() -> str:
        return "more"

    return Agent(name="loop", instructions="x", tools=[again], model="mock-1")


async def read(agent, stop=False, **options):
    streamed = Runner.run_streamed(agent, "go", **options)
    async for _ in streamed.stream_events():
        if stop:
            streamed.cancel()
            break
    await asyncio.sleep(0.05)
    return streamed.final_output


def root_of(ingest, client):
    assert client.flush(10) and not ingest.rejected
    return next(s for s in ingest.single_run() if not s.get("parentSpanId"))


@pytest.mark.parametrize("streamed", [True, False])
def test_the_turn_limit_fails_the_run(sdk, streamed):
    provider, ingest, client = sdk
    agent = looping(provider)
    with pytest.raises(agents.MaxTurnsExceeded):
        run(read(agent, max_turns=2) if streamed else Runner.run(agent, "go", max_turns=2))
    root = root_of(ingest, client)
    assert root["spanType"] == "error" and root["errorType"] == "MaxTurnsExceeded"


@pytest.mark.parametrize("streamed", [True, False])
def test_a_turn_limit_answered_by_a_handler_is_a_finished_run(sdk, streamed):
    provider, ingest, client = sdk
    options = dict(max_turns=2, error_handlers={"max_turns": lambda _: agents.RunErrorHandlerResult(final_output="out of steps", include_in_history=False)})
    agent = looping(provider)
    if streamed:
        assert run(read(agent, **options)) == "out of steps"
    else:
        assert run(Runner.run(agent, "go", **options)).final_output == "out of steps"
    assert root_of(ingest, client)["spanType"] == "run_end"


def test_a_streamed_run_its_reader_cancels_is_finished_and_cancelled(sdk):
    provider, ingest, client = sdk
    provider.queue(text("hello", 5, 1))
    run(read(Agent(name="chat", instructions="x", model="mock-1"), stop=True))
    root = root_of(ingest, client)
    assert root["spanType"] == "run_end" and root["metadata"]["cancelled"] is True


@pytest.mark.parametrize("streamed", [True, False])
def test_a_crashed_run_is_failed_without_private_text_when_that_is_off(sdk, streamed):
    provider, ingest, client = sdk
    from mock_provider import fail
    provider.queue(fail(500, "SECRET prompt"))
    agent = Agent(name="boom", instructions="x", model="mock-1")
    config = agents.RunConfig(trace_include_sensitive_data=False)
    with pytest.raises(Exception):
        run(read(agent, run_config=config) if streamed else Runner.run(agent, "hi", run_config=config))
    root = root_of(ingest, client)
    assert root["spanType"] == "error" and "SECRET" not in json.dumps(ingest.single_run())


@pytest.mark.parametrize("streamed", [True, False])
def test_a_guardrail_that_breaks_fails_the_run(sdk, streamed):
    provider, ingest, client = sdk
    provider.queue(text("hello", 5, 1))

    async def moderation(context, agent, given):
        raise ValueError("database down")

    agent = Agent(name="chat", instructions="x", model="mock-1", input_guardrails=[agents.InputGuardrail(guardrail_function=moderation)])
    with pytest.raises(ValueError):
        run(read(agent) if streamed else Runner.run(agent, "hi"))
    root = root_of(ingest, client)
    assert root["spanType"] == "error" and root["errorType"] == "ValueError"
