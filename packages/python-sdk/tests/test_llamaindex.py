import asyncio
import gc
import json
import threading

import httpx
import openai
import pytest

import uncoil
from test_steps import Recorder

from llama_index.core import Document, SummaryIndex
from llama_index.core.instrumentation import get_dispatcher
from llama_index.core.llms import CustomLLM, CompletionResponse, CompletionResponseGen, LLMMetadata, ChatMessage
from llama_index.core.llms.callbacks import llm_chat_callback, llm_completion_callback
from llama_index.core.base.llms.types import ChatResponse
from llama_index.llms.openai import OpenAI as RealOpenAI


@pytest.fixture(autouse=True)
def all_text(monkeypatch):
    """These tests look at text that is only sent with this setting on. test_all_text.py covers the default."""
    monkeypatch.setenv("UNCOIL_CAPTURE_ALL_TEXT", "true")


class UsageLLM(CustomLLM):
    boom: bool = False
    usage: dict = {"prompt_tokens": 5, "completion_tokens": 2}

    @property
    def metadata(self): return LLMMetadata(model_name="demo-model")

    @llm_completion_callback()
    def complete(self, prompt, formatted=False, **kwargs):
        if self.boom: raise ValueError("model unavailable")
        return CompletionResponse(text="hi " + prompt, raw={"model": "demo-model-2026", "usage": self.usage})

    @llm_completion_callback()
    def stream_complete(self, prompt, formatted=False, **kwargs) -> CompletionResponseGen:
        yield CompletionResponse(text="x", delta="x")


@pytest.fixture
def recorder():
    dispatcher = get_dispatcher()
    before = (list(dispatcher.span_handlers), list(dispatcher.event_handlers))
    recorder = Recorder()
    uncoil.llamaindex_instrument(client=recorder)
    yield recorder
    dispatcher.span_handlers[:], dispatcher.event_handlers[:] = before


def test_llm_call_records_model_usage_and_a_root(recorder):
    UsageLLM().complete("question")
    llm, = recorder.sent  # a standalone call is its own root
    assert llm["spanType"] == "run_end" and llm["modelId"] == "demo-model-2026"
    assert (llm["inputTokens"], llm["outputTokens"]) == (5, 2)
    assert "question" in llm["input"]


@pytest.mark.parametrize("usage", [
    {"input_tokens": 8, "output_tokens": 2, "cache_read_input_tokens": 4, "cache_creation_input_tokens": 3},
    {"prompt_tokens": 15, "completion_tokens": 2, "cache_read_input_tokens": 4, "cache_creation_input_tokens": 3},
])
def test_cached_tokens_are_counted_once(recorder, usage):
    UsageLLM(usage=usage).complete("question")
    llm, = recorder.sent
    assert (llm["inputTokens"], llm["outputTokens"]) == (15, 2)


def test_failed_llm_call_ends_the_run_as_an_error(recorder):
    with pytest.raises(ValueError):
        UsageLLM(boom=True).complete("q")
    span, = recorder.sent
    assert span["spanType"] == "error" and span["errorType"] == "ValueError"


def test_calls_inside_trace_agent_join_that_run(recorder):
    @uncoil.trace_agent(client=recorder)
    def agent():
        UsageLLM().complete("q")

    agent()
    llm, = [s for s in recorder.sent if s["spanType"] == "llm_call"]
    root, = [s for s in recorder.sent if s["spanType"] == "run_end"]
    assert llm["runId"] == root["runId"] and llm["parentSpanId"] == root["spanId"]


def test_a_limit_warns_and_keeps_the_answer(recorder, capsys):
    @uncoil.trace_agent(client=recorder, guard=uncoil.GuardPolicy(max_steps=2))
    def agent(): return [UsageLLM().complete(str(i)).text for i in range(4)]

    assert agent() == ["hi 0", "hi 1", "hi 2", "hi 3"]
    assert "LlamaIndex cannot be stopped" in capsys.readouterr().err
    assert len([s for s in recorder.sent if s["spanType"] == "llm_call"]) == 4


def test_instrumenting_twice_records_each_step_once(recorder):
    uncoil.llamaindex_instrument(client=recorder)
    UsageLLM().complete("q")
    assert len(recorder.sent) == 1


