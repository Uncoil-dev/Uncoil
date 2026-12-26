import importlib
import sys
import types
import uuid

import pytest

import uncoil
from test_steps import Recorder


@pytest.fixture(autouse=True)
def off():
    yield
    uncoil.uninit()


@pytest.fixture
def module(monkeypatch):
    """Import uncoil.langgraph against a minimal stand-in for langchain_core."""
    core, callbacks = types.ModuleType("langchain_core"), types.ModuleType("langchain_core.callbacks")
    callbacks.BaseCallbackHandler = type("BaseCallbackHandler", (), {})
    core.callbacks = callbacks
    monkeypatch.setitem(sys.modules, "langchain_core", core)
    monkeypatch.setitem(sys.modules, "langchain_core.callbacks", callbacks)
    monkeypatch.delitem(sys.modules, "uncoil.langgraph", raising=False)
    loaded = importlib.import_module("uncoil.langgraph")
    yield loaded
    sys.modules.pop("uncoil.langgraph", None)


def spans(recorder, kind):
    return [s for s in recorder.sent if s["spanType"] == kind]


def test_missing_optional_dependency_raises_helpful_error(monkeypatch):
    monkeypatch.setitem(sys.modules, "langchain_core", None)
    monkeypatch.setitem(sys.modules, "langchain_core.callbacks", None)
    monkeypatch.delitem(sys.modules, "uncoil.langgraph", raising=False)
    with pytest.raises(ImportError, match=r"uncoil-sdk\[langgraph\]"):
        importlib.import_module("uncoil.langgraph")


def test_chain_with_nested_tool_and_llm_links_parents(module):
    recorder = Recorder()
    handler = module.UncoilCallbackHandler(client=recorder)
    graph, tool, llm = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    handler.on_chain_start({"name": "ignored"}, {"q": "hi"}, run_id=graph, name="my-graph")
    handler.on_tool_start({"name": "search"}, "query", run_id=tool, parent_run_id=graph)
    handler.on_tool_end("result", run_id=tool)
    handler.on_llm_start({}, ["prompt"], run_id=llm, parent_run_id=graph, invocation_params={"model": "m-1"})
    handler.on_llm_new_token("x", run_id=llm)
    handler.on_llm_end(
        {"generations": [[{"message": {"usage_metadata": {"input_tokens": 7, "output_tokens": 2}}}]]}, run_id=llm
    )
    handler.on_chain_end({"a": 1}, run_id=graph)

    tool_span, = spans(recorder, "tool_call")
    llm_span, = spans(recorder, "llm_call")
    root, = spans(recorder, "run_end")
    assert tool_span["toolName"] == "search" and tool_span["output"] == "result"
    assert (llm_span["modelId"], llm_span["inputTokens"], llm_span["outputTokens"]) == ("m-1", 7, 2)
    assert "ttftMs" in llm_span
    assert root["toolName"] == "my-graph" and root["output"] == "{\"a\": 1}"
    assert tool_span["parentSpanId"] == llm_span["parentSpanId"] == root["spanId"] == str(graph)
    assert {s["runId"] for s in recorder.sent} == {str(graph)}
    assert handler.runs == {}


def test_error_callbacks_record_error_and_clear_state(module):
    recorder = Recorder()
    handler = module.UncoilCallbackHandler(client=recorder)
    run = uuid.uuid4()
    handler.on_tool_start({}, "in", run_id=run)
    assert run in handler.runs
    handler.on_tool_error(ValueError("boom"), run_id=run)
    span, = recorder.sent
    assert span["errorType"] == "ValueError" and span["errorMessage"] == "boom"
    assert span["toolName"] == "tool" and handler.runs == {}


def test_tool_message_output_records_its_content(module):
    class ToolMessage:
        def __init__(self, content, name, tool_call_id): self.content, self.name, self.tool_call_id = content, name, tool_call_id
    recorder = Recorder()
    handler = module.UncoilCallbackHandler(client=recorder)
    run = uuid.uuid4()
    handler.on_tool_start({}, "q", run_id=run, name="search")
    handler.on_tool_end(ToolMessage("42 results", "search", "call_1"), run_id=run)
    span, = recorder.sent
    assert span["output"] == "42 results"


def test_nested_llm_error_with_empty_message_keeps_parent_and_names_the_error(module):
    recorder = Recorder()
    handler = module.UncoilCallbackHandler(client=recorder)
    graph, node, llm = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    handler.on_chain_start({}, {}, run_id=graph, name="g")
    handler.on_chain_start({}, {}, run_id=node, parent_run_id=graph, name="node")
    handler.on_llm_start({}, ["p"], run_id=llm, parent_run_id=node)
    handler.on_llm_error(TimeoutError(), run_id=llm)
    handler.on_chain_error(TimeoutError(), run_id=node)
    handler.on_chain_error(TimeoutError(), run_id=graph)

    llm_span, = spans(recorder, "llm_call")
    node_span, = spans(recorder, "agent")
    root, = spans(recorder, "error")
    assert llm_span["parentSpanId"] == node_span["spanId"] == str(node)
    assert node_span["parentSpanId"] == root["spanId"] == str(graph)
    assert llm_span["errorType"] == "TimeoutError" and llm_span["errorMessage"] == "TimeoutError"
    assert handler.runs == {}


