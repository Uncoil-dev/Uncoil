import warnings
import asyncio
import copy
import json
import re
import types
import httpx2 as httpx
import pytest
from openai import OpenAI, AsyncOpenAI, AsyncStream, Stream
from anthropic import Anthropic, AsyncAnthropic, MessageStream, beta_tool
from pydantic import BaseModel
import uncoil
from test_steps import Recorder


@pytest.fixture(autouse=True)
def all_text(monkeypatch):
    """These tests look at text that is only sent with this setting on. test_all_text.py covers the default."""
    monkeypatch.setenv("UNCOIL_CAPTURE_ALL_TEXT", "true")

from types import SimpleNamespace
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

def usage_transport(bodies):
    """Answers like OpenAI: with counts asked for, `usage` is null on each chunk and one more chunk without choices has them."""
    def answer(request):
        bodies.append(json.loads(request.content)); text,usage=chat_events()
        asked=(bodies[-1].get('stream_options') or {}).get('include_usage')
        return httpx.Response(200,content=sse([dict(text,usage=None),usage] if asked else [text]),headers={'content-type':'text/event-stream'},request=request)
    return httpx.MockTransport(answer)

@pytest.mark.parametrize('setup',['wrap','init'])
@pytest.mark.parametrize('own',[{},dict(stream_options=dict(include_usage=False)),dict(stream_options=dict(include_usage=True)),dict(stream_options=dict(include_obfuscation=False))])
def test_openai_stream_gives_the_caller_the_same_chunks_as_without_uncoil(setup,own):
    recorder=Recorder(); bodies=[]; raw=OpenAI(api_key='test',http_client=httpx.Client(transport=usage_transport(bodies)))
    ask=lambda client: [chunk.to_dict() for chunk in client.chat.completions.create(model='test-model',messages=[],stream=True,**own)]
    plain=ask(raw); client=set_up(setup,raw,recorder)
    assert ask(client)==plain
    wanted=(own.get('stream_options') or {}).get('include_usage')
    assert len(plain)==(2 if wanted else 1) and bodies[1].get('stream_options')==(own['stream_options'] if wanted is not None else {**own.get('stream_options',{}),'include_usage':True})
    assert llms(recorder)[0].get('inputTokens')==(None if wanted is False else 8)

def test_openrouter_sends_the_counts_unasked_so_they_reach_the_caller():
    recorder=Recorder(); bodies=[]
    def answer(request):
        bodies.append(json.loads(request.content))
        return httpx.Response(200,content=sse(chat_events()),headers={'content-type':'text/event-stream'},request=request)
    raw=OpenAI(api_key='test',base_url='https://openrouter.ai/api/v1',http_client=httpx.Client(transport=httpx.MockTransport(answer)))
    chunks=list(uncoil.wrap_openai(raw,client=recorder).chat.completions.create(model='test-model',messages=[],stream=True))
    assert chunks[-1].usage.total_tokens==11 and 'stream_options' not in bodies[0] and llms(recorder)[0]['inputTokens']==8

@pytest.mark.asyncio
async def test_async_openai_stream_gives_the_caller_the_same_chunks_as_without_uncoil():
    recorder=Recorder(); raw=AsyncOpenAI(api_key='test',http_client=httpx.AsyncClient(transport=usage_transport([])))
    async def ask(client): return [chunk.to_dict() async for chunk in await client.chat.completions.create(model='test-model',messages=[],stream=True)]
    assert await ask(raw)==await ask(uncoil.wrap_openai(raw,client=recorder))
    assert llms(recorder)[0]['inputTokens']==8

@pytest.mark.parametrize('setup',['wrap','init'])
@pytest.mark.parametrize('kind',['with_raw_response','with_streaming_response'])
def test_the_bytes_of_a_raw_openai_stream_are_the_same_as_without_uncoil(setup,kind):
    recorder=Recorder(); bodies=[]; raw=OpenAI(api_key='test',http_client=httpx.Client(transport=usage_transport(bodies)))
    def ask(client):
        reply=getattr(client.chat.completions,kind).create(model='test-model',messages=[],stream=True)
        if kind=='with_raw_response': return reply.http_response.read()
        with reply as body: return body.read()
    plain=ask(raw)
    assert ask(set_up(setup,raw,recorder))==plain and bodies[0]==bodies[1]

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
    recorder.ingest(runId="r1",spanType="llm_call",input="hi",output="ok",parentSpanId=None,traceName=None)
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

    assert json.loads(llms(recorder)[1]['output'])==[dict(type='tool_use',id='toolu_2',name='lookup',input=dict(q='x'))]
    with uncoil.wrap_anthropic(streamed,client=recorder).messages.stream(model='test-model',max_tokens=5,messages=[]) as stream: stream.get_final_message()
    assert [call['id'] for call in llms(recorder)[2]['metadata']['toolCalls']]==['toolu_2']