class OpenAI(UsageLLM):
    """A provider whose class name does not say it is an LLM, and whose streams report tokens in the last piece."""
    fail_midway: bool = False

    @llm_chat_callback()
    async def astream_chat(self, messages, **kwargs):
        async def pieces():
            yield ChatResponse(message=ChatMessage(role="assistant", content="hel"), delta="hel")
            if self.fail_midway: raise ConnectionError("model went away")
            yield ChatResponse(message=ChatMessage(role="assistant", content="hello"), delta="lo", raw={"model": "demo-model-2026", "usage": {"prompt_tokens": 5, "completion_tokens": 2}})
        return pieces()

    @llm_chat_callback()
    def chat(self, messages, **kwargs):
        reply = self.complete("nested")
        return ChatResponse(message=ChatMessage(role="assistant", content=reply.text), raw=reply.raw)


def read(llm, pieces=None):
    async def main():
        stream = await llm.astream_chat([ChatMessage(role="user", content="hi")])
        async for _ in stream:
            if pieces == 1:
                await stream.aclose()
                break
    asyncio.run(main())


def test_a_streamed_answer_is_a_model_call_with_its_tokens(recorder):
    @uncoil.trace_agent(client=recorder)
    def agent(): read(OpenAI())

    agent()
    llm, root = recorder.sent
    assert (llm["spanType"], llm["modelId"], llm["inputTokens"], llm["outputTokens"]) == ("llm_call", "demo-model-2026", 5, 2)
    assert "hello" in llm["output"] and llm["runId"] == root["runId"] and root["spanType"] == "run_end"


def test_a_stream_that_breaks_is_a_failed_step(recorder):
    with pytest.raises(ConnectionError): read(OpenAI(fail_midway=True))
    llm, = recorder.sent
    assert (llm["spanType"], llm["errorType"], llm["errorMessage"]) == ("error", "ConnectionError", "model went away")


def test_a_stream_nobody_finishes_reading_still_ends_its_step(recorder):
    read(OpenAI(), pieces=1)
    async def never_read(): await OpenAI().astream_chat([])
    asyncio.run(never_read())
    gc.collect()
    assert [span["spanType"] for span in recorder.sent] == ["run_end", "run_end"]


def test_a_call_built_on_another_call_counts_its_tokens_once(recorder):
    OpenAI().chat([ChatMessage(role="user", content="hi")])
    assert [(span["spanType"], span.get("inputTokens", 0)) for span in recorder.sent] == [("llm_call", 5), ("run_end", 0)]


def test_a_method_that_hands_on_a_stream_ends_with_it(recorder):
    class Wrapper(OpenAI):
        async def astream_chat(self, messages, **kwargs): return await super().astream_chat(messages, **kwargs)

    read(Wrapper())
    llm, root = recorder.sent
    assert (llm["spanType"], llm["inputTokens"], root["spanType"], root.get("inputTokens", 0)) == ("llm_call", 5, "run_end", 0)
    assert "hello" in root["output"]


def test_cancelling_the_task_that_reads_a_stream_is_not_a_failure(recorder):
    class Slow(OpenAI):
        @llm_chat_callback()
        async def astream_chat(self, messages, **kwargs):
            async def pieces():
                yield ChatResponse(message=ChatMessage(role="assistant", content="hel"), delta="hel")
                await asyncio.sleep(60)
            return pieces()

    async def main():
        started = asyncio.Event()
        async def reader():
            async for _ in await Slow().astream_chat([]): started.set()
        task = asyncio.create_task(reader())
        await started.wait()
        task.cancel()
        with pytest.raises(asyncio.CancelledError): await task

    asyncio.run(main())
    assert [span["spanType"] for span in recorder.sent] == ["run_end"]


