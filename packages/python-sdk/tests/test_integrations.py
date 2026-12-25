import asyncio
import json
import httpx2 as httpx
import pytest
from openai import OpenAI, AsyncOpenAI
from anthropic import Anthropic, AsyncAnthropic
import uncoil
from test_steps import Recorder

CHAT = dict(id='chat-test', object='chat.completion', created=1, model='test-model', choices=[dict(index=0,message=dict(role='assistant',content='hello'),finish_reason='stop')],usage=dict(prompt_tokens=8,completion_tokens=3,total_tokens=11))
MESSAGE = dict(id='msg-test', type='message', role='assistant',model='test-model',content=[dict(type='text',text='hello')], stop_reason='end_turn',stop_sequence=None,usage=dict(input_tokens=8,output_tokens=3))
def transport(body, status=200):
    return httpx.MockTransport(lambda request: httpx.Response(status,json=body,request=request))
def llms(client): return [s for s in client.sent if s['spanType']=='llm_call']

def test_openai_preserves_typed_response_and_nested_context():
    recorder=Recorder()
    raw=OpenAI(api_key='test',http_client=httpx.Client(transport=transport(CHAT)))
    wrapped=uncoil.wrap_openai(raw,client=recorder,calculate_cost=lambda usage: .02)
    assert uncoil.wrap_openai(wrapped) is wrapped
    with uncoil.span('parent',type='agent',client=recorder):
        result=wrapped.chat.completions.create(model='test-model',messages=[])
    assert result.choices[0].message.content=='hello'
    child=llms(recorder)[0]; parent=recorder.sent[-1]
    assert child['parentSpanId']==parent['spanId'] and child['runId']==parent['runId']
    assert child['inputTokens']==8 and child['outputTokens']==3 and child['costUsd']==.02
    raw.close()

@pytest.mark.parametrize('base_url,name',[('https://api.groq.com/openai/v1','groq'),('https://api.mistral.ai/v1','mistral'),('https://api.together.xyz/v1','together'),('https://openrouter.ai/api/v1','openrouter'),('https://api.openai.com/v1','openai'),('http://localhost:8000/v1','openai')])
def test_openai_compatible_host_names_the_provider(base_url,name):
    recorder=Recorder()
    raw=OpenAI(api_key='test',base_url=base_url,http_client=httpx.Client(transport=transport(CHAT)))
    uncoil.wrap_openai(raw,client=recorder).chat.completions.create(model='test-model',messages=[])
    assert llms(recorder)[0]['metadata']['provider']==name
    raw.close()

@pytest.mark.asyncio
async def test_async_provider_concurrency():
    recorder=Recorder()
    raw=AsyncOpenAI(api_key='test',http_client=httpx.AsyncClient(transport=transport(CHAT)))
    wrapped=uncoil.wrap_openai(raw,client=recorder)
    await asyncio.gather(*(wrapped.chat.completions.create(model='test-model',messages=[]) for _ in range(3)))
    assert len(llms(recorder))==3 and len({s['runId'] for s in llms(recorder)})==3
    assert all(s['runId']!='unknown' for s in recorder.sent)
    await raw.close()

def test_provider_exception_is_unchanged_and_recorded():
    recorder=Recorder(); raw=OpenAI(api_key='test',max_retries=0,http_client=httpx.Client(transport=transport(dict(error=dict(message='bad',type='invalid_request_error')),400)))
    with pytest.raises(Exception) as error:
        uncoil.wrap_openai(raw,client=recorder).chat.completions.create(model='test-model',messages=[])
    assert error.value.status_code==400 and llms(recorder)[0]['errorType']=='BadRequestError'
    raw.close()

def sse(events, anthropic=False):
    return ''.join(('event: %s\n'%e['type'] if anthropic else '')+'data: '+json.dumps(e)+'\n\n' for e in events)+( '' if anthropic else 'data: [DONE]\n\n')
def streaming_transport(events, anthropic=False):
    return httpx.MockTransport(lambda request: httpx.Response(200,headers={'content-type':'text/event-stream'},content=sse(events,anthropic),request=request))
