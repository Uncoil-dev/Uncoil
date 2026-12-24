import gc
import re
import sys
import httpx2 as httpx
import pytest
from openai import OpenAI, AsyncOpenAI
from anthropic import Anthropic
import uncoil
from test_steps import Recorder
from test_integrations import CHAT, MESSAGE, RESPONSE, transport, llms, streaming_transport, chat_events, message_events


@pytest.fixture(autouse=True)
def all_text(monkeypatch):
    """These tests look at text that is only sent with this setting on. test_all_text.py covers the default."""
    monkeypatch.setenv("UNCOIL_CAPTURE_ALL_TEXT", "true")


@pytest.fixture(autouse=True)
def off():
    yield
    uncoil.uninit()


def test_init_traces_unwrapped_clients():
    recorder = Recorder()
    active = uncoil.init(client=recorder)
    assert "openai" in active and "anthropic" in active
    raw = OpenAI(api_key='test', http_client=httpx.Client(transport=transport(CHAT)))
    assert raw.chat.completions.create(model='test-model', messages=[]).choices[0].message.content == 'hello'
    claude = Anthropic(api_key='test', http_client=httpx.Client(transport=transport(MESSAGE)))
    claude.messages.create(model='test-model', max_tokens=5, messages=[])
    spans = llms(recorder)
    assert [s['inputTokens'] for s in spans] == [8, 8] and [s['outputTokens'] for s in spans] == [3, 3]


@pytest.mark.asyncio
async def test_init_traces_async_clients():
    recorder = Recorder()
    uncoil.init(client=recorder)
    raw = AsyncOpenAI(api_key='test', http_client=httpx.AsyncClient(transport=transport(CHAT)))
    await raw.chat.completions.create(model='test-model', messages=[])
    assert len(llms(recorder)) == 1
    await raw.close()


def test_init_traces_anthropic_stream_helper():
    recorder = Recorder()
    uncoil.init(client=recorder)
    raw = Anthropic(api_key='test', http_client=httpx.Client(transport=streaming_transport(message_events(), True)))
    with raw.messages.stream(model='test-model', messages=[], max_tokens=10) as stream:
        assert ''.join(stream.text_stream) == 'hello'
    assert len(llms(recorder)) == 1 and llms(recorder)[0]['outputTokens'] == 3


def test_wrapped_client_is_not_recorded_twice():
    recorder = Recorder()
    uncoil.init(client=recorder)
    raw = OpenAI(api_key='test', http_client=httpx.Client(transport=transport(CHAT)))
    uncoil.wrap_openai(raw, client=recorder).chat.completions.create(model='test-model', messages=[])
    assert len(llms(recorder)) == 1


def test_provider_error_is_recorded_and_raised():
    recorder = Recorder()
    uncoil.init(client=recorder)
    raw = OpenAI(api_key='test', max_retries=0, http_client=httpx.Client(transport=transport(dict(error=dict(message='bad', type='invalid_request_error')), 400)))
    with pytest.raises(Exception):
        raw.chat.completions.create(model='test-model', messages=[])
    assert llms(recorder)[0]['errorType'] == 'BadRequestError'


def test_uninit_restores_everything():
    recorder = Recorder()
    uncoil.init(client=recorder)
    uncoil.uninit()
    raw = OpenAI(api_key='test', http_client=httpx.Client(transport=transport(CHAT)))
    raw.chat.completions.create(model='test-model', messages=[])
    assert recorder.sent == []


def test_langchain_model_is_recorded_once_and_stops_after_uninit():
    from langchain_core.language_models.fake_chat_models import FakeListChatModel
    recorder = Recorder()
    uncoil.init(client=recorder)
    assert FakeListChatModel(responses=['hi']).invoke('hello').content == 'hi'
    assert len(recorder.sent) == 1 and recorder.sent[0]['modelId'] == 'FakeListChatModel'
    uncoil.uninit()
    FakeListChatModel(responses=['hi']).invoke('hello')
    assert len(recorder.sent) == 1


def test_init_reads_usage_from_raw_responses():
    # CrewAI and other libraries call `with_raw_response.create`; the body is behind .parse().
    recorder = Recorder()
    uncoil.init(client=recorder)
    raw = OpenAI(api_key='test', http_client=httpx.Client(transport=transport(CHAT)))
    reply = raw.chat.completions.with_raw_response.create(model='test-model', messages=[])
    assert reply.parse().choices[0].message.content == 'hello'
    spans = llms(recorder)
    assert len(spans) == 1 and spans[0]['inputTokens'] == 8 and spans[0]['outputTokens'] == 3


