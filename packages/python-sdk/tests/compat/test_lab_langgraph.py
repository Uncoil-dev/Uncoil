"""LangGraph with ChatOpenAI / ChatAnthropic over the wire against the mock provider, traced by uncoil.init()."""
import asyncio

import pytest

import uncoil
from mock_provider import fail, text, tool

pytest.importorskip("langgraph")
lc_openai = pytest.importorskip("langchain_openai")
lc_anthropic = pytest.importorskip("langchain_anthropic")

from langchain_core.messages import HumanMessage
from langchain_core.tools import tool as lc_tool
from langgraph.graph import END, START, MessagesState, StateGraph
from langgraph.prebuilt import ToolNode


@lc_tool
def get_weather(city: str) -> str:
    """Weather for a city."""
    return f"4C in {city}"


@lc_tool
def broken(city: str) -> str:
    """Always fails."""
    raise RuntimeError("weather service down")


def build_graph(model, tools):
    bound = model.bind_tools(tools)

    def agent(state: MessagesState):
        return {"messages": [bound.invoke(state["messages"])]}

    def route(state: MessagesState):
        return "tools" if state["messages"][-1].tool_calls else END

    graph = StateGraph(MessagesState)
    graph.add_node("agent", agent)
    graph.add_node("tools", ToolNode(tools))
    graph.add_edge(START, "agent")
    graph.add_conditional_edges("agent", route)
    graph.add_edge("tools", "agent")
    return graph.compile()


def openai_model(provider, **kw):
    return lc_openai.ChatOpenAI(model="mock-1", base_url=provider.url + "/v1", api_key="k", max_retries=0, **kw)


def by(spans, kind):
    return [s for s in spans if s["spanType"] == kind]


def test_tool_loop_graph_is_one_run_with_model_calls_and_a_tool_step(provider, ingest, client):
    provider.queue(tool("get_weather", {"city": "Oslo"}, "call_1", 30, 8), text("4C in Oslo", 50, 5))
    uncoil.init(client=client)
    result = build_graph(openai_model(provider), [get_weather]).invoke({"messages": [HumanMessage("weather in Oslo?")]})
    assert result["messages"][-1].content == "4C in Oslo"
    assert client.flush(10) and not ingest.rejected and not client.problems
    spans = ingest.single_run()
    ingest.check_tree(spans)
    llms = sorted(by(spans, "llm_call"), key=lambda s: s["createdAt"])
    assert [s["inputTokens"] for s in llms] == [30, 50] and [s["outputTokens"] for s in llms] == [8, 5]
    tools = [s for s in by(spans, "tool_call") if s["toolName"] == "get_weather"]
    assert len(tools) == 1 and "Oslo" in str(tools[0]["input"]) and "4C" in str(tools[0]["output"])
    assert len([s for s in spans if not s.get("parentSpanId")]) == 1


def test_provider_call_is_recorded_once_not_by_both_langchain_and_the_openai_patch(provider, ingest, client):
    provider.queue(text("hi", 9, 2))
    uncoil.init(client=client)
    openai_model(provider).invoke("hello")
    assert client.flush(10)
    # One model call is one run: no second root, and tokens are counted once.
    assert len(ingest.runs()) == 1
    assert sum(s.get("inputTokens") or 0 for s in ingest.received) == 9


def test_anthropic_chat_model_called_directly_is_one_run_with_usage(provider, ingest, client):
    provider.queue(text("hello", 18, 3))
    uncoil.init(client=client)
    lc_anthropic.ChatAnthropic(model="mock-claude", base_url=provider.url, api_key="k", max_retries=0).invoke("hi")
    assert client.flush(10)
    assert len(ingest.runs()) == 1
    assert sum(s.get("inputTokens") or 0 for s in ingest.received) == 18


def test_tool_calls_the_model_asked_for_are_in_the_recorded_output(provider, ingest, client):
    client.capture_all_text = True
    provider.queue(tool("get_weather", {"city": "Oslo"}, "call_1", 30, 8), text("4C", 50, 5))
    uncoil.init(client=client)
    build_graph(openai_model(provider), [get_weather]).invoke({"messages": [HumanMessage("weather?")]})
    assert client.flush(10)
    first = sorted(by(ingest.received, "llm_call"), key=lambda s: s["createdAt"])[0]
    assert "get_weather" in first["output"] and "Oslo" in first["output"]