def chat_events():
    return [dict(id='a',object='chat.completion.chunk',created=1,model='test-model',choices=[dict(index=0,delta=dict(content='hello'),finish_reason=None)]),dict(id='a',object='chat.completion.chunk',created=1,model='test-model',choices=[],usage=dict(prompt_tokens=8,completion_tokens=3,total_tokens=11))]
def message_events():
    return [dict(type='message_start',message=dict(MESSAGE,content=[],usage=dict(input_tokens=8,output_tokens=0,cache_creation_input_tokens=20,cache_read_input_tokens=30))),dict(type='content_block_start',index=0,content_block=dict(type='text',text='')),dict(type='content_block_delta',index=0,delta=dict(type='text_delta',text='hello')),dict(type='content_block_stop',index=0),dict(type='message_delta',delta=dict(stop_reason='end_turn',stop_sequence=None),usage=dict(input_tokens=None,cache_creation_input_tokens=None,cache_read_input_tokens=None,output_tokens=3)),dict(type='message_stop')]

def test_openai_stream_usage_and_close():
    recorder=Recorder(); raw=OpenAI(api_key='test',http_client=httpx.Client(transport=streaming_transport(chat_events())))
    wrapped=uncoil.wrap_openai(raw,client=recorder)
    stream=wrapped.chat.completions.create(model='test-model',messages=[],stream=True)
    values=list(stream)
    assert values[0].choices[0].delta.content=='hello'
    assert llms(recorder)[0]['inputTokens']==8 and llms(recorder)[0]['outputTokens']==3 and 'ttftMs' in llms(recorder)[0]
    stream=wrapped.chat.completions.create(model='test-model',messages=[],stream=True); next(iter(stream)); stream.close()
    assert len(llms(recorder))==2
    raw.close()

def test_openai_stream_records_tool_call_arguments():
    chunk=lambda calls,reason=None: dict(id='a',object='chat.completion.chunk',created=1,model='test-model',choices=[dict(index=0,delta=dict(tool_calls=calls),finish_reason=reason)])
    events=[chunk([dict(index=0,id='call_1',type='function',function=dict(name='lookup',arguments=''))]),chunk([dict(index=0,function=dict(arguments='{"city":'))]),chunk([dict(index=0,function=dict(arguments='"Oslo"}'))],'tool_calls')]
    recorder=Recorder(); raw=OpenAI(api_key='test',http_client=httpx.Client(transport=streaming_transport(events)))
    list(uncoil.wrap_openai(raw,client=recorder).chat.completions.create(model='test-model',messages=[],stream=True))
    call=json.loads(llms(recorder)[0]['output'])[0]['message']['tool_calls'][0]
    assert call['id']=='call_1' and call['function']=={'name':'lookup','arguments':'{"city":"Oslo"}'}
    raw.close()

def test_anthropic_helper_final_message_and_usage():
    recorder=Recorder(); raw=Anthropic(api_key='test',http_client=httpx.Client(transport=streaming_transport(message_events(),True)))
    with uncoil.wrap_anthropic(raw,client=recorder).messages.stream(model='test-model',messages=[],max_tokens=10) as stream:
        assert ''.join(stream.text_stream)=='hello'
        assert stream.get_final_message().content[0].text=='hello'
    row=llms(recorder)[0]
    assert row['inputTokens']==58 and row['outputTokens']==3 and 'ttftMs' in row
    raw.close()

@pytest.mark.asyncio
async def test_async_anthropic_and_stream():
    recorder=Recorder(); raw=AsyncAnthropic(api_key='test',http_client=httpx.AsyncClient(transport=streaming_transport(message_events(),True)))
    async with uncoil.wrap_anthropic(raw,client=recorder).messages.stream(model='test-model',messages=[],max_tokens=10) as stream:
        assert ''.join([text async for text in stream.text_stream])=='hello'
        assert (await stream.get_final_message()).content[0].text=='hello'
    assert llms(recorder)[0]['inputTokens']==58 and llms(recorder)[0]['outputTokens']==3
    await raw.close()

def test_anthropic_helper_get_final_text_records_usage_and_output():
    recorder=Recorder(); raw=Anthropic(api_key='test',http_client=httpx.Client(transport=streaming_transport(message_events(),True)))
    with uncoil.wrap_anthropic(raw,client=recorder).messages.stream(model='test-model',messages=[],max_tokens=10) as stream:
        assert stream.get_final_text()=='hello'
    row=llms(recorder)[0]
    assert row['inputTokens']==58 and row['outputTokens']==3 and row['metadata']['cancelled'] is False
    raw.close()

