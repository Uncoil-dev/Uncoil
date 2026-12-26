"""An update must not start sending text that 0.8.1 did not send. Every case here is something 0.8.1 left out."""
import asyncio
import json
from types import SimpleNamespace

import httpx2 as httpx
import pytest
from anthropic import Anthropic
from openai import BadRequestError, OpenAI

import uncoil
from test_integrations import CHAT, MESSAGE, transport

KEY = "uncoil_sk_live_eu_test"
SECRET = "zebra-secret-text"
ASK = [{"role": "user", "content": SECRET}]
CLAUDE = dict(MESSAGE, content=[{"type": "text", "text": SECRET}])


class Recorder(uncoil.UncoilClient):
    def __init__(self, **options):
        super().__init__(api_key=KEY, **options)
        self.sent = []

    def _send_span(self, span):
        self.sent.append(span)


def openai():
    answer = json.loads(json.dumps(CHAT))
    answer["choices"][0]["message"]["content"] = SECRET
    return OpenAI(api_key="test", http_client=httpx.Client(transport=transport(answer)))


def anthropic():
    return Anthropic(api_key="test", http_client=httpx.Client(transport=transport(CLAUDE)))


def in_a_graph_node(recorder):
    from langgraph.graph import END, START, StateGraph
    def answer(state):
        openai().chat.completions.create(model="m", messages=ASK)
        return {"a": "done"}
    graph = StateGraph(dict)
    graph.add_node("answer", answer)
    graph.add_edge(START, "answer")
    graph.add_edge("answer", END)
    uncoil.init(client=recorder)
    try: graph.compile().invoke({"q": "hi"})
    finally: uncoil.uninit()


def parse_seen_by_init(recorder):
    uncoil.init(client=recorder)
    try: anthropic().messages.parse(model="m", max_tokens=5, messages=ASK)
    finally: uncoil.uninit()


def tool_runner(recorder):
    uncoil.wrap_anthropic(anthropic(), client=recorder).beta.messages.tool_runner(model="m", max_tokens=5, messages=ASK, tools=[]).until_done()


def copied_client(recorder):
    uncoil.wrap_openai(openai(), client=recorder).with_options(max_retries=0).chat.completions.create(model="m", messages=ASK)


@pytest.mark.parametrize("call", [in_a_graph_node, parse_seen_by_init, tool_runner, copied_client])
def test_a_newly_recorded_model_call_has_its_numbers_but_no_text(call):
    recorder = Recorder()
    call(recorder)
    step = next(s for s in recorder.sent if s["spanType"] == "llm_call")
    assert step["inputTokens"] and step["outputTokens"] and step["metadata"]["contentRecorded"] is False
    assert SECRET not in json.dumps(recorder.sent)

    everything = Recorder(capture_all_text=True)
    call(everything)
    step = next(s for s in everything.sent if s["spanType"] == "llm_call")
    assert SECRET in step["input"] and SECRET in step["output"]


def test_the_text_of_calls_that_were_always_recorded_is_still_sent():
    recorder = Recorder()
    uncoil.wrap_openai(openai(), client=recorder).chat.completions.create(model="m", messages=ASK)
    uncoil.trace_agent(client=recorder)(lambda: SECRET)()
    model, *_, agent = recorder.sent
    assert SECRET in model["input"] and SECRET in model["output"] and SECRET in agent["output"]


def test_an_agents_arguments_and_streamed_text_are_not_sent(monkeypatch):
    def run():
        recorder = Recorder()

        @uncoil.trace_agent(client=recorder, name="bot")
        def bot(question, **more):
            yield SECRET
            yield SECRET
        assert list(bot(SECRET, key=SECRET)) == [SECRET, SECRET]
        return recorder.sent

    (root,) = run()
    assert root["spanType"] == "run_end" and root["output"] == "[stream, 2 parts]"
    assert SECRET not in json.dumps(root)
    monkeypatch.setenv("UNCOIL_CAPTURE_ALL_TEXT", "true")
    (root,) = run()
    assert SECRET in root["input"] and SECRET in root["output"]