@pytest.mark.asyncio
async def test_init_reads_usage_from_async_raw_responses():
    recorder = Recorder()
    uncoil.init(client=recorder)
    raw = AsyncOpenAI(api_key='test', http_client=httpx.AsyncClient(transport=transport(CHAT)))
    reply = await raw.chat.completions.with_raw_response.create(model='test-model', messages=[])
    assert reply.parse().choices[0].message.content == 'hello'
    spans = llms(recorder)
    assert len(spans) == 1 and spans[0]['inputTokens'] == 8 and spans[0]['outputTokens'] == 3
    await raw.close()


RESPONSE_EVENTS = [
    dict(type='response.created', sequence_number=0, response=dict(RESPONSE, status='in_progress', usage=None)),
    dict(type='response.output_text.delta', sequence_number=1, item_id='m', output_index=0, content_index=0, delta='hello', logprobs=[]),
    dict(type='response.completed', sequence_number=2, response=RESPONSE),
]


@pytest.mark.asyncio
async def test_init_records_async_streaming_responses(recwarn):
    # The OpenAI Agents SDK streams this way: the body is behind an async .parse(), and the block closes the response.
    recorder = Recorder()
    uncoil.init(client=recorder)
    raw = AsyncOpenAI(api_key='test', http_client=httpx.AsyncClient(transport=streaming_transport(RESPONSE_EVENTS)))
    async with raw.responses.with_streaming_response.create(model='test-model', input='hi', stream=True) as reply:
        assert reply.request_id is None and llms(recorder) == []
        events = [event async for event in await reply.parse()]
    assert [event.type for event in events] == [event['type'] for event in RESPONSE_EVENTS]
    # Left early, never parsed, and a body that is not a stream.
    async with raw.responses.with_streaming_response.create(model='test-model', input='hi', stream=True) as reply:
        stream = await reply.parse()
        await stream.__aiter__().__anext__()
    async with raw.responses.with_streaming_response.create(model='test-model', input='hi', stream=True) as reply:
        assert [line async for line in reply.iter_lines()]
    await raw.close()
    raw = AsyncOpenAI(api_key='test', http_client=httpx.AsyncClient(transport=transport(RESPONSE)))
    async with raw.responses.with_streaming_response.create(model='test-model', input='hi') as reply:
        assert (await reply.parse()).id == RESPONSE['id'] and await reply.parse() is await reply.parse()
    await raw.close()
    read, left, unparsed, whole = llms(recorder)
    assert read['output'] == 'hello' and read['inputTokens'] == 90 and read['outputTokens'] == 30 and 'errorType' not in read
    assert left['metadata']['cancelled'] is True
    assert 'errorType' not in unparsed
    assert whole['inputTokens'] == 90 and whole['outputTokens'] == 30
    assert not [w for w in recwarn if 'never awaited' in str(w.message)]


def test_init_records_streams_behind_raw_responses():
    # Some libraries send every OpenAI call through with_raw_response, streams included.
    recorder = Recorder()
    uncoil.init(client=recorder)
    raw = OpenAI(api_key='test', http_client=httpx.Client(transport=streaming_transport(chat_events())))
    reply = raw.chat.completions.with_raw_response.create(model='test-model', messages=[], stream=True)
    assert [chunk.choices[0].delta.content for chunk in reply.parse() if chunk.choices] == ['hello']
    with raw.chat.completions.with_streaming_response.create(model='test-model', messages=[], stream=True) as reply:
        assert len(list(reply.parse())) == 2
    raw.close()
    # A body that arrives over the network and is read without .parse().
    unread = lambda request: httpx.Response(200, headers={'content-type': 'text/event-stream'}, stream=httpx.ByteStream(b'data: [DONE]\n\n'), request=request)
    raw = OpenAI(api_key='test', http_client=httpx.Client(transport=httpx.MockTransport(unread)))
    unparsed = raw.chat.completions.with_raw_response.create(model='test-model', messages=[], stream=True)
    assert list(unparsed.http_response.iter_lines())
    assert [(s['output'], s['inputTokens']) for s in llms(recorder)[:2]] == [('hello', 8)] * 2
    assert len(llms(recorder)) == 3 and 'errorType' not in llms(recorder)[2]


def test_a_raw_stream_is_recorded_when_only_the_stream_is_kept():
    recorder = Recorder()
    uncoil.init(client=recorder)
    raw = OpenAI(api_key='test', http_client=httpx.Client(transport=streaming_transport(chat_events())))
    def ask(): return raw.chat.completions.with_raw_response.create(model='test-model', messages=[], stream=True)
    stream = ask().parse()
    gc.collect()  # the response is gone, the stream is still to be read
    assert len(list(stream)) == 2
    assert [(s['output'], s['inputTokens']) for s in llms(recorder)] == [('hello', 8)]
    # An unread one is recorded late, and still outside the run that happens to be open by then.
    ask()
    with uncoil.span('other', type='agent', client=recorder): gc.collect()
    late = llms(recorder)[1]
    root = next(s for s in recorder.sent if s['spanId'] == late['parentSpanId'])
    assert not root.get('parentSpanId') and root['runId'] == late['runId']
    raw.close()