@pytest.mark.asyncio
async def test_async_anthropic_helper_get_final_text_records_usage_and_output():
    recorder=Recorder(); raw=AsyncAnthropic(api_key='test',http_client=httpx.AsyncClient(transport=streaming_transport(message_events(),True)))
    async with uncoil.wrap_anthropic(raw,client=recorder).messages.stream(model='test-model',messages=[],max_tokens=10) as stream:
        assert await stream.get_final_text()=='hello'
    row=llms(recorder)[0]
    assert row['inputTokens']==58 and row['outputTokens']==3 and row['metadata']['cancelled'] is False
    await raw.close()

def test_real_langgraph_nodes_and_tools():
    from typing import TypedDict
    from langgraph.graph import StateGraph, START, END
    from langchain_core.tools import tool
    class State(TypedDict): value: str
    @tool
    def lookup(value: str) -> str:
        '''Look up a value.'''
        return value+'!'
    def node(state,config): return dict(value=lookup.invoke(dict(value=state['value']),config))
    graph=StateGraph(State); graph.add_node('answer',node); graph.add_edge(START,'answer'); graph.add_edge('answer',END)
    recorder=Recorder(); handler=uncoil.langgraph_callback(client=recorder,name='test-graph')
    assert graph.compile().invoke(dict(value='hi'),dict(callbacks=[handler]))['value']=='hi!'
    rows={s['toolName']:s for s in recorder.sent}
    assert rows['lookup']['spanType']=='tool_call' and rows['lookup']['parentSpanId']==rows['answer']['spanId']
    assert len({s['runId'] for s in recorder.sent})==1 and any(s['spanType']=='run_end' for s in recorder.sent)
    assert not handler.runs


def test_optional_unset_fields_are_omitted_for_ingestion():
    recorder=Recorder()
    recorder.ingest(spanType="llm_call",input="hi",output="ok",parentSpanId=None,traceName=None)
    assert all(value is not None for value in recorder.sent[0].values())
    assert "parentSpanId" not in recorder.sent[0] and "sessionId" not in recorder.sent[0]


def test_langgraph_inside_a_manual_root_uses_its_context():
    recorder=Recorder(); handler=uncoil.langgraph_callback(client=recorder)
    with uncoil.span('outer',root=True,client=recorder):
        handler.on_chain_start({}, {}, run_id='graph-id', name='graph')
        handler.on_chain_end({}, run_id='graph-id')
    child,root=recorder.sent
    assert child['runId']==root['runId'] and child['parentSpanId']==root['spanId']
    assert child['spanType']=='agent' and root['spanType']=='run_end'


def test_anthropic_cache_reads_and_writes_are_counted():
    recorder=Recorder(); body=dict(MESSAGE,usage=dict(input_tokens=8,output_tokens=3,cache_creation_input_tokens=20,cache_read_input_tokens=30))
    raw=Anthropic(api_key='test',http_client=httpx.Client(transport=transport(body)))
    uncoil.wrap_anthropic(raw,client=recorder).messages.create(model='test-model',max_tokens=20,messages=[])
    row=llms(recorder)[0]
    assert row['inputTokens']==58 and row['metadata']['usage']['input_tokens']==8
    raw.close()

def test_wrapped_anthropic_with_raw_response_is_recorded_and_still_parses():
    recorder=Recorder(); body=dict(MESSAGE,usage=dict(input_tokens=8,output_tokens=3,cache_read_input_tokens=30))
    raw=Anthropic(api_key='test',http_client=httpx.Client(transport=transport(body)))
    reply=uncoil.wrap_anthropic(raw,client=recorder).messages.with_raw_response.create(model='test-model',max_tokens=20,messages=[])
    assert reply.parse().content[0].text=='hello'
    row=llms(recorder)[0]
    assert row['inputTokens']==38 and row['outputTokens']==3 and row['metadata']['finishReason']=='end_turn'
    raw.close()