@pytest.mark.parametrize("sync_address, async_address, options, asked", [
    (None, None, {}, True),
    ("https://eu.api.openai.com/v1", None, {}, True),
    (None, None, {"stream_usage": False}, False),
    ("http://my-proxy.test/v1", None, {}, False),
    # The option would stay on the LLM for its async calls, which go to another server.
    (None, "http://my-proxy.test/v1", {}, False),
])
def test_only_openai_itself_is_asked_for_the_tokens_of_a_stream(recorder, sync_address, async_address, options, asked):
    uncoil.llamaindex_instrument(client=recorder, **options)
    bodies = []

    def answer(request):
        bodies.append(json.loads(request.content))
        piece = {"id": "1", "object": "chat.completion.chunk", "created": 1, "model": "gpt-4o-mini"}
        pieces = [{**piece, "choices": [{"index": 0, "finish_reason": "stop", "delta": {"role": "assistant", "content": "hello"}}]}]
        if "stream_options" in bodies[-1]: pieces.append({**piece, "choices": [], "usage": {"prompt_tokens": 5, "completion_tokens": 2, "total_tokens": 7}})
        return httpx.Response(200, headers={"content-type": "text/event-stream"}, text="".join("data: %s\n\n" % json.dumps(p) for p in pieces) + "data: [DONE]\n\n")

    web = httpx.Client(transport=httpx.MockTransport(answer))
    llm = RealOpenAI(model="gpt-4o-mini", api_key="k", http_client=web,
                     openai_client=openai.OpenAI(api_key="k", base_url=sync_address, http_client=web) if sync_address else None,
                     async_openai_client=openai.AsyncOpenAI(api_key="k", base_url=async_address) if async_address else None)
    assert "".join(piece.delta for piece in llm.stream_chat([ChatMessage(role="user", content="hi")])) == "hello"
    step, = recorder.sent
    assert ("stream_options" in bodies[0], step.get("inputTokens")) == ((True, 5) if asked else (False, None))


def test_an_agent_run_shows_the_question_the_tool_and_the_call_that_asked_for_it(recorder):
    from llama_index.core.agent.workflow import FunctionAgent

    def get_order(order_id: str) -> str:
        """Look up an order."""
        return "shipped"

    def answer(request):
        asked = any(message["role"] == "tool" for message in json.loads(request.content)["messages"])
        call = {"id": "call_1", "type": "function", "function": {"name": "get_order", "arguments": '{"order_id": "A1"}'}}
        message = {"role": "assistant", "content": "It shipped."} if asked else {"role": "assistant", "content": None, "tool_calls": [call]}
        return httpx.Response(200, json={"id": "1", "object": "chat.completion", "created": 1, "model": "gpt-4o-mini",
                                         "choices": [{"index": 0, "finish_reason": "stop", "message": message}], "usage": {"prompt_tokens": 5, "completion_tokens": 2, "total_tokens": 7}})

    async def ask():
        llm = RealOpenAI(model="gpt-4o-mini", api_key="k", async_http_client=httpx.AsyncClient(transport=httpx.MockTransport(answer)))
        return str(await FunctionAgent(tools=[get_order], llm=llm, streaming=False).run("Where is order A1?"))

    assert asyncio.run(ask()) == "It shipped."
    tool, = [step for step in recorder.sent if step["spanType"] == "tool_call"]
    assert tool["toolName"] == "get_order" and "A1" in tool["input"] and "shipped" in tool["output"]
    root, = [step for step in recorder.sent if step["spanType"] == "run_end"]
    assert json.loads(root["input"])["user_msg"] == "Where is order A1?" and "init_state" not in root["input"]
    first, last = [step for step in recorder.sent if step["spanType"] == "llm_call"]
    assert "get_order" in first["output"] and "order_id" in first["output"]
    assert "It shipped." in last["output"]


def test_a_workflow_run_shows_what_it_was_started_with(recorder):
    from llama_index.core.workflow import StartEvent, StopEvent, Workflow, step

    class Unreadable(StartEvent):
        def model_dump(self, **kwargs): raise ValueError("no")

    class Plain(Workflow):
        @step
        async def go(self, ev: StartEvent) -> StopEvent: return StopEvent(result="done")

    class Odd(Workflow):
        @step
        async def go(self, ev: Unreadable) -> StopEvent: return StopEvent(result="done")

    async def main():
        await Plain().run(topic="cats", limit=None)
        await Odd().run()

    asyncio.run(main())
    plain, odd = [span for span in recorder.sent if span["spanType"] == "run_end"]
    assert json.loads(plain["input"]) == {"topic": "cats"}
    assert odd["toolName"] == "Odd.run"