@pytest.mark.parametrize('setup',['wrap','init'])
def test_wrapped_objects_are_instances_of_the_providers_classes(setup):
    # Frameworks check the class of a client or a stream before they use it.
    recorder=Recorder(); raw=OpenAI(api_key='test',http_client=httpx.Client(transport=streaming_transport(chat_events())))
    client=set_up(setup,raw,recorder)
    assert isinstance(client,OpenAI) and isinstance(client.chat.completions,type(raw.chat.completions))
    stream=client.chat.completions.create(model='test-model',messages=[],stream=True)
    assert isinstance(stream,Stream) and not isinstance(stream,AsyncStream)
    list(stream)
    assert len(llms(recorder))==1
    claude=uncoil.wrap_anthropic(Anthropic(api_key='test',http_client=httpx.Client(transport=streaming_transport(message_events(),True))),client=recorder)
    with claude.messages.stream(model='test-model',max_tokens=5,messages=[]) as events:
        assert isinstance(events,MessageStream)
        list(events)
    models=_FakeModels([])
    assert isinstance(uncoil.wrap_google_genai(_FakeGenai(models)),_FakeGenai) and isinstance(uncoil.wrap_google_genai(_FakeGenai(models)).models,_FakeModels)



def test_tool_call_arguments_are_masked_and_follow_the_capture_settings():
    body=dict(MESSAGE,content=[dict(type='tool_use',id='t1',name='login',input=dict(note='password=hunter2secret',city='Oslo'))])
    def arguments(recorder,**options):
        raw=Anthropic(api_key='test',http_client=httpx.Client(transport=transport(body)))
        uncoil.wrap_anthropic(raw,client=recorder,**options).messages.create(model='test-model',max_tokens=5,messages=[])
        return llms(recorder)[0]['metadata']['toolCalls'][0].get('arguments')
    assert 'hunter2secret' not in arguments(Recorder()) and 'Oslo' in arguments(Recorder())
    assert 'Oslo' not in arguments(Recorder(redact=dict(fn=lambda text: text.replace('Oslo','[city]'))))
    assert arguments(Recorder(),capture_output=False) is None


class Answer(BaseModel):
    city: str


@pytest.mark.parametrize('setup',['wrap','init'])
@pytest.mark.parametrize('beta',[False,True])
def test_anthropic_parse_is_recorded_once(setup,beta):
    recorder=Recorder(); body=dict(MESSAGE,content=[dict(type='text',text='{"city":"Oslo"}')])
    raw=Anthropic(api_key='test',http_client=httpx.Client(transport=transport(body)))
    if setup=='init': uncoil.init(client=recorder)
    client=raw if setup=='init' else uncoil.wrap_anthropic(raw,client=recorder)
    reply=(client.beta.messages if beta else client.messages).parse(model='test-model',max_tokens=5,messages=[],output_format=Answer)
    assert reply.parsed_output==Answer(city='Oslo')
    step,=llms(recorder)
    assert (step['inputTokens'],step['outputTokens'])==(8,3) and 'Oslo' in step['output']


def test_a_copy_of_a_wrapped_client_is_recorded_too():
    recorder=Recorder()
    client=uncoil.wrap_openai(OpenAI(api_key='test',http_client=httpx.Client(transport=transport(CHAT))),client=recorder)
    assert client.with_options(timeout=3).chat.completions.create(model='test-model',messages=[]).id=='chat-test'
    claude=uncoil.wrap_anthropic(Anthropic(api_key='test',http_client=httpx.Client(transport=transport(MESSAGE))),client=recorder)
    assert claude.copy(max_retries=1).messages.create(model='test-model',max_tokens=5,messages=[]).id=='msg-test'
    assert len(llms(recorder))==2


