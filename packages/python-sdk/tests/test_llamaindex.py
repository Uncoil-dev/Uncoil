import pytest

import uncoil
from test_steps import Recorder

from llama_index.core.instrumentation import get_dispatcher
from llama_index.core.llms import CustomLLM, CompletionResponse, CompletionResponseGen, LLMMetadata, ChatMessage
from llama_index.core.llms.callbacks import llm_completion_callback
from llama_index.core.base.llms.types import ChatResponse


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


def test_instrumenting_twice_records_each_step_once(recorder):
    uncoil.llamaindex_instrument(client=recorder)
    UsageLLM().complete("q")
    assert len(recorder.sent) == 1
