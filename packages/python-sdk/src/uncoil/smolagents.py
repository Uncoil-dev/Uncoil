"""Optional smolagents step-callback integration."""
import sys
import threading
import time
import uuid
from types import SimpleNamespace
try:
    from smolagents import ActionStep, FinalAnswerStep, PlanningStep
except ImportError as error:
    raise ImportError("Install uncoil-sdk[smolagents] to use smolagents tracing") from error
from .integrations import Observation, _dict
from . import current_run_id, current_span_id


def _messages(messages):
    return [dict(role=str(getattr(getattr(m, "role", ""), "value", getattr(m, "role", ""))), content=getattr(m, "content", None)) for m in messages or []]


def _escaping_error():
    """The error that is ending the agent's step loop right now. smolagents reports such a step without its error."""
    error = sys.exc_info()[1]
    loop = sys._getframe(1)
    while loop is not None and loop.f_code.co_name not in ("_run_stream", "_run"): loop = loop.f_back
    # An agent can also be started while its caller handles an older error, which never passed through this loop.
    trace = error.__traceback__ if error is not None else None
    while trace is not None and trace.tb_frame is not loop: trace = trace.tb_next
    return error if loop is not None and trace is not None else None


def _cause(error):
    """What the model or tool raised. smolagents wraps it in an error of its own."""
    return getattr(error, "__cause__", None) or error


def _tool_calls(step):
    """The step's tool calls. smolagents fills in `tool_calls` only after every tool of the step has worked."""
    calls = getattr(step, "tool_calls", None)
    if calls: return calls
    wanted = getattr(getattr(step, "model_output_message", None), "tool_calls", None) or []
    return [SimpleNamespace(id=getattr(call, "id", None), name=call.function.name, arguments=call.function.arguments) for call in wanted]


def _failed_call(calls, error):
    """The index of the call that raised `error`, or None when that is unknown. smolagents only names it in the message."""
    text = str(error)
    named = [index for index, call in enumerate(calls) if call.name in text]
    if not named: return 0 if len(calls) == 1 else None
    return next((index for index in named if str(calls[index].arguments) in text), named[0])