def test_cut_off_answers_are_tagged_truncated():
    recorder=Recorder(); recorder.tags=['prod']
    chat=OpenAI(api_key='test',http_client=httpx.Client(transport=transport(dict(CHAT,choices=[dict(CHAT['choices'][0],finish_reason='length')]))))
    message=Anthropic(api_key='test',http_client=httpx.Client(transport=transport(dict(MESSAGE,stop_reason='max_tokens'))))
    full=OpenAI(api_key='test',http_client=httpx.Client(transport=transport(CHAT)))
    uncoil.wrap_openai(chat,client=recorder).chat.completions.create(model='test-model',messages=[])
    uncoil.wrap_anthropic(message,client=recorder).messages.create(model='test-model',max_tokens=5,messages=[])
    uncoil.wrap_openai(full,client=recorder).chat.completions.create(model='test-model',messages=[])
    assert [s['tags'] for s in llms(recorder)]==[['prod','truncated'],['prod','truncated'],['prod']]
    for raw in (chat,message,full): raw.close()

def test_openai_embeddings_are_recorded_as_one_retrieval_span_without_vectors():
    recorder=Recorder()
    body=dict(object='list',model='text-embedding-3-small',data=[dict(object='embedding',index=0,embedding=[0.25]*8)],usage=dict(prompt_tokens=5,total_tokens=5))
    raw=OpenAI(api_key='test',http_client=httpx.Client(transport=transport(body)))
    with uncoil.span('agent',type='agent',client=recorder):
        result=uncoil.wrap_openai(raw,client=recorder).embeddings.create(model='text-embedding-3-small',input='refund policy')
    assert len(result.data[0].embedding)==8
    span,=[s for s in recorder.sent if s['spanType']=='retrieval']
    assert span['input']=='refund policy' and span['modelId']=='text-embedding-3-small' and span['inputTokens']==5
    assert '0.25' not in json.dumps(span['output'])
    raw.close()

def test_anthropic_tool_use_blocks_recorded_for_reply_and_stream():
    recorder=Recorder()
    body=dict(MESSAGE,content=[dict(type='tool_use',id='toolu_1',name='get_weather',input=dict(city='Paris'))],stop_reason='tool_use')
    raw=Anthropic(api_key='test',http_client=httpx.Client(transport=transport(body)))
    uncoil.wrap_anthropic(raw,client=recorder).messages.create(model='test-model',max_tokens=5,messages=[])
    assert llms(recorder)[0]['metadata']['toolCalls']==[dict(id='toolu_1',name='get_weather',arguments='{"city": "Paris"}')]
    events=[dict(type='message_start',message=dict(MESSAGE,content=[],usage=dict(input_tokens=8,output_tokens=0))),
        dict(type='content_block_start',index=0,content_block=dict(type='tool_use',id='toolu_2',name='lookup',input={})),
        dict(type='content_block_delta',index=0,delta=dict(type='input_json_delta',partial_json='{"q":')),
        dict(type='content_block_delta',index=0,delta=dict(type='input_json_delta',partial_json='"x"}')),
        dict(type='message_delta',delta=dict(stop_reason='tool_use',stop_sequence=None),usage=dict(output_tokens=9))]
    streamed=Anthropic(api_key='test',http_client=httpx.Client(transport=streaming_transport(events,True)))
    list(uncoil.wrap_anthropic(streamed,client=recorder).messages.create(model='test-model',max_tokens=5,messages=[],stream=True))
    assert llms(recorder)[1]['metadata']['toolCalls']==[dict(id='toolu_2',name='lookup',arguments='{"q":"x"}')]


RESPONSE_USAGE=dict(input_tokens=90,output_tokens=30,total_tokens=120,input_tokens_details=dict(cached_tokens=50),output_tokens_details=dict(reasoning_tokens=12))
RESPONSE=dict(id='resp_1',object='response',created_at=1,model='test-model',status='completed',output=[],parallel_tool_calls=True,tool_choice='auto',tools=[],usage=RESPONSE_USAGE)


