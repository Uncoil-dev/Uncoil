import json

import pytest

import uncoil
from test_steps import Recorder

smolagents = pytest.importorskip("smolagents")
models = pytest.importorskip("smolagents.models")
ChatMessage, ChatMessageToolCall, ChatMessageToolCallFunction = models.ChatMessage, models.ChatMessageToolCall, models.ChatMessageToolCallFunction
Model, Tool, ToolCallingAgent = smolagents.Model, smolagents.Tool, smolagents.ToolCallingAgent
TokenUsage = pytest.importorskip("smolagents.monitoring").TokenUsage


@pytest.fixture(autouse=True)
def all_text(monkeypatch):
    """These tests look at text that is only sent with this setting on. test_all_text.py covers the default."""
    monkeypatch.setenv("UNCOIL_CAPTURE_ALL_TEXT", "true")


class Adder(Tool):
    name = "add"
    description = "Add two numbers."
    inputs = {"a": {"type": "integer", "description": "first"}, "b": {"type": "integer", "description": "second"}}
    output_type = "integer"

    def forward(self, a, b):
        return a + b


class Scripted(Model):
    """A model that first calls the add tool, then gives a final answer."""

    def __init__(self):
        super().__init__(model_id="scripted-1")
        self.calls = 0

    def generate(self, messages, **kwargs):
        self.calls += 1
        name, args = ("add", {"a": 2, "b": 3}) if self.calls == 1 else ("final_answer", {"answer": "5"})
        call = ChatMessageToolCall(id="c%d" % self.calls, type="function", function=ChatMessageToolCallFunction(name=name, arguments=args))
        return ChatMessage(role="assistant", content=None, tool_calls=[call], token_usage=TokenUsage(input_tokens=10, output_tokens=4))


def test_agent_run_records_steps_tools_and_one_root():
    recorder = Recorder()
    callback = uncoil.smolagents_callback(client=recorder, name="calc")
    agent = ToolCallingAgent(tools=[Adder()], model=Scripted(), step_callbacks=callback.step_callbacks, max_steps=3)
    assert agent.run("what is 2 + 3?") == "5"

    kinds = [s["spanType"] for s in recorder.sent]
    assert kinds.count("run_end") == 1 and kinds.count("llm_call") == 2
    root = next(s for s in recorder.sent if s["spanType"] == "run_end")
    tools = {s["toolName"]: s for s in recorder.sent if s["spanType"] == "tool_call"}
    llm = [s for s in recorder.sent if s["spanType"] == "llm_call"]
    assert tools["add"]["input"] == "{\"a\": 2, \"b\": 3}" and "5" in tools["add"]["output"]
    assert (llm[0]["modelId"], llm[0]["inputTokens"], llm[0]["outputTokens"]) == ("scripted-1", 10, 4)
    assert root["output"] == "5" and root["toolName"] == "ToolCallingAgent"
    assert {s["runId"] for s in recorder.sent} == {root["runId"]}
    assert all(s["parentSpanId"] == root["spanId"] for s in recorder.sent if s is not root)
    assert callback.runs == {}


def test_reaching_max_steps_ends_the_run_with_an_error():
    recorder = Recorder()
    callback = uncoil.smolagents_callback(client=recorder)

    class Looping(Scripted):
        def generate(self, messages, **kwargs):
            self.calls += 1
            call = ChatMessageToolCall(id="c%d" % self.calls, type="function", function=ChatMessageToolCallFunction(name="add", arguments={"a": 1, "b": 1}))
            return ChatMessage(role="assistant", content="working", tool_calls=[call])

    agent = ToolCallingAgent(tools=[Adder()], model=Looping(), step_callbacks=callback.step_callbacks, max_steps=1)
    agent.run("loop")
    roots = [s for s in recorder.sent if s["spanType"] in ("run_end", "error")]
    assert len(roots) == 1 and callback.runs == {}
    assert any("max steps" in (s.get("errorMessage") or "").lower() for s in recorder.sent)


class Failing(Adder):
    def forward(self, a, b):
        if a == 2: raise TimeoutError("503 upstream")
        return a + b


def test_a_failing_tool_is_recorded_on_the_tool_and_the_run_recovers():
    recorder = Recorder()

    class Retrying(Scripted):
        def generate(self, messages, **kwargs):
            self.calls += 1
            wanted = {1: [("add", {"a": 1, "b": 1}), ("add", {"a": 2, "b": 3})], 2: [("add", {"a": 3, "b": 2})]}.get(self.calls, [("final_answer", {"answer": "5"})])
            calls = [ChatMessageToolCall(id="c%d%d" % (self.calls, i), type="function", function=ChatMessageToolCallFunction(name=name, arguments=args)) for i, (name, args) in enumerate(wanted)]
            return ChatMessage(role="assistant", content=None, tool_calls=calls)

    agent = ToolCallingAgent(tools=[Failing()], model=Retrying(), step_callbacks=uncoil.smolagents_callback(client=recorder).step_callbacks, max_steps=4)
    assert agent.run("what is 2 + 3?") == "5"
    first, fine, failed = recorder.sent[:3]
    assert (first["spanType"], "errorType" in first) == ("llm_call", False)
    assert json.loads(first["output"])[1] == {"type": "function", "id": "c11", "function": {"name": "add", "arguments": {"a": 2, "b": 3}}}
    assert (fine["toolName"], json.loads(fine["input"]), "errorType" in fine) == ("add", {"a": 1, "b": 1}, False)
    assert (failed["toolName"], json.loads(failed["input"]), failed["errorType"], failed["errorMessage"]) == ("add", {"a": 2, "b": 3}, "TimeoutError", "503 upstream")
    assert [s["spanType"] for s in recorder.sent].count("run_end") == 1 and recorder.sent[-1]["spanType"] == "run_end"