@pytest.mark.parametrize('setup',['wrap','init'])
def test_every_model_call_of_the_anthropic_tool_runner_is_recorded(setup):
    @beta_tool
    def get_weather(city: str) -> str:
        """Weather in a city."""
        return 'sunny in '+city
    replies=[dict(MESSAGE,content=[dict(type='tool_use',id='t1',name='get_weather',input=dict(city='Oslo'))],stop_reason='tool_use'),MESSAGE]
    raw=Anthropic(api_key='test',http_client=httpx.Client(transport=httpx.MockTransport(lambda request: httpx.Response(200,json=replies.pop(0),request=request))))
    recorder=Recorder()
    if setup=='init': uncoil.init(client=recorder)
    client=raw if setup=='init' else uncoil.wrap_anthropic(raw,client=recorder)
    runner=client.beta.messages.tool_runner(model='test-model',max_tokens=5,messages=[dict(role='user',content='weather?')],tools=[get_weather])
    assert runner.until_done().content[0].text=='hello'
    assert [step['metadata']['finishReason'] for step in llms(recorder)]==['tool_use','end_turn']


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

def test_a_long_streamed_answer_keeps_its_end_and_says_how_much_was_left_out():
    recorder=Recorder()
    step=uncoil.integrations.Observation('openai','m',[],{'client':recorder})
    for i in range(4_000): step.collect({'choices':[{'delta':{'content':f'word{i} '}}]})
    step.finish()
    assert re.fullmatch(r'word0 .*… \[truncated \d+ chars\] ….* word3999 ',llms(recorder)[0]['output'])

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

def test_google_genai_reply_that_only_calls_a_tool_has_the_call_as_output():
    recorder = Recorder()
    reply = _gemini_reply([dict(function_call=dict(id='c1', name='get_weather', args=dict(city='Oslo')))])
    client = uncoil.wrap_google_genai(_FakeGenai(_FakeModels([reply])), client=recorder)
    client.models.generate_content(model='m', contents='hi')
    list(client.models.generate_content_stream(model='m', contents='hi'))
    assert [json.loads(span['output']) for span in llms(recorder)] == [[dict(type='function_call', id='c1', name='get_weather', args=dict(city='Oslo'))]] * 2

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
    recorder = Recorder(capture_images=True)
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


def test_google_genai_still_makes_a_call_whose_contents_cannot_be_recorded():
    recorder, contents = Recorder(), []
    contents.append(contents)
    client = uncoil.wrap_google_genai(_FakeGenai(_FakeModels([_gemini_reply([dict(text='hi')])])), client=recorder)
    client.models.generate_content(model='gemini-test', contents=contents)
    assert llms(recorder)[0]['output'] == 'hi'


def test_google_genai_says_that_chats_are_not_recorded():
    raw = _FakeGenai(_FakeModels([_gemini_reply([dict(text='hi')])]))
    raw.chats, raw.aio.chats = object(), object()
    client = uncoil.wrap_google_genai(raw, client=Recorder())
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter('default')
        client.models.generate_content(model='m', contents='x')
        assert not caught
        for _ in range(3): assert client.chats is raw.chats
        assert len(caught) == 1 and 'does not record calls through client.chats' in str(caught[0].message) and caught[0].filename == __file__
        assert client.aio.chats is raw.aio.chats and len(caught) == 2
        warnings.simplefilter('error')
        assert client.chats is raw.chats

def test_google_genai_says_when_it_cannot_record_the_object():
    # google-generativeai keeps generate_content on the model object itself.
    old = types.SimpleNamespace(generate_content=lambda contents: f'reply to {contents}')
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter('always')
        assert uncoil.wrap_google_genai(old).generate_content('hi') == 'reply to hi'
        assert len(caught) == 1 and 'records nothing for this object' in str(caught[0].message) and caught[0].filename == __file__
        client = uncoil.wrap_google_genai(_FakeGenai(_FakeModels([])))
        uncoil.wrap_google_genai(client)
        uncoil.wrap_google_genai(_FakeGenai(None, _FakeAsyncModels([])))
        assert len(caught) == 1
        warnings.simplefilter('error')
        assert uncoil.wrap_google_genai(old).generate_content('hi') == 'reply to hi'