def test_streaming_graph_run_reports_usage_once(provider, ingest, client):
    provider.queue(text("one two three", 14, 3))
    uncoil.init(client=client)
    model = openai_model(provider, streaming=True, stream_usage=True)
    pieces = [chunk.content for chunk in model.stream("go")]
    assert "".join(pieces).strip() == "one two three"
    assert client.flush(10) and not ingest.rejected
    call, = ingest.received
    assert (call["inputTokens"], call["outputTokens"]) == (14, 3)


def test_tool_exception_fails_the_tool_step_and_the_run_is_marked_failed(provider, ingest, client):
    provider.queue(tool("broken", {"city": "Oslo"}, "call_b"))
    uncoil.init(client=client)
    graph = build_graph(openai_model(provider), [broken])
    try:
        out = graph.invoke({"messages": [HumanMessage("go")]})
    except Exception:
        out = None
    assert client.flush(10) and not ingest.rejected
    spans = ingest.single_run()
    assert any("weather service down" in (s.get("errorMessage") or "") for s in spans), [s.get("errorMessage") for s in spans]


def test_provider_error_inside_a_node_marks_the_model_step_failed(provider, ingest, client):
    provider.queue(fail(400, "context too long"))
    uncoil.init(client=client)
    graph = build_graph(openai_model(provider), [get_weather])
    with pytest.raises(Exception):
        graph.invoke({"messages": [HumanMessage("go")]})
    assert client.flush(10) and not ingest.rejected
    spans = ingest.single_run()
    assert any("context too long" in (s.get("errorMessage") or "") for s in spans)


def test_async_graph_runs_stay_separate(provider, ingest, client):
    provider.queue(*[text(f"a{i}", 10, 2) for i in range(4)])
    uncoil.init(client=client)
    graph = build_graph(openai_model(provider), [get_weather])

    async def main():
        await asyncio.gather(*(graph.ainvoke({"messages": [HumanMessage(f"q{i}")]}) for i in range(4)))

    asyncio.run(main())
    assert client.flush(10) and not ingest.rejected
    runs = ingest.runs()
    assert len(runs) == 4
    for spans in runs.values():
        ingest.check_tree(spans)
        assert len(by(spans, "llm_call")) == 1


def test_anthropic_chat_model_in_a_graph_reports_usage(provider, ingest, client):
    provider.queue(text("hello", 18, 3))
    uncoil.init(client=client)
    model = lc_anthropic.ChatAnthropic(model="mock-claude", base_url=provider.url, api_key="k", max_retries=0)
    build_graph(model, [get_weather]).invoke({"messages": [HumanMessage("hi")]})
    assert client.flush(10) and not ingest.rejected
    call, = by(ingest.received, "llm_call")
    assert (call["inputTokens"], call["outputTokens"]) == (18, 3)


CLAUDE_CACHE = {"cache_read_input_tokens": 4000, "cache_creation_input_tokens": 3000}
CLAUDE_CACHE_BY_LIFETIME = {**CLAUDE_CACHE, "cache_creation": {"ephemeral_5m_input_tokens": 2000, "ephemeral_1h_input_tokens": 1000}}


@pytest.mark.parametrize("cache", [CLAUDE_CACHE, CLAUDE_CACHE_BY_LIFETIME])
@pytest.mark.parametrize("stream", [False, True])
def test_claude_cached_tokens_are_counted_once_in_the_input(provider, ingest, client, cache, stream):
    provider.queue({**text("hello", 8000, 1000), "usage": cache})
    uncoil.init(client=client)
    model = lc_anthropic.ChatAnthropic(model="mock-claude", base_url=provider.url, api_key="k", max_retries=0)
    list(model.stream("hi")) if stream else model.invoke("hi")
    assert client.flush(10) and not ingest.rejected
    call, = ingest.received
    assert (call["inputTokens"], call["outputTokens"]) == (15000, 1000)


def test_run_inside_trace_agent_nests_under_the_agent_and_carries_the_session(provider, ingest, client):
    provider.queue(text("done", 9, 2))
    uncoil.init(client=client)
    graph = build_graph(openai_model(provider), [get_weather])

    @uncoil.trace_agent(client=client, name="outer", session_id="sess-1", end_user_id="user-1")
    def go():
        return graph.invoke({"messages": [HumanMessage("hi")]})

    go()
    assert client.flush(10) and not ingest.rejected
    spans = ingest.single_run()
    ingest.check_tree(spans)
    assert len([s for s in spans if not s.get("parentSpanId")]) == 1
    assert {s.get("sessionId") for s in spans} == {"sess-1"} and {s.get("endUserId") for s in spans} == {"user-1"}