def test_openai_chat_keeps_cached_and_reasoning_token_details():
    recorder=Recorder(); usage=dict(prompt_tokens=100,completion_tokens=40,total_tokens=140,prompt_tokens_details=dict(cached_tokens=64),completion_tokens_details=dict(reasoning_tokens=25))
    raw=OpenAI(api_key='test',http_client=httpx.Client(transport=transport(dict(CHAT,usage=usage))))
    uncoil.wrap_openai(raw,client=recorder).chat.completions.create(model='test-model',messages=[])
    row=llms(recorder)[0]
    assert row['inputTokens']==100 and row['outputTokens']==40
    assert row['metadata']['usage']['prompt_tokens_details']['cached_tokens']==64
    assert row['metadata']['usage']['completion_tokens_details']['reasoning_tokens']==25


def test_openai_responses_stream_reads_usage_from_completed_event():
    recorder=Recorder()
    events=[dict(type='response.created',sequence_number=0,response=dict(RESPONSE,status='in_progress',usage=None)),dict(type='response.completed',sequence_number=1,response=RESPONSE)]
    raw=OpenAI(api_key='test',http_client=httpx.Client(transport=streaming_transport(events)))
    list(uncoil.wrap_openai(raw,client=recorder).responses.create(model='test-model',input='hi',stream=True))
    row=llms(recorder)[0]
    assert row['inputTokens']==90 and row['outputTokens']==30
    assert row['metadata']['usage']['output_tokens_details']['reasoning_tokens']==12
    raw.close()

class DroppingBody(httpx.SyncByteStream):
    """Sends the first chat chunk, then fails like a connection reset."""
    def __iter__(self):
        yield sse(chat_events()[:1]).replace('data: [DONE]\n\n','').encode()
        raise httpx.ReadError('connection reset')

class AsyncDroppingBody(httpx.AsyncByteStream):
    async def __aiter__(self):
        yield sse(chat_events()[:1]).replace('data: [DONE]\n\n','').encode()
        raise httpx.ReadError('connection reset')

def test_openai_stream_dropped_mid_response_records_error_and_partial_output():
    recorder=Recorder()
    raw=OpenAI(api_key='test',max_retries=0,http_client=httpx.Client(transport=httpx.MockTransport(lambda request: httpx.Response(200,headers={'content-type':'text/event-stream'},stream=DroppingBody(),request=request))))
    with pytest.raises(Exception):
        for _ in uncoil.wrap_openai(raw,client=recorder).chat.completions.create(model='test-model',messages=[],stream=True): pass
    span=llms(recorder)[0]
    assert len(llms(recorder))==1 and span['errorType'] and span['output']=='hello' and span['metadata']['cancelled'] is False
    raw.close()

@pytest.mark.asyncio
async def test_async_openai_stream_dropped_mid_response_records_error():
    recorder=Recorder()
    raw=AsyncOpenAI(api_key='test',max_retries=0,http_client=httpx.AsyncClient(transport=httpx.MockTransport(lambda request: httpx.Response(200,headers={'content-type':'text/event-stream'},stream=AsyncDroppingBody(),request=request))))
    with pytest.raises(Exception):
        async for _ in await uncoil.wrap_openai(raw,client=recorder).chat.completions.create(model='test-model',messages=[],stream=True): pass
    assert len(llms(recorder))==1 and llms(recorder)[0]['errorType'] and llms(recorder)[0]['output']=='hello'
    await raw.close()

def test_openai_stream_abandoned_after_first_chunk_ends_span_as_cancelled():
    recorder=Recorder(); raw=OpenAI(api_key='test',http_client=httpx.Client(transport=streaming_transport(chat_events())))
    for _ in uncoil.wrap_openai(raw,client=recorder).chat.completions.create(model='test-model',messages=[],stream=True): break
    span=llms(recorder)[0]
    assert len(llms(recorder))==1 and span['errorType']=='AbortError' and span['metadata']['cancelled'] is True and span['output']=='hello'
    raw.close()

def test_openai_responses_error_event_keeps_provider_message():
    recorder=Recorder()
    events=[dict(type='response.created',sequence_number=0,response=dict(RESPONSE,status='in_progress',usage=None)),dict(type='error',sequence_number=1,code='server_error',message='The model overloaded',param=None)]
    raw=OpenAI(api_key='test',http_client=httpx.Client(transport=streaming_transport(events)))
    list(uncoil.wrap_openai(raw,client=recorder).responses.create(model='test-model',input='hi',stream=True))
    row=llms(recorder)[0]
    assert len(llms(recorder))==1 and row['errorMessage']=='The model overloaded' and row['metadata']['cancelled'] is False
    raw.close()