def response_events():
    text=dict(type='output_text',text='',annotations=[])
    item=dict(type='message',id='m1',role='assistant',status='in_progress',content=[])
    return [dict(type='response.created',sequence_number=0,response=dict(RESPONSE,status='in_progress',output=[],usage=None)),dict(type='response.output_item.added',sequence_number=1,output_index=0,item=item),dict(type='response.content_part.added',sequence_number=2,output_index=0,item_id='m1',content_index=0,part=text),dict(type='response.output_text.delta',sequence_number=3,output_index=0,item_id='m1',content_index=0,delta='hello',logprobs=[]),dict(type='response.completed',sequence_number=4,response=dict(RESPONSE,output=[dict(item,status='completed',content=[dict(text,text='hello')])]))]

def stream_helper(kind, client):
    """`client.chat.completions.stream(...)`, the same under `client.beta`, or `client.responses.stream(...)`."""
    if kind=='responses': return client.responses.stream(model='test-model',input='hi')
    return (client.beta if kind=='beta' else client).chat.completions.stream(model='test-model',messages=[dict(role='user',content='hi')])
def helper_events(kind): return response_events() if kind=='responses' else chat_events()
def seen(stream): return [event.type for event in stream]

HELPERS=pytest.mark.parametrize('kind',['chat','beta','responses'])
SETUPS=pytest.mark.parametrize('setup',['wrap','init','both'])
def set_up(setup, raw, recorder):
    if setup!='wrap': uncoil.init(client=recorder)
    return raw if setup=='init' else uncoil.wrap_openai(raw,client=recorder)

@pytest.fixture(autouse=True)
def switched_off():
    yield
    uncoil.uninit()

@HELPERS
@SETUPS
def test_openai_stream_helper_is_recorded_once_and_unchanged(kind,setup):
    recorder=Recorder(); http=lambda: httpx.Client(transport=streaming_transport(helper_events(kind) if kind=='responses' else helper_events(kind)[:1]))
    with stream_helper(kind,OpenAI(api_key='test',http_client=http())) as plain: expected=(type(plain),seen(plain))
    raw=OpenAI(api_key='test',http_client=httpx.Client(transport=streaming_transport(helper_events(kind))))
    with stream_helper(kind,set_up(setup,raw,recorder)) as stream:
        # The usage chunk is counted but not turned into an event the caller never asked for.
        assert (type(stream),seen(stream))==expected
        final=stream.get_final_response().output_text if kind=='responses' else stream.get_final_completion().choices[0].message.content
    row,=llms(recorder)
    assert final=='hello' and row['output']=='hello' and row['modelId']=='test-model' and 'errorType' not in row
    assert row['inputTokens']>0 and row['outputTokens']>0
    raw.close()

def test_openai_stream_helper_keeps_usage_the_caller_asked_for():
    recorder=Recorder(); raw=OpenAI(api_key='test',http_client=httpx.Client(transport=streaming_transport(chat_events())))
    with uncoil.wrap_openai(raw,client=recorder).chat.completions.stream(model='test-model',messages=[],stream_options=dict(include_usage=True)) as stream:
        assert stream.get_final_completion().usage.total_tokens==11
    assert llms(recorder)[0]['inputTokens']==8
    raw.close()

@HELPERS
@SETUPS
def test_openai_stream_helper_left_early_ends_when_the_block_ends(kind,setup):
    recorder=Recorder(); raw=OpenAI(api_key='test',http_client=httpx.Client(transport=streaming_transport(helper_events(kind))))
    with stream_helper(kind,set_up(setup,raw,recorder)) as stream: next(stream)
    row,=llms(recorder)
    assert row['errorType']=='AbortError' and row['metadata']['cancelled'] is True
    raw.close()

@HELPERS
@SETUPS
def test_openai_stream_helper_error_is_recorded_and_raised(kind,setup):
    recorder=Recorder(); raw=OpenAI(api_key='test',max_retries=0,http_client=httpx.Client(transport=transport(dict(error=dict(message='bad')),400)))
    with pytest.raises(Exception) as error:
        with stream_helper(kind,set_up(setup,raw,recorder)): pass
    row,=llms(recorder)
    assert error.value.status_code==400 and row['errorType']=='BadRequestError' and row['metadata']['cancelled'] is False
    raw.close()