@pytest.mark.parametrize("on", [False, True])
def test_openai_agents_prompts_tool_inputs_causes_and_ids(on):
    tracing = pytest.importorskip("agents.tracing")
    recorder = Recorder(capture_all_text=on)
    tracing.set_trace_processors([uncoil.openai_agents_processor(client=recorder)])
    try:
        with tracing.trace("support", group_id=SECRET, metadata={"user_id": SECRET}):
            with tracing.generation_span(model="m") as span:
                span.span_data.input = ASK
                span.span_data.usage = {"input_tokens": 12, "output_tokens": 4}
            with tracing.function_span("lookup") as span:
                span.span_data.input = SECRET
                span.set_error({"message": "Error running tool", "data": {"error": SECRET}})
    finally:
        tracing.set_trace_processors([])
    model = next(s for s in recorder.sent if s["spanType"] == "llm_call")
    assert (model["inputTokens"], model["outputTokens"]) == (12, 4)
    tool = next(s for s in recorder.sent if s.get("toolName") == "lookup")
    assert "Error running tool" in tool["errorMessage"]
    if not on:
        assert SECRET not in json.dumps(recorder.sent)
        return
    assert SECRET in model["input"] and SECRET in tool["input"] and SECRET in tool["errorMessage"]
    assert model["sessionId"] == model["endUserId"] == SECRET


def test_content_capture_off_wins():
    recorder = Recorder(capture_content=False, capture_all_text=True)
    assert recorder.capture_all_text is False


@pytest.mark.parametrize("on", [False, True])
def test_an_agent_that_breaks_while_it_streams_names_the_error(on):
    recorder = Recorder(capture_all_text=on)

    @uncoil.trace_agent(client=recorder)
    def bot():
        yield "a"
        raise ValueError(SECRET)
    with pytest.raises(ValueError): list(bot())
    assert (recorder.sent[0]["errorType"], recorder.sent[0]["errorMessage"]) == ("ValueError", SECRET if on else "ValueError")


def test_streams_that_were_always_recorded_keep_their_text():
    recorder = Recorder()

    @uncoil.observe(type="tool")
    def search():
        yield SECRET

    @uncoil.trace_agent(client=recorder)
    async def bot():
        for item in search(): yield item

    async def read(): return [item async for item in bot()]
    assert asyncio.run(read()) == [SECRET]
    assert [SECRET in step["output"] for step in recorder.sent] == [True, True]


def test_a_stream_left_early_does_not_send_what_it_sent_so_far():
    recorder = Recorder()

    @uncoil.observe(type="tool", client=recorder)
    def search():
        yield SECRET
        yield SECRET
    stream = search()
    next(stream)
    stream.close()
    assert recorder.sent[0]["output"] == "[stream, 1 parts]"


def test_the_guards_receipt_names_the_error_of_a_held_call_without_its_text():
    def refuse(request): return httpx.Response(400, json={"error": {"message": SECRET}})
    client = OpenAI(api_key="test", max_retries=0, http_client=httpx.Client(transport=httpx.MockTransport(refuse)))
    recorder = Recorder()
    wrapped = uncoil.wrap_openai(client, client=recorder).with_options(timeout=5)

    @uncoil.trace_agent(client=recorder, guard=uncoil.GuardPolicy())
    def bot():
        for _ in range(5):
            try: wrapped.chat.completions.create(model="m", messages=ASK)
            except BadRequestError: pass
    with pytest.raises(uncoil.GuardStopError): bot()
    assert next(s for s in recorder.sent if s["toolName"] == "guard_stop")["output"].count("BadRequestError") >= 3
    assert SECRET not in json.dumps(recorder.sent)


def test_the_guards_receipt_names_the_error_of_a_broken_stream_without_its_text():
    recorder = Recorder()

    @uncoil.observe(type="tool", client=recorder)
    def search(q):
        def rows():
            yield 1
            raise ValueError(SECRET)
        return rows()

    @uncoil.trace_agent(client=recorder, guard=uncoil.GuardPolicy())
    def bot():
        for _ in range(5):
            try: list(search("a"))
            except ValueError: pass
    with pytest.raises(uncoil.GuardStopError): bot()
    assert "ValueError" in str(next(s for s in recorder.sent if s["toolName"] == "guard_stop")["output"])
    assert SECRET not in json.dumps(recorder.sent, default=str)