def test_openai_responses_stream_records_function_calls_as_output():
    recorder=Recorder()
    calls=[dict(type='function_call',id='fc_1',call_id='call_1',name='get_weather',arguments='{"city": "Paris"}',status='completed'),
        dict(type='function_call',id='fc_2',call_id='call_2',name='get_time',arguments='{"tz": ',status='completed')]
    events=[dict(type='response.created',sequence_number=0,response=dict(RESPONSE,status='in_progress',usage=None,output=[])),
        dict(type='response.completed',sequence_number=1,response=dict(RESPONSE,output=calls))]
    raw=OpenAI(api_key='test',http_client=httpx.Client(transport=streaming_transport(events)))
    list(uncoil.wrap_openai(raw,client=recorder).responses.create(model='test-model',input='hi',stream=True))
    output=llms(recorder)[0]['output']
    assert [(c['name'],c['arguments']) for c in json.loads(output)]==[('get_weather','{"city": "Paris"}'),('get_time','{"tz": ')]
    raw.close()


def test_openai_responses_cut_off_by_max_output_tokens_is_tagged_truncated():
    recorder=Recorder(); recorder.tags=['prod']
    cut=dict(RESPONSE,status='incomplete',incomplete_details=dict(reason='max_output_tokens'))
    raw=OpenAI(api_key='test',http_client=httpx.Client(transport=transport(cut)))
    uncoil.wrap_openai(raw,client=recorder).responses.create(model='test-model',input='hi',max_output_tokens=16)
    row=llms(recorder)[0]
    assert row['metadata']['finishReason']=='max_output_tokens' and row['tags']==['prod','truncated']
    raw.close()


# Shaped like google-genai: keyword-only methods on `models`, async stream is awaited to get the iterator.
def _gemini_reply(parts, finish='STOP'):
    return dict(candidates=[dict(content=dict(role='model', parts=parts), finish_reason=finish)], model_version='gemini-test-001',
                usage_metadata=dict(prompt_token_count=10, candidates_token_count=5, thoughts_token_count=3))

class _FakeModels:
    def __init__(self, replies, error=None): self.replies, self.error = replies, error
    def generate_content(self, *, model, contents, config=None):
        if self.error: raise self.error
        return self.replies[0]
    def generate_content_stream(self, *, model, contents, config=None):
        yield from self.replies
    def upload(self): return 'uploaded'

class _FakeAsyncModels:
    def __init__(self, replies): self.replies = replies
    async def generate_content(self, *, model, contents, config=None): return self.replies[0]
    async def generate_content_stream(self, *, model, contents, config=None):
        async def chunks():
            for reply in self.replies: yield reply
        return chunks()

class _FakeGenai:
    vertexai = False
    def __init__(self, models, aio_models=None):
        self.models = models
        self.aio = type('Aio', (), {'models': aio_models})()

def test_google_genai_records_reply_tools_and_leaves_the_rest_alone():
    recorder = Recorder()
    reply = _gemini_reply([dict(text='Hi '), dict(text='there'), dict(function_call=dict(id='c1', name='get_weather', args=dict(city='Oslo')))], 'MAX_TOKENS')
    client = uncoil.wrap_google_genai(_FakeGenai(_FakeModels([reply])), client=recorder)
    assert uncoil.wrap_google_genai(client) is client
    assert client.models.generate_content(model='gemini-test', contents='hello', config=dict(system_instruction='Be brief')) is reply
    span = llms(recorder)[0]
    assert (span['modelId'], span['output'], span['inputTokens'], span['outputTokens']) == ('gemini-test-001', 'Hi there', 10, 8)
    assert json.loads(span['input']) == dict(systemInstruction='Be brief', contents='hello')
    assert span['metadata']['toolCalls'] == [dict(id='c1', name='get_weather', arguments='{"city": "Oslo"}')]
    assert 'truncated' in span['tags'] and client.models.upload() == 'uploaded' and client.vertexai is False