@HELPERS
@SETUPS
@pytest.mark.asyncio
async def test_async_openai_stream_helper(kind,setup):
    recorder=Recorder(); raw=AsyncOpenAI(api_key='test',http_client=httpx.AsyncClient(transport=streaming_transport(helper_events(kind))))
    client=set_up(setup,raw,recorder)
    async with stream_helper(kind,client) as stream: assert [event async for event in stream]
    async with stream_helper(kind,client) as stream:
        async for _ in stream: break
    whole,early=llms(recorder)
    assert whole['output']=='hello' and whole['inputTokens']>0 and 'errorType' not in whole
    assert early['metadata']['cancelled'] is True
    await raw.close()

def test_openai_stream_helper_stays_in_its_run_and_counts_as_a_step():
    recorder=Recorder(); raw=OpenAI(api_key='test',http_client=httpx.Client(transport=streaming_transport(chat_events())))
    client=uncoil.wrap_openai(raw,client=recorder)
    @uncoil.trace_agent(client=recorder,name='agent',guard=uncoil.GuardPolicy(max_steps=1))
    def agent():
        for _ in range(2):
            with stream_helper('chat',client) as stream: stream.until_done()
    with pytest.raises(uncoil.GuardStopError): agent()
    row,=llms(recorder)
    assert {span['runId'] for span in recorder.sent}=={row['runId']}
    raw.close()

@pytest.mark.parametrize('text,reason',[('{"text": "he','length'),('not json','stop')])
def test_openai_stream_helper_parse_failure_is_the_calls_own_error(text,reason):
    class Answer(BaseModel): text: str
    chunk=lambda delta,finish: dict(chat_events()[0],choices=[dict(index=0,delta=delta,finish_reason=finish)])
    recorder=Recorder(); raw=OpenAI(api_key='test',http_client=httpx.Client(transport=streaming_transport([chunk(dict(content=text),None),chunk({},reason),chat_events()[1]])))
    with pytest.raises(Exception) as raised:
        with uncoil.wrap_openai(raw,client=recorder).chat.completions.stream(model='test-model',messages=[],response_format=Answer) as stream: stream.until_done()
    row,=llms(recorder)
    assert type(raised.value).__name__==row['errorType'] and row['metadata']['cancelled'] is False
    assert row['output']==text and row['metadata']['finishReason']==reason
    raw.close()

def test_openai_stream_helper_ends_as_cancelled_when_the_callers_own_code_fails():
    recorder=Recorder(); raw=OpenAI(api_key='test',http_client=httpx.Client(transport=streaming_transport(chat_events())))
    with pytest.raises(KeyError):
        with stream_helper('chat',uncoil.wrap_openai(raw,client=recorder)) as stream:
            for _ in stream: raise KeyError('mine')
    row,=llms(recorder)
    assert row['errorType']=='AbortError' and row['output']=='hello'
    raw.close()

def test_openai_stream_helper_reading_a_stored_response_is_not_a_new_call():
    recorder=Recorder(); raw=OpenAI(api_key='test',http_client=httpx.Client(transport=streaming_transport(response_events())))
    with uncoil.wrap_openai(raw,client=recorder).responses.stream(response_id='r1') as stream: assert seen(stream)[-1]=='response.completed'
    assert recorder.sent==[]
    raw.close()

REFUSED=[(400,dict(error=dict(message='Unrecognized request argument supplied: stream_options'))),(422,dict(detail=[dict(loc=['body','stream_options'],msg='Extra inputs are not permitted')])),(400,None)]
def without_usage_option(status, reply, bodies):
    """A provider that does not know `stream_options` and refuses any request that has it."""
    def handler(request):
        bodies.append(json.loads(request.content))
        if 'stream_options' in bodies[-1]: return httpx.Response(status,json=reply) if reply else httpx.Response(status)
        return streaming_transport(chat_events()[:1]).handler(request)
    return httpx.MockTransport(handler)
def options_sent(bodies): return ['stream_options' in body for body in bodies]