def test_tool_span_records_structured_arguments_when_langchain_provides_them(module):
    recorder = Recorder()
    handler = module.UncoilCallbackHandler(client=recorder)
    run = uuid.uuid4()
    handler.on_tool_start({"name": "search"}, "{'query': 'refunds'}", run_id=run, inputs={"query": "refunds"})
    handler.on_tool_end("ok", run_id=run)
    assert recorder.sent[0]["input"] == '{"query": "refunds"}'


def test_duplicate_start_and_unknown_end_are_ignored(module):
    recorder = Recorder()
    handler = module.UncoilCallbackHandler(client=recorder)
    run = uuid.uuid4()
    handler.on_chain_start({}, {}, run_id=run)
    handler.on_chain_start({}, {}, run_id=run)
    assert len(handler.runs) == 1
    handler.on_chain_end({}, run_id=uuid.uuid4())
    assert recorder.sent == []


def test_disabled_handler_records_nothing(module):
    recorder = Recorder()
    handler = module.UncoilCallbackHandler(client=recorder)
    handler.enabled = False
    handler.on_chain_start({}, {}, run_id=uuid.uuid4())
    assert handler.runs == {} and recorder.sent == []


def test_capture_input_option_redacts_input(module):
    recorder = Recorder()
    handler = module.UncoilCallbackHandler(client=recorder, capture_input=False)
    run = uuid.uuid4()
    handler.on_tool_start({}, "secret", run_id=run)
    handler.on_tool_end("ok", run_id=run)
    assert recorder.sent[0]["input"] == "[not captured]"


def test_real_graph_interrupt_ends_the_run_as_paused_not_failed():
    from typing import TypedDict

    from langgraph.checkpoint.memory import InMemorySaver
    from langgraph.graph import END, START, StateGraph
    from langgraph.types import interrupt

    sys.modules.pop("uncoil.langgraph", None)
    from uncoil.langgraph import UncoilCallbackHandler

    class State(TypedDict):
        answer: str

    graph = StateGraph(State)
    graph.add_node("ask", lambda state: {"answer": interrupt("approve?")})
    graph.add_edge(START, "ask")
    graph.add_edge("ask", END)
    recorder = Recorder()
    config = {"callbacks": [UncoilCallbackHandler(client=recorder)], "configurable": {"thread_id": "t1"}}
    graph.compile(checkpointer=InMemorySaver()).invoke({"answer": ""}, config=config)

    assert spans(recorder, "error") == [] and all("errorType" not in s for s in recorder.sent)
    root, = spans(recorder, "run_end")
    node, = spans(recorder, "agent")
    assert root["metadata"]["interrupted"] is True and node["metadata"]["interrupted"] is True



def test_real_retriever_run_emits_one_retrieval_span():
    from langchain_core.documents import Document
    from langchain_core.retrievers import BaseRetriever

    sys.modules.pop("uncoil.langgraph", None)
    from uncoil.langgraph import UncoilCallbackHandler

    class Docs(BaseRetriever):
        def _get_relevant_documents(self, query, *, run_manager):
            return [Document(page_content=f"about {query}")]

    recorder = Recorder()
    with uncoil.span("agent", type="agent", client=recorder):
        Docs().invoke("refunds", config={"callbacks": [UncoilCallbackHandler(client=recorder)]})

    retrieval, = spans(recorder, "retrieval")
    assert retrieval["toolName"] == "Docs"
    assert "refunds" in retrieval["input"] and "about refunds" in retrieval["output"]
    assert retrieval["parentSpanId"] == spans(recorder, "run_end")[0]["spanId"]


def test_interrupt_raised_inside_a_tool_pauses_the_step_instead_of_failing(module):
    class GraphInterrupt(Exception):
        pass

    recorder = Recorder()
    handler = module.UncoilCallbackHandler(client=recorder)
    chain, tool = uuid.uuid4(), uuid.uuid4()
    handler.on_chain_start({}, {}, run_id=chain)
    handler.on_tool_start({"name": "approve"}, "refund", run_id=tool, parent_run_id=chain)
    handler.on_tool_error(GraphInterrupt("approve?"), run_id=tool)
    handler.on_chain_error(GraphInterrupt("approve?"), run_id=chain)

    assert spans(recorder, "error") == [] and all("errorType" not in s for s in recorder.sent)
    assert spans(recorder, "tool_call")[0]["metadata"]["interrupted"] is True