class UncoilStepCallback:
    """Register as a step callback: `step_callbacks=uncoil.smolagents_callback().step_callbacks`.

    smolagents calls it after each action or planning step and once with the final answer. Each model step becomes an
    llm_call span, each tool call a tool_call span, and the agent run is their root.
    """
    enabled = True
    def __init__(self, **options):
        self.options = options
        self.runs = {}
        self.lock = threading.RLock()

    @property
    def step_callbacks(self):
        return {ActionStep: self, PlanningStep: self, FinalAnswerStep: self}

    def _timed(self, observation, timing):
        start, end = getattr(timing, "start_time", None), getattr(timing, "end_time", None)
        if start:
            observation.started = start
            observation.data["createdAt"] = __import__("datetime").datetime.fromtimestamp(start, __import__("datetime").timezone.utc).isoformat()
        return end

    def _finish(self, observation, end, output=None, error=None, left=False):
        # smolagents reports a finished step, so latency comes from its own timestamps.
        observation.finish(output, error, ended_at=end, reader_left=left)

    def _close(self, root, output, left=False):
        """End a run: with the final answer, or with how its last step ended when no final answer step arrived."""
        kept, error = getattr(root, "outcome", (None, RuntimeError("Run ended without a final answer")))
        self._finish(root, None, output if output is not None else kept, error, left)

    def _root(self, key, agent, start):
        outer = current_run_id() != "unknown"
        run_id = current_run_id() if outer else str(uuid.uuid4())
        name = getattr(agent, "name", None) or type(agent).__name__
        model = getattr(getattr(agent, "model", None), "model_id", "") or ""
        root = Observation("smolagents", model, getattr(agent, "task", None) or "", self.options, dict(run_id=run_id, span_id=str(uuid.uuid4()), parent_span_id=current_span_id() if outer else None, root=not outer, type="agent", name=name))
        root.data["metadata"]["model"] = model
        self._timed(root, type("T", (), dict(start_time=start, end_time=None)))
        self.runs[key] = root
        return root

    def __call__(self, step, agent=None):
        if not self.enabled: return
        key = id(agent) if agent is not None else None
        with self.lock:
            root = self.runs.get(key)
            first = getattr(step, "step_number", None) == 1 and isinstance(step, ActionStep)
            if root is not None and first and getattr(root, "stepped", False):
                # A new run on the same agent started without a final answer for the last one.
                self.runs.pop(key)
                self._close(root, None)
                root = None
            if isinstance(step, FinalAnswerStep):
                root = self.runs.pop(key, None)
                if root: self._close(root, getattr(step, "output", None))
                return
            timing = getattr(step, "timing", None)
            if root is None: root = self._root(key, agent, getattr(timing, "start_time", None) or time.time())
            # A planning step comes before action step 1, which must not read as the next run.
            if isinstance(step, ActionStep): root.stepped = True
            model = getattr(getattr(agent, "model", None), "model_id", "") or ""
            llm = Observation("smolagents", model, _messages(getattr(step, "model_input_messages", None)), self.options, dict(run_id=root.data["runId"], span_id=str(uuid.uuid4()), parent_span_id=root.data["spanId"], type="llm_call", name=model or "model"))
            end = self._timed(llm, timing)
            usage = getattr(step, "token_usage", None)
            if usage:
                # smolagents leaves out cached tokens, which the provider's own reply still has.
                raw = getattr(getattr(step, "model_output_message", None), "raw", None)
                full = _dict(raw.get("usage") if isinstance(raw, dict) else getattr(raw, "usage", None))
                matches = (full.get("prompt_tokens"), full.get("completion_tokens")) == (usage.input_tokens, usage.output_tokens)
                llm.usage(full if matches else dict(input_tokens=usage.input_tokens, output_tokens=usage.output_tokens))
            plan = getattr(step, "plan", None)
            output = plan if plan is not None else getattr(step, "model_output", None)
            error = getattr(step, "error", None)
            ending = None if error is not None else _escaping_error()
            # Someone who stops the agent, or stops reading its stream, is no failure.
            left = isinstance(ending, (GeneratorExit, KeyboardInterrupt))
            if not left: error = error or ending
            calls = _tool_calls(step)
            worked = bool(getattr(step, "tool_calls", None))
            failed = _failed_call(calls, error) if error is not None and not worked else None
            only_calls = not output and bool(calls)
            if only_calls: output = [dict(type="function", id=call.id, function=dict(name=call.name, **({} if self.options.get("capture_input") is False else dict(arguments=call.arguments)))) for call in calls]
            cause = _cause(error)
            # Versions before 0.9.0 left out the calls of a step that failed, and the errors that end the agent.
            if only_calls and not worked: llm.hold("output")
            if ending is not None:
                llm.hold("error")
                root.hold("error")
            self._finish(llm, end, output, cause if not worked and failed is None else None, left and not calls)
            for index, call in enumerate(calls):
                tool = Observation("smolagents", "", call.arguments, self.options, dict(run_id=root.data["runId"], span_id=str(uuid.uuid4()), parent_span_id=root.data["spanId"], type="tool_call", name=call.name))
                self._timed(tool, timing)
                # A step has one start time. Its tools ran after the model asked, so they start a moment later, in order.
                tool.began(tool.started + 0.001 * (index + 1))
                if not worked: tool.hold("input", "output", *(["error"] if ending is not None else []))
                self._finish(tool, end, getattr(step, "observations", None), cause if worked or index == failed else None, left)
            if ending is not None:
                # The agent's loop is over and no final answer step will come.
                self.runs.pop(key, None)
                root.outcome = (None, None if left else cause)
                self._close(root, None, left)
                return
            if isinstance(step, ActionStep):
                maxed = type(error).__name__ == "AgentMaxStepsError"
                # The final answer step that follows carries the result; until then keep this step's outcome.
                if step.is_final_answer or maxed: root.outcome = (getattr(step, "action_output", None), error if maxed else None)