@pytest.mark.parametrize('status,reply',REFUSED)
@pytest.mark.parametrize('kind',['chat','create'])
@SETUPS
def test_provider_that_refuses_the_usage_option_still_answers(kind,setup,status,reply):
    recorder=Recorder(); bodies=[]; ask=dict(model='refuses-%s-%s-%s-%s'%(kind,setup,status,bool(reply)),messages=[])
    raw=OpenAI(api_key='test',max_retries=0,http_client=httpx.Client(transport=without_usage_option(status,reply,bodies)))
    client=set_up(setup,raw,recorder)
    for _ in range(2):
        if kind=='chat':
            with client.chat.completions.stream(**ask) as stream: assert stream.get_final_completion().choices[0].message.content=='hello'
        else: assert [chunk.choices[0].delta.content for chunk in client.chat.completions.create(stream=True,**ask)]==['hello']
    # The first call is sent again without the option; the second one already leaves it out.
    assert options_sent(bodies)==[True,False,False]
    rows=llms(recorder)
    assert [(row['output'],row.get('inputTokens'),'errorType' in row) for row in rows]==[('hello',None,False)]*2
    raw.close()

@pytest.mark.parametrize('status,reply',REFUSED)
@pytest.mark.parametrize('kind',['chat','create'])
@SETUPS
@pytest.mark.asyncio
async def test_async_provider_that_refuses_the_usage_option_still_answers(kind,setup,status,reply):
    recorder=Recorder(); bodies=[]; ask=dict(model='refuses-async-%s-%s-%s-%s'%(kind,setup,status,bool(reply)),messages=[])
    raw=AsyncOpenAI(api_key='test',max_retries=0,http_client=httpx.AsyncClient(transport=without_usage_option(status,reply,bodies)))
    client=set_up(setup,raw,recorder)
    for _ in range(2):
        if kind=='chat':
            async with client.chat.completions.stream(**ask) as stream: assert (await stream.get_final_completion()).choices[0].message.content=='hello'
        else: assert [chunk.choices[0].delta.content async for chunk in await client.chat.completions.create(stream=True,**ask)]==['hello']
    assert options_sent(bodies)==[True,False,False]
    assert [(row['output'],'errorType' in row) for row in llms(recorder)]==[('hello',False)]*2
    await raw.close()

@pytest.mark.parametrize('own,status,message',[({},400,'Invalid schema'),({},500,'stream_options'),(dict(stream_options=dict(include_usage=True)),400,'Unknown field stream_options'),(dict(stream_options=dict(include_obfuscation=False)),400,'Unknown field stream_options')])
def test_other_refusals_and_the_callers_own_option_are_not_sent_again(own,status,message):
    recorder=Recorder(); bodies=[]
    raw=OpenAI(api_key='test',max_retries=0,http_client=httpx.Client(transport=httpx.MockTransport(lambda request: bodies.append(request) or httpx.Response(status,json=dict(error=dict(message=message))))))
    with pytest.raises(Exception,match=message):
        uncoil.wrap_openai(raw,client=recorder).chat.completions.create(model='own-option',messages=[],stream=True,**own)
    assert len(bodies)==1 and llms(recorder)[0]['errorType']
    raw.close()


class _Chunk:
    def __init__(self, **body): self.body = body
    def model_dump(self): return self.body

class _GroqCompletions:
    """The shape of Groq's client: `create` has no `stream_options`, and the counts ride on the last chunk under `x_groq`."""
    def __init__(self, asynchronous): self.asynchronous = asynchronous
    def create(self, *, model, messages, stream=False):
        chunks = [_Chunk(choices=[dict(delta=dict(content='hi'))]), _Chunk(choices=[dict(delta={}, finish_reason='stop')], x_groq=dict(usage=dict(prompt_tokens=8, completion_tokens=3)))]
        if not self.asynchronous: return (chunk for chunk in chunks)
        async def pieces():
            for chunk in chunks: yield chunk
        async def send(): return pieces()
        return send()

