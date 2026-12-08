import re
import httpx2 as httpx
import pytest
from openai import OpenAI, AsyncOpenAI
from anthropic import Anthropic
import uncoil
from test_steps import Recorder
from test_integrations import CHAT, MESSAGE, transport, llms, streaming_transport, message_events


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
    from test_integrations import RESPONSE
    recorder = Recorder()
    uncoil.init(client=recorder)
    openai = OpenAI(api_key='test', http_client=httpx.Client(transport=transport(RESPONSE)))
    openai.responses.create(model='test-model', input='hi')
    claude = Anthropic(api_key='test', http_client=httpx.Client(transport=transport(MESSAGE)))
    claude.beta.messages.create(model='test-model', max_tokens=5, messages=[])
    spans = llms(recorder)
    assert [(s['inputTokens'], s['outputTokens']) for s in spans] == [(90, 30), (8, 3)]
