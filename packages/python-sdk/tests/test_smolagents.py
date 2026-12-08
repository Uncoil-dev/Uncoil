import pytest

import uncoil
from test_steps import Recorder

smolagents = pytest.importorskip("smolagents")
models = pytest.importorskip("smolagents.models")
ChatMessage, ChatMessageToolCall, ChatMessageToolCallFunction = models.ChatMessage, models.ChatMessageToolCall, models.ChatMessageToolCallFunction
Model, Tool, ToolCallingAgent = smolagents.Model, smolagents.Tool, smolagents.ToolCallingAgent
TokenUsage = pytest.importorskip("smolagents.monitoring").TokenUsage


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