@pytest.mark.asyncio
@pytest.mark.parametrize('asynchronous', [False, True])
async def test_a_client_without_stream_options_streams_and_counts_its_tokens(asynchronous):
    recorder = Recorder()
    raw = SimpleNamespace(base_url='https://api.groq.com', chat=SimpleNamespace(completions=_GroqCompletions(asynchronous)))
    call = uncoil.wrap_openai(raw, client=recorder).chat.completions.create(model='test-model', messages=[], stream=True)
    chunks = [chunk async for chunk in await call] if asynchronous else list(call)
    step = llms(recorder)[0]
    assert len(chunks) == 2 and (step['output'], step['inputTokens'], step['outputTokens']) == ('hi', 8, 3)

@pytest.mark.asyncio
@pytest.mark.parametrize('asynchronous', [False, True])
async def test_anthropics_refusal_to_send_without_streaming_is_no_failed_step_inside_a_run(asynchronous):
    """Pydantic AI tries a plain call first and streams when the library refuses it. Nothing was sent."""
    recorder = Recorder()
    kind, http = (AsyncAnthropic, httpx.AsyncClient) if asynchronous else (Anthropic, httpx.Client)
    wrapped = uncoil.wrap_anthropic(kind(api_key='test', http_client=http(transport=transport(MESSAGE))), client=recorder)
    async def ask():
        result = wrapped.messages.create(model='test-model', max_tokens=100_000, messages=[])
        return await result if asynchronous else result
    watched = set(uncoil._unfinished._open)  # other tests can leave a step open
    with uncoil.span('run', type='agent', client=recorder):
        guard = uncoil.guard.SpendGuard(uncoil.GuardPolicy(max_steps=1))
        token = uncoil.guard._current.set(guard)
        try:
            for _ in range(2):  # a refused call does not use up the guard's only step
                with pytest.raises(ValueError, match='Streaming is required'): await ask()
        finally: uncoil.guard._current.reset(token)
    assert [step['spanType'] for step in recorder.sent] == ['run_end']
    assert set(uncoil._unfinished._open) <= watched
    # With no run around it the step is all there is to see of the failure.
    with pytest.raises(ValueError, match='Streaming is required'): await ask()
    assert llms(recorder)[0]['errorType'] == 'ValueError'


def delta_chunk(**choice): return dict(id='a',object='chat.completion.chunk',created=1,model='test-model',choices=[dict(index=0,**choice)])

@pytest.mark.parametrize('asynchronous',[False,True])
@pytest.mark.parametrize('setup',['wrap','init'])
@pytest.mark.parametrize('odd,text,arguments',[
    (delta_chunk(finish_reason=None),'hello',None),
    (delta_chunk(delta=None),'hello',None),
    (delta_chunk(delta=dict(content=[dict(type='thinking',thinking=[]),dict(type='text',text='Oh, ')])),'Oh, hello',None),
    (delta_chunk(delta=dict(tool_calls=[dict(index=0,id='c1',function=dict(name='look',arguments=dict(q=1)))])),'hello','{"q": 1}'),
    (delta_chunk(delta=dict(tool_calls=[None,dict(index=None,id='c1',function=dict(name='look',arguments='{}'))])),'hello','{}'),
    (dict(delta_chunk(delta=dict(content='lost')),usage=dict(prompt_tokens='n/a')),'hello',None),
],ids=['no delta','null delta','content list','arguments object','null tool part','unreadable usage'])
@pytest.mark.asyncio
async def test_an_unusual_stream_chunk_reaches_the_caller_and_the_rest_is_recorded(odd,text,arguments,setup,asynchronous):
    recorder=Recorder(); network=streaming_transport([odd,*chat_events()]); request=dict(model='test-model',messages=[],stream=True,stream_options=dict(include_usage=True))
    async def read(wrap):
        if asynchronous: return [chunk async for chunk in await wrap(AsyncOpenAI(api_key='test',http_client=httpx.AsyncClient(transport=network))).chat.completions.create(**request)]
        return list(wrap(OpenAI(api_key='test',http_client=httpx.Client(transport=network))).chat.completions.create(**request))
    plain=await read(lambda raw: raw)
    assert await read(lambda raw: set_up(setup,raw,recorder))==plain and len(plain)==3
    step,=llms(recorder)
    assert step['outputTokens']==3 and 'errorType' not in step
    if arguments is None: assert step['output']==text
    else:
        message=json.loads(step['output'])[0]['message']
        assert message['content']==text and message['tool_calls'][0]['function']==dict(name='look',arguments=arguments)