def test_raw_streams_can_be_read_piece_by_piece_or_left_unread():
    recorder = Recorder()
    uncoil.init(client=recorder)
    raw = OpenAI(api_key='test', http_client=httpx.Client(transport=streaming_transport(chat_events())))
    def ask(): return raw.chat.completions.with_raw_response.create(model='test-model', messages=[], stream=True)
    stream = ask().parse()
    assert next(stream).choices[0].delta.content == 'hello'
    assert len(list(stream)) == 1
    assert llms(recorder)[0]['output'] == 'hello' and llms(recorder)[0]['inputTokens'] == 8
    ask()  # never parsed
    ask().parse()  # never read
    ask().parse().response.close()
    gc.collect()
    assert [('errorType' in step, step['metadata']['cancelled']) for step in llms(recorder)] == [(False, False)] * 4
    raw.close()


@pytest.mark.asyncio
async def test_init_records_async_streams_behind_raw_responses():
    recorder = Recorder()
    uncoil.init(client=recorder)
    raw = AsyncOpenAI(api_key='test', http_client=httpx.AsyncClient(transport=streaming_transport(chat_events())))
    reply = await raw.chat.completions.with_raw_response.create(model='test-model', messages=[], stream=True)
    assert len([chunk async for chunk in reply.parse()]) == 2
    stream = (await raw.chat.completions.with_raw_response.create(model='test-model', messages=[], stream=True)).parse()
    assert (await stream.__anext__()).choices[0].delta.content == 'hello'
    assert len([chunk async for chunk in stream]) == 1
    assert [(s['output'], s['inputTokens']) for s in llms(recorder)] == [('hello', 8)] * 2
    await raw.close()


def test_init_warns_once_when_no_library_is_importable(monkeypatch):
    import uncoil.auto as auto

    def missing(name):
        raise ImportError(name)

    monkeypatch.setattr(auto.importlib, "import_module", missing)
    monkeypatch.setattr(auto, "_hook_langchain", lambda options: missing("langchain"))
    with pytest.warns(UserWarning, match="no supported library") as caught:
        assert uncoil.init() == []
    assert len(caught) == 1
    hint = str(caught[0].message)
    assert "https://uncoil.dev/docs/python" in hint and "uncoil.trace_agent" in hint
    # Every call the hint names must exist on the package.
    for name in re.findall(r"uncoil\.(\w+)\(", hint) + ["trace_agent"]:
        assert hasattr(uncoil, name), name


def test_init_does_not_warn_when_a_library_is_present(recwarn):
    assert uncoil.init(client=Recorder())
    assert not [w for w in recwarn if "no supported library" in str(w.message)]


def test_structured_output_parse_is_traced_by_init_and_wrapper():
    # chat.completions.parse (structured outputs) does not call create(), so it needs its own hook.
    recorder = Recorder()
    uncoil.init(client=recorder)
    raw = OpenAI(api_key='test', http_client=httpx.Client(transport=transport(CHAT)))
    assert raw.chat.completions.parse(model='test-model', messages=[]).choices[0].message.content == 'hello'
    uncoil.uninit()
    uncoil.wrap_openai(raw, client=recorder).chat.completions.parse(model='test-model', messages=[])
    spans = llms(recorder)
    assert len(spans) == 2 and [s['inputTokens'] for s in spans] == [8, 8]


def test_calling_init_again_does_not_trace_a_call_twice_and_uses_new_options():
    first, second = Recorder(), Recorder()
    uncoil.init(client=first)
    uncoil.init(client=second)
    raw = OpenAI(api_key='test', http_client=httpx.Client(transport=transport(CHAT)))
    raw.chat.completions.create(model='test-model', messages=[])
    assert first.sent == [] and len(llms(second)) == 1


def test_init_traces_openai_responses_and_anthropic_beta_messages():
    recorder = Recorder()
    uncoil.init(client=recorder)
    openai = OpenAI(api_key='test', http_client=httpx.Client(transport=transport(RESPONSE)))
    openai.responses.create(model='test-model', input='hi')
    claude = Anthropic(api_key='test', http_client=httpx.Client(transport=transport(MESSAGE)))
    claude.beta.messages.create(model='test-model', max_tokens=5, messages=[])
    spans = llms(recorder)
    assert [(s['inputTokens'], s['outputTokens']) for s in spans] == [(90, 30), (8, 3)]