@pytest.mark.parametrize("stream", [False, True])
def test_a_model_that_fails_ends_the_run_with_its_error(stream):
    recorder = Recorder()
    callback = uncoil.smolagents_callback(client=recorder)

    class Down(Scripted):
        def generate(self, messages, **kwargs):
            raise ConnectionError("model is down")

    def ask(model):
        agent = ToolCallingAgent(tools=[Adder()], model=model, step_callbacks=callback.step_callbacks, max_steps=3)
        return list(agent.run("what is 2 + 3?", stream=True)) if stream else agent.run("what is 2 + 3?")

    try:
        ask(Down())
    except smolagents.AgentError:
        # The error being handled here belongs to the first run, not to this one.
        ask(Scripted())
    model, root, *second = recorder.sent
    assert (model["spanType"], model["errorType"], model["errorMessage"]) == ("llm_call", "ConnectionError", "model is down")
    assert (root["spanType"], root["errorType"], root["runId"]) == ("error", "ConnectionError", model["runId"])
    assert not any("errorType" in step for step in second) and second[-1]["spanType"] == "run_end"
    assert callback.runs == {}


@pytest.mark.parametrize("on", [False, True])
def test_a_step_with_a_failed_tool_keeps_its_text_and_error_and_holds_back_the_arguments(on):
    recorder = Recorder(capture_all_text=on)

    class Thinking(Scripted):
        def generate(self, messages, **kwargs):
            message = super().generate(messages, **kwargs)
            message.content = "I will add them"
            return message

    agent = ToolCallingAgent(tools=[Failing()], model=Thinking(), step_callbacks=uncoil.smolagents_callback(client=recorder).step_callbacks, max_steps=3)
    agent.run("what is 2 + 3?")
    model, tool = recorder.sent[:2]
    assert (model["output"], tool["errorMessage"]) == ("I will add them", "503 upstream")
    assert ("3" in str(tool["input"])) is on


def test_input_capture_off_leaves_the_arguments_out_of_the_models_step():
    recorder = Recorder()
    callback = uncoil.smolagents_callback(client=recorder, capture_input=False)
    ToolCallingAgent(tools=[Adder()], model=Scripted(), step_callbacks=callback.step_callbacks, max_steps=3).run("hi")
    assert json.loads(recorder.sent[0]["output"]) == [{"type": "function", "id": "c1", "function": {"name": "add"}}]


def test_a_planning_step_belongs_to_the_run_of_the_steps_after_it():
    recorder = Recorder()

    class Planning(Scripted):
        def generate(self, messages, stop_sequences=None, **kwargs):
            if not kwargs.get("tools_to_call_from"): return ChatMessage(role="assistant", content="plan", token_usage=TokenUsage(input_tokens=3, output_tokens=1))
            return super().generate(messages, **kwargs)

    callback = uncoil.smolagents_callback(client=recorder)
    ToolCallingAgent(tools=[Adder()], model=Planning(), step_callbacks=callback.step_callbacks, max_steps=3, planning_interval=5).run("2 + 3?")
    assert [s["spanType"] for s in recorder.sent].count("run_end") == 1 and not any("errorType" in s for s in recorder.sent)
    assert len({s["runId"] for s in recorder.sent}) == 1 and callback.runs == {}


@pytest.mark.parametrize("prompt_tokens, details", [(10, {"cached_tokens": 6}), (99, None)])
def test_cached_tokens_come_from_the_providers_reply_when_its_totals_match(prompt_tokens, details):
    recorder = Recorder()

    class Cached(Scripted):
        def generate(self, messages, **kwargs):
            message = super().generate(messages, **kwargs)
            message.raw = {"usage": {"prompt_tokens": prompt_tokens, "completion_tokens": 4, "prompt_tokens_details": {"cached_tokens": 6}}}
            return message

    ToolCallingAgent(tools=[Adder()], model=Cached(), step_callbacks=uncoil.smolagents_callback(client=recorder).step_callbacks, max_steps=3).run("2 + 3?")
    model, tool = recorder.sent[:2]
    assert (model["inputTokens"], model["metadata"]["usage"].get("prompt_tokens_details")) == (10, details)
    assert tool["createdAt"] > model["createdAt"]