def test_a_tool_stays_a_tool_whatever_its_name_or_model_calls(recorder):
    from llama_index.core.tools import FunctionTool
    tool = FunctionTool.from_defaults(lambda: str(UsageLLM().complete("q")), name="docs.complete", description="d")
    with uncoil.span("run", type="agent", client=recorder): tool.call()
    assert [span["spanType"] for span in recorder.sent if span["toolName"] == "docs.complete"] == ["tool_call"]


def test_a_dropped_stream_cannot_hang_the_sdk(recorder):
    sent = []

    class Client(uncoil.UncoilClient):
        def _post_span(self, span):
            sent.append(span["spanType"])
            return True

    client = Client(api_key="uncoil_sk_live_eu_test", spool=False)
    uncoil.llamaindex_instrument(client=client)

    def collect_while_sending():
        cycle = [UsageLLM().stream_complete("q")]
        cycle.append(cycle)
        del cycle
        with client._sender_lock: gc.collect()

    gc.disable()
    try:
        thread = threading.Thread(target=collect_while_sending, daemon=True)
        thread.start()
        thread.join(10)
        assert not thread.is_alive()
    finally: gc.enable()
    assert client.flush(5) and sent == ["run_end"]


class Down(UsageLLM):
    @llm_completion_callback()
    def stream_complete(self, prompt, formatted=False, **kwargs) -> CompletionResponseGen:
        yield CompletionResponse(text="a", delta="a")
        raise ValueError("model unavailable")


def ask(llm, asynchronous):
    index = SummaryIndex.from_documents([Document(text="refunds take a week")])
    engine = index.as_query_engine(llm=llm, streaming=True, use_async=asynchronous)
    return engine.aquery("refunds?") if asynchronous else engine.query("refunds?")


class Pieces(UsageLLM):
    @llm_completion_callback()
    def stream_complete(self, prompt, formatted=False, **kwargs) -> CompletionResponseGen:
        for piece in ("one", "two"): yield CompletionResponse(text=piece, delta=piece)


@pytest.mark.parametrize("asynchronous", [False, True])
@pytest.mark.parametrize("plain_decorator", [False, True])
def test_recording_a_streaming_response_leaves_its_stream_to_the_caller(recorder, plain_decorator, asynchronous):
    """Its str() reads the stream. Plain `trace_agent` meets the same object, also with a guard."""
    if plain_decorator: get_dispatcher().span_handlers.clear(), get_dispatcher().event_handlers.clear()  # no instrumentation
    async def run():
        async def answer(llm):
            if not plain_decorator: return await ask(llm, True) if asynchronous else ask(llm, False)
            @uncoil.trace_agent(client=recorder, guard=uncoil.GuardPolicy(max_steps=20))
            async def agent(): return await ask(llm, True) if asynchronous else ask(llm, False)
            return await agent()

        async def read(response):
            if asynchronous: return [piece async for piece in response.async_response_gen()]
            return list(response.response_gen)

        assert await read(await answer(Pieces())) == ["one", "two"]
        with pytest.raises(ValueError, match="model unavailable"): await read(await answer(Down()))

    asyncio.run(run())


def test_a_chat_reply_that_is_still_streaming_is_not_read_to_record_it():
    from llama_index.core.chat_engine.types import StreamingAgentChatResponse
    reply = StreamingAgentChatResponse(chat_stream=iter([]))
    reply.put_in_queue("hello")
    reply.is_done = True
    recorder = Recorder()
    with uncoil.span("run", client=recorder) as step: step.set_output({"reply": reply})
    assert reply.queue.qsize() == 1 and "[streamed answer not read]" in recorder.sent[0]["output"]


def test_a_guard_leaves_a_stream_inside_a_tool_result_to_the_caller(recorder):
    get_dispatcher().span_handlers.clear(), get_dispatcher().event_handlers.clear()  # no instrumentation
    tools = uncoil.trace_tools({"ask": lambda: (ask(Pieces(), False), 1)}, client=recorder)

    @uncoil.trace_agent(client=recorder, guard=uncoil.GuardPolicy(max_steps=20))
    def agent(): return [tools["ask"]() for _ in range(6)]  # each answer is new, so the same call six times is no loop

    for answer, _ in agent(): assert list(answer.response_gen) == ["one", "two"]