def answer_graph(answer):
    from langgraph.graph import StateGraph, START, END
    graph = StateGraph(dict)
    graph.add_node("answer", answer)
    graph.add_edge(START, "answer")
    graph.add_edge("answer", END)
    return graph.compile()


def check_answer_graph(recorder):
    steps = {step["toolName"]: step for step in recorder.sent}
    assert len(steps) == len(recorder.sent) == 4
    assert len({step["runId"] for step in recorder.sent}) == 1 and recorder.sent[-1]["spanType"] == "run_end"
    assert steps["openai.test-model"]["parentSpanId"] == steps["lookup"]["parentSpanId"] == steps["answer"]["spanId"]
    assert steps["openai.test-model"]["inputTokens"] == 8 and {step["traceName"] for step in recorder.sent} == {"langgraph"}


@pytest.mark.parametrize("setup", ["init", "wrap"])
def test_a_provider_called_inside_a_graph_node_belongs_to_the_node(setup):
    recorder = Recorder()
    client = OpenAI(api_key="test", http_client=httpx.Client(transport=transport(CHAT)))
    if setup == "init": uncoil.init(client=recorder)
    else: client = uncoil.wrap_openai(client, client=recorder)

    @uncoil.observe(type="tool", client=recorder)
    def lookup(): return "found"

    def answer(state):
        lookup()
        return {"a": client.chat.completions.create(model="test-model", messages=[]).choices[0].message.content}

    config = {} if setup == "init" else {"callbacks": [uncoil.langgraph_callback(client=recorder)]}
    assert answer_graph(answer).invoke({"q": "hi"}, config)["a"] == "hello"
    check_answer_graph(recorder)


def test_a_node_inside_a_traced_agent_holds_what_it_calls_also_in_a_thread_pool():
    from concurrent.futures import ThreadPoolExecutor
    recorder = Recorder()
    uncoil.init(client=recorder)

    @uncoil.observe(type="tool", client=recorder)
    def lookup(place): return place

    def answer(state):
        lookup("node")
        with uncoil.span("own", client=recorder): lookup("own")
        with ThreadPoolExecutor() as pool: pool.submit(uncoil.in_current_run(lookup), "pool").result()
        return {"a": "x"}

    @uncoil.trace_agent(name="agent", client=recorder)
    def agent():
        answer_graph(answer).invoke({"q": "hi"})
        lookup("after")

    agent()
    names = {step["spanId"]: step["toolName"] for step in recorder.sent}
    parents = {step["output"]: names[step["parentSpanId"]] for step in recorder.sent if step["toolName"] == "lookup"}
    assert parents == {"node": "answer", "own": "own", "pool": "answer", "after": "agent"}
    assert len({step["runId"] for step in recorder.sent}) == 1 and {step["traceName"] for step in recorder.sent} == {"agent"}


@pytest.mark.asyncio
@pytest.mark.skipif(sys.version_info < (3, 11), reason="LangGraph cannot pass its context to async nodes before Python 3.11")
async def test_an_async_provider_called_inside_a_graph_node_belongs_to_the_node():
    recorder = Recorder()
    uncoil.init(client=recorder)
    client = AsyncOpenAI(api_key="test", http_client=httpx.AsyncClient(transport=transport(CHAT)))

    @uncoil.observe(type="tool", client=recorder)
    async def lookup(): return "found"

    async def answer(state):
        await lookup()
        return {"a": (await client.chat.completions.create(model="test-model", messages=[])).choices[0].message.content}

    assert (await answer_graph(answer).ainvoke({"q": "hi"}))["a"] == "hello"
    check_answer_graph(recorder)


@pytest.mark.asyncio
async def test_a_provider_behind_a_langchain_model_is_recorded_once():
    from langchain_core.language_models.chat_models import BaseChatModel
    from langchain_core.messages import AIMessage
    from langchain_core.outputs import ChatGeneration, ChatResult
    client = OpenAI(api_key="test", http_client=httpx.Client(transport=transport(CHAT)))

    class Own(BaseChatModel):
        @property
        def _llm_type(self): return "own"
        def _generate(self, messages, stop=None, run_manager=None, **kwargs):
            reply = client.chat.completions.create(model="test-model", messages=[])
            return ChatResult(generations=[ChatGeneration(message=AIMessage(content=reply.choices[0].message.content))])

    recorder = Recorder()
    uncoil.init(client=recorder)
    assert Own().invoke("hi").content == "hello"
    # LangChain runs this one in another thread.
    assert (await Own().ainvoke("hi")).content == "hello"
    assert [step["toolName"] for step in recorder.sent] == ["Own", "Own"]
