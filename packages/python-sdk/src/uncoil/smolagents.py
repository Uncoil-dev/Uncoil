"""Optional smolagents step-callback integration."""
import threading
import time
import uuid
try:
    from smolagents import ActionStep, FinalAnswerStep, PlanningStep
except ImportError as error:
    raise ImportError("Install uncoil-sdk[smolagents] to use smolagents tracing") from error
from .integrations import Observation
from . import current_run_id, current_span_id


def _messages(messages):
    return [dict(role=str(getattr(getattr(m, "role", ""), "value", getattr(m, "role", ""))), content=getattr(m, "content", None)) for m in messages or []]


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

    def _finish(self, observation, end, output=None, error=None):
        # smolagents reports a finished step, so latency comes from its own timestamps.
        observation.finish(output, error, ended_at=end)

    def _close(self, root, output):
        """End a run: with the final answer, or with how its last step ended when no final answer step arrived."""
        kept, error = getattr(root, "outcome", (None, RuntimeError("Run ended without a final answer")))
        self._finish(root, None, output if output is not None else kept, error)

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
            root.stepped = True
            model = getattr(getattr(agent, "model", None), "model_id", "") or ""
            llm = Observation("smolagents", model, _messages(getattr(step, "model_input_messages", None)), self.options, dict(run_id=root.data["runId"], span_id=str(uuid.uuid4()), parent_span_id=root.data["spanId"], type="llm_call", name=model or "model"))
            end = self._timed(llm, timing)
            usage = getattr(step, "token_usage", None)
            if usage: llm.usage(dict(input_tokens=usage.input_tokens, output_tokens=usage.output_tokens))
            plan = getattr(step, "plan", None)
            output = plan if plan is not None else getattr(step, "model_output", None)
            error = getattr(step, "error", None)
            calls = getattr(step, "tool_calls", None) or []
            self._finish(llm, end, output, None if calls else error)
            for call in calls:
                tool = Observation("smolagents", "", call.arguments, self.options, dict(run_id=root.data["runId"], span_id=str(uuid.uuid4()), parent_span_id=root.data["spanId"], type="tool_call", name=call.name))
                self._timed(tool, timing)
                self._finish(tool, end, getattr(step, "observations", None), error)
            if isinstance(step, ActionStep):
                maxed = type(error).__name__ == "AgentMaxStepsError"
                # The final answer step that follows carries the result; until then keep this step's outcome.
                if step.is_final_answer or maxed: root.outcome = (getattr(step, "action_output", None), error if maxed else None)