def test_google_genai_records_errors_and_respects_capture_options():
    recorder = Recorder()
    failure = RuntimeError('quota exceeded')
    client = uncoil.wrap_google_genai(_FakeGenai(_FakeModels([], failure)), client=recorder, capture_input=False)
    with pytest.raises(RuntimeError) as error: client.models.generate_content(model='m', contents='private')
    assert error.value is failure
    assert llms(recorder)[0]['errorType'] == 'RuntimeError' and llms(recorder)[0]['input'] == '[not captured]'

def test_google_genai_stream_collects_text_usage_and_cancellation():
    recorder = Recorder()
    chunks = [dict(candidates=[dict(content=dict(parts=[dict(text='Hel')]))]), _gemini_reply([dict(text='lo')])]
    client = uncoil.wrap_google_genai(_FakeGenai(_FakeModels(chunks)), client=recorder)
    assert len(list(client.models.generate_content_stream(model='m', contents='hi'))) == 2
    span = llms(recorder)[0]
    assert span['output'] == 'Hello' and span['outputTokens'] == 8 and 'ttftMs' in span
    stream = client.models.generate_content_stream(model='m', contents='hi')
    next(stream); stream.close()
    assert llms(recorder)[1]['errorType'] == 'AbortError'

@pytest.mark.asyncio
async def test_google_genai_async_client_calls_are_traced():
    recorder = Recorder()
    chunks = [_gemini_reply([dict(text='a')]), _gemini_reply([dict(text='b')])]
    client = uncoil.wrap_google_genai(_FakeGenai(None, _FakeAsyncModels(chunks)), client=recorder)
    await client.aio.models.generate_content(model='m', contents='x')
    assert llms(recorder)[0]['output'] == 'a'
    seen = [c async for c in await client.aio.models.generate_content_stream(model='m', contents='x')]
    assert len(seen) == 2 and llms(recorder)[1]['output'] == 'ab'


def test_google_genai_records_content_objects_as_plain_dicts():
    import base64
    from typing import List, Optional
    from pydantic import BaseModel

    class Blob(BaseModel):
        mime_type: Optional[str] = None
        data: Optional[bytes] = None
        display_name: Optional[str] = None

    class Part(BaseModel):
        text: Optional[str] = None
        inline_data: Optional[Blob] = None
        thought: Optional[bool] = None
        thought_signature: Optional[bytes] = None

    class Content(BaseModel):
        role: Optional[str] = None
        parts: Optional[List[Part]] = None

    png = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==')
    contents = [Content(role='user', parts=[Part(text='Where is my order?'),
                                            Part(inline_data=Blob(mime_type='image/png', data=png))])]
    recorder = Recorder()
    client = uncoil.wrap_google_genai(_FakeGenai(_FakeModels([_gemini_reply([dict(text='soon')])])), client=recorder)
    client.models.generate_content(model='gemini-test', contents=contents)
    span = llms(recorder)[0]
    assert json.loads(span['input']) == [dict(role='user', parts=[dict(text='Where is my order?'),
        dict(inline_data=dict(mime_type='image/png', data='uncoil-image:0'))])]
    assert span['attachments'][0]['mediaType'] == 'image/png'
    assert span['attachments'][0]['data'] == base64.b64encode(png).decode()
    # The objects handed to Google are unchanged.
    assert contents[0].parts[1].inline_data.data == png

    # Non-image bytes are replaced, not base64-encoded, wherever they appear.
    pdf = b'%PDF-1.4 fake'
    signature = b'signature-bytes'
    client.models.generate_content(
        model='gemini-test',
        contents=[Content(role='user', parts=[
            Part(inline_data=Blob(mime_type='application/pdf', data=pdf),
                 thought_signature=signature)])])
    assert json.loads(llms(recorder)[1]['input']) == [dict(role='user', parts=[
        dict(inline_data=dict(mime_type='application/pdf',
                              data=f'[{len(pdf)} bytes not sent]'),
             thought_signature=f'[{len(signature)} bytes not sent]')])]

    # A plain string and a list of dicts are recorded as before.
    client.models.generate_content(model='gemini-test', contents='hello')
    assert llms(recorder)[2]['input'] == 'hello'
    client.models.generate_content(model='gemini-test', contents=[dict(role='user', parts=[dict(text='hi')])])
    assert json.loads(llms(recorder)[3]['input']) == [dict(role='user', parts=[dict(text='hi')])]