def test_init_and_a_wrapped_client_together_keep_the_text_init_recorded_before():
    recorder = Recorder()
    uncoil.init(client=recorder)
    try:
        copied_client(recorder)
        assert [SECRET in s["input"] for s in recorder.sent if s["spanType"] == "llm_call"] == [True]
        recorder.sent.clear()
        uncoil.wrap_anthropic(anthropic(), client=recorder).messages.parse(model="m", max_tokens=5, messages=ASK)
        assert SECRET not in json.dumps(recorder.sent)
    finally: uncoil.uninit()


def test_a_workflow_sends_its_question_only_with_the_setting_on():
    workflow = pytest.importorskip("llama_index.core.workflow")
    from uncoil.llamaindex import _inputs, _reply
    bound = SimpleNamespace(arguments={"init_state": "state", "start_event": workflow.StartEvent(q=SECRET)})
    assert SECRET not in str(_inputs(bound, False)) and _inputs(bound, True) == {"q": SECRET}
    from llama_index.core.base.llms.types import ChatMessage, ChatResponse
    call = {"id": "1", "type": "function", "function": {"name": "lookup", "arguments": SECRET}}
    reply = ChatResponse(message=ChatMessage(role="assistant", content="", additional_kwargs={"tool_calls": [call]}))
    assert "lookup" in str(_reply(reply, False)) and SECRET not in str(_reply(reply, False)) and SECRET in str(_reply(reply, True))


@pytest.mark.parametrize("on", [False, True])
def test_langchain_replies_name_their_tool_calls(on):
    from langchain_core.language_models.fake_chat_models import FakeMessagesListChatModel
    from langchain_core.messages import AIMessage
    recorder = Recorder(capture_all_text=on)
    message = AIMessage(content="", tool_calls=[{"id": "1", "name": "lookup", "args": {"q": SECRET}}])
    FakeMessagesListChatModel(responses=[message]).invoke("hi", {"callbacks": [uncoil.langgraph_callback(client=recorder)]})
    sent = json.dumps([s["output"] for s in recorder.sent], default=str)
    assert "lookup" in sent and (SECRET in sent) is on


def test_a_client_of_ones_own_without_the_setting_still_works():
    sent = []
    own = SimpleNamespace(ingest=lambda **span: sent.append(span))
    assert uncoil.trace_agent(client=own)(lambda x: x)(SECRET) == SECRET
    assert sent[0]["input"] is None
    assert uncoil.observe(type="tool", client=own)(lambda x: x)(1) == 1
    assert sent[1]["spanType"] == "tool"


def test_a_raw_stream_that_breaks_does_not_send_the_error_text():
    def broken():
        yield b'data: {"id":"c","object":"chat.completion.chunk","created":1,"model":"m","choices":[]}\n\n'
        raise ValueError(SECRET)
    answer = lambda request: httpx.Response(200, headers={"content-type": "text/event-stream"}, content=broken())
    recorder = Recorder()
    client = uncoil.wrap_openai(OpenAI(api_key="test", http_client=httpx.Client(transport=httpx.MockTransport(answer))), client=recorder)
    with pytest.raises(ValueError):
        list(client.chat.completions.with_raw_response.create(model="m", messages=[], stream=True).parse())
    step = next(s for s in recorder.sent if s["spanType"] == "llm_call")
    assert step["errorType"] == "ValueError" and SECRET not in json.dumps(recorder.sent)


@pytest.mark.parametrize("everything", [False, True])
def test_where_an_error_was_raised_is_only_sent_with_all_text_on(everything):
    recorder = Recorder(capture_all_text=everything)

    def broken(*_args):
        raise ValueError("no")

    with pytest.raises(ValueError):
        with uncoil.span("step", client=recorder): broken()
    with pytest.raises(ValueError):
        uncoil.trace_tools({"tool": broken}, client=recorder)["tool"]("x")
    with pytest.raises(Exception):
        recorder.orchestrate(uncoil.RuntimePolicy(max_attempts=1), broken, model="gpt-4o")
    failed = [span for span in recorder.sent if span.get("errorMessage") == "no"]
    assert {'step', 'tool', 'orchestrate'} <= {span.get('toolName') for span in failed} and [("in broken" in span.get("stackTrace", "")) for span in failed].count(everything) == len(failed)