def test_llm_start_finds_model_under_alternate_keys(module):
    recorder = Recorder()
    handler = module.UncoilCallbackHandler(client=recorder)
    graph = uuid.uuid4()
    handler.on_chain_start({}, {}, run_id=graph)
    cases = [
        dict(invocation_params={"model_name": "gpt-4o-mini"}),
        dict(invocation_params={"model_id": "anthropic.claude-3-5-sonnet-20240620-v1:0"}),
        dict(invocation_params={}, metadata={"ls_model_name": "gemini-1.5-pro"}),
    ]
    for extra in cases:
        run = uuid.uuid4()
        handler.on_llm_start({"name": "ChatModel"}, ["p"], run_id=run, parent_run_id=graph, **extra)
        handler.on_llm_end({"generations": [[{"text": "ok"}]]}, run_id=run)
    handler.on_chain_end({}, run_id=graph)

    assert [s["modelId"] for s in spans(recorder, "llm_call")] == [
        "gpt-4o-mini", "anthropic.claude-3-5-sonnet-20240620-v1:0", "gemini-1.5-pro"]


def test_llm_end_records_served_model_and_tolerates_null_message(module):
    recorder = Recorder()
    handler = module.UncoilCallbackHandler(client=recorder)
    graph, first, second = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    handler.on_chain_start({}, {}, run_id=graph)
    handler.on_llm_start({}, ["p"], run_id=first, parent_run_id=graph)
    handler.on_llm_end(
        {"generations": [[{"message": {"response_metadata": {"model_name": "m-2024"}}}]],
         "llm_output": {"token_usage": {"prompt_tokens": 4, "completion_tokens": 1}, "model_name": "m-2024"}},
        run_id=first,
    )
    handler.on_llm_start({}, ["p"], run_id=second, parent_run_id=graph)
    handler.on_llm_end({"generations": [[{"text": "hi", "message": None}]]}, run_id=second)
    handler.on_chain_end({}, run_id=graph)

    served, plain = spans(recorder, "llm_call")
    assert (served["modelId"], served["inputTokens"], served["outputTokens"]) == ("m-2024", 4, 1)
    assert plain["modelId"] == "model" and handler.runs == {}


@pytest.mark.parametrize("raw, full, cache_write", [
    # Claude: input_tokens leaves out cached tokens.
    ({"input_tokens": 8000, "output_tokens": 1000, "cache_read_input_tokens": 4000, "cache_creation_input_tokens": 3000}, 15000, 3000),
    # ChatBedrock: the same, under its own names.
    ({"prompt_tokens": 8000, "completion_tokens": 1000, "cache_read_input_tokens": 4000, "cache_write_input_tokens": 3000}, 15000, 3000),
    # OpenAI: prompt_tokens already holds the cached tokens.
    ({"prompt_tokens": 15000, "completion_tokens": 1000, "prompt_tokens_details": {"cached_tokens": 4000}}, 15000, None),
])
def test_llm_end_counts_cached_tokens_once_and_keeps_the_provider_usage(module, raw, full, cache_write):
    recorder, costs = Recorder(), []
    handler = module.UncoilCallbackHandler(client=recorder, calculate_cost=lambda call: costs.append(call) or 0.01)
    run = uuid.uuid4()
    handler.on_llm_start({}, ["p"], run_id=run)
    message = {"usage_metadata": {"input_tokens": full, "output_tokens": 1000, "input_token_details": {"cache_read": 4000}}}
    handler.on_llm_end({"generations": [[{"message": message}]], "llm_output": {"usage": raw}}, run_id=run)

    span, = recorder.sent
    assert (span["inputTokens"], span["outputTokens"], costs[0]["input_tokens"]) == (full, 1000, full)
    usage = span["metadata"]["usage"]
    assert {key: usage[key] for key in raw} == raw and usage.get("cache_creation_input_tokens") == cache_write


def test_model_calls_count_toward_the_step_limit_and_the_stop_reaches_the_caller(module):
    recorder = Recorder()
    handler = module.UncoilCallbackHandler(client=recorder)
    assert handler.raise_error is False
    started = 0
    with pytest.raises(uncoil.GuardStopError):
        with uncoil.span("planner", type="agent", client=recorder, run_id="run-guard", root=True, guard=uncoil.GuardPolicy(max_steps=2, loop=False)):
            assert handler.raise_error is True
            for _ in range(5):
                run_id = uuid.uuid4()
                handler.on_llm_start({}, ["hi"], run_id=run_id, invocation_params={"model": "m"})
                started += 1
                handler.on_llm_end({"generations": [[{"text": "ok"}]]}, run_id=run_id)
    assert started == 2


def test_ordinary_handler_errors_are_logged_not_raised_inside_a_guarded_run(module, capsys):
    recorder = Recorder()
    handler = module.UncoilCallbackHandler(client=recorder)
    with uncoil.span("planner", type="agent", client=recorder, run_id="run-guard-errors", root=True, guard=uncoil.GuardPolicy(max_steps=5, loop=False)):
        run_id = uuid.uuid4()
        handler.on_llm_start({}, ["hi"], run_id=run_id, invocation_params={"model": "m"})
        handler.on_llm_end({"generations": ["malformed"]}, run_id=run_id)
    assert "on_llm_end failed" in capsys.readouterr().out