@pytest.mark.asyncio
async def test_an_unusual_gemini_reply_or_chunk_reaches_the_caller():
    recorder=Recorder(); odd=dict(_gemini_reply([dict(text='Hi')]),usage_metadata=dict(prompt_token_count='n/a'))
    client=uncoil.wrap_google_genai(_FakeGenai(_FakeModels([odd]),_FakeAsyncModels([odd])),client=recorder)
    assert client.models.generate_content(model='m',contents='x') is odd
    assert list(client.models.generate_content_stream(model='m',contents='x'))==[odd]
    assert [chunk async for chunk in await client.aio.models.generate_content_stream(model='m',contents='x')]==[odd]
    assert [step['output'] for step in llms(recorder)]==['Hi']*3


@pytest.mark.parametrize('wrap,make,reply,ask',[
    (uncoil.wrap_openai,OpenAI,CHAT,lambda client: client.chat.completions.create(model='test-model',messages=[])),
    (uncoil.wrap_anthropic,Anthropic,MESSAGE,lambda client: client.messages.create(model='test-model',max_tokens=5,messages=[])),
],ids=['openai','anthropic'])
def test_settings_changed_on_a_wrapped_client_or_its_copy_are_used(wrap,make,reply,ask):
    recorder=Recorder(); keys=[]
    def answer(request):
        keys.append(request.headers.get('x-api-key') or request.headers['authorization'][len('Bearer '):])
        return httpx.Response(200,json=reply,request=request)
    client=wrap(make(api_key='A',http_client=httpx.Client(transport=httpx.MockTransport(answer))),client=recorder)
    copied=copy.copy(client)
    copied.api_key='C'
    ask(client); client.api_key='B'; ask(client); ask(client.with_options(timeout=3)); ask(copied)
    assert keys==['A','B','B','C'] and len(llms(recorder))==4
    client.added=1
    del client.added
    assert not hasattr(client,'added')

def test_a_method_replaced_on_a_wrapped_client_is_used_and_recorded_once(monkeypatch):
    recorder=Recorder(); client=uncoil.wrap_openai(OpenAI(api_key='A',http_client=httpx.Client(transport=transport(CHAT))),client=recorder)
    recorded=client.chat.completions.create; seen=[]
    with monkeypatch.context() as patch:
        patch.setattr(client.chat.completions,'create',lambda **request: seen.append(1) or recorded(**request))
        patch.setattr(client,'chat',client.chat)
        client.chat.completions.create(model='test-model',messages=[])
    client.chat.completions.create(model='test-model',messages=[])
    assert len(seen)==1 and len(llms(recorder))==2


@pytest.mark.parametrize('beta',[False,True])
@pytest.mark.parametrize('setup',['wrap','init'])
@pytest.mark.asyncio
async def test_an_async_stream_helper_that_another_tracing_tool_wrapped_still_works(monkeypatch,setup,beta):
    class StandIn:
        """Like Datadog's: it stands in for a stream and for the manager that opens one, so it can always be iterated."""
        __class__=property(lambda self: type(self.wrapped))
        def __init__(self,wrapped): self.wrapped=wrapped
        def __getattr__(self,key): return getattr(self.wrapped,key)
        async def __aiter__(self):
            async for event in self.wrapped: yield event
        async def __aenter__(self): return StandIn(await self.wrapped.__aenter__())
        async def __aexit__(self,*error): return await self.wrapped.__aexit__(*error)
    recorder=Recorder(); raw=AsyncAnthropic(api_key='test',http_client=httpx.AsyncClient(transport=streaming_transport(message_events(),True)))
    resource=type(raw.beta.messages if beta else raw.messages); stream=resource.stream
    monkeypatch.setattr(resource,'stream',lambda *args,**kwargs: StandIn(stream(*args,**kwargs)))
    if setup=='init': uncoil.init(client=recorder)
    client=raw if setup=='init' else uncoil.wrap_anthropic(raw,client=recorder)
    async with (client.beta if beta else client).messages.stream(model='test-model',max_tokens=5,messages=[]) as events:
        assert [text async for text in events.text_stream]==['hello']
    step,=llms(recorder)
    assert step['output']=='hello' and step['outputTokens']==3 and 'errorType' not in step
