"""Optional OpenAI Agents SDK tracing processor."""
import asyncio
import sys
import re
import threading
import weakref
try:
    from agents.models.interface import ModelTracing
    from agents.tracing import TracingProcessor, get_current_span
except ImportError as error:
    raise ImportError("Install uncoil-sdk[openai-agents] to use OpenAI Agents tracing") from error
try:
    # Versions with this helper (0.18.3 and newer) leave private text out of a failed agent's error themselves when
    # `trace_include_sensitive_data` is off. Older ones do not.
    from agents.util._error_tracing import get_trace_error as _  # noqa: F401
    _AGENT_ERRORS_ARE_SAFE = True
except ImportError:
    _AGENT_ERRORS_ARE_SAFE = False
from . import _client, _current_agent, _current_client, _current_trace, _same_project, current_run_id, current_span_id
from .integrations import Observation, _dict
from .privacy import with_error_code

# What the Agents SDK calls a trace when the app gives no workflow name.
_UNNAMED_WORKFLOW = "Agent workflow"
_MODEL_SPANS = ("generation", "response")
_processors: "weakref.WeakSet[UncoilTracingProcessor]" = weakref.WeakSet()


def report_for_this_model_call(client):
    """While an agent's model makes a call that a processor of ours records as a step for `client`: a function that takes the
    call as `init()` sees it, with its own error, its tokens and the cost by the options of `init()`. Only the first call of a
    span: a model of the app's own can make more, and `init()` records those itself, so that each one counts."""
    span = get_current_span()
    if span is None or span.span_data.type not in _MODEL_SPANS: return None
    recording = [each for each in list(_processors) if getattr(each.steps.get(span.span_id), "client", None) is client]
    recording = [each for each in recording if each.claim_call(span.span_id)]
    if not recording: return None
    shown = _content_is_on()
    def report(call):
        for each in recording:
            with each.lock:
                if span.span_id in each.steps: each.calls[span.span_id] = (call, shown)
    return report


def _content_is_on():
    """Whether `trace_include_sensitive_data` is on for the model call that is being made. The SDK's models get it as `tracing`."""
    frame = sys._getframe(1)
    while frame:
        if "tracing" in (*frame.f_code.co_varnames, *frame.f_code.co_cellvars):
            tracing = frame.f_locals.get("tracing")
            if isinstance(tracing, ModelTracing): return tracing.include_data()
        frame = frame.f_back
    return False


def _plain(value):
    """Turn pydantic models and lists of them into plain data the span payload can serialise."""
    if isinstance(value, (list, tuple)): return [_plain(item) for item in value]
    return _dict(value) or value


def _failure(kind, text):
    """An error to record under the name of the original one, with only the text that may leave the process."""
    return type(kind, (Exception,), {})(text)


def _text(error):
    try:
        return str(error)
    except Exception:  # an error class that cannot be printed must not break the run
        return ""


def _streamed_result():
    """The result object of the streamed run whose loop is calling us, or None. Nothing on a trace or span tells a streamed run
    from a plain one, or whether an error handler answered its turn limit, so look in the SDK's run loop further up the stack."""
    frame = sys._getframe(1)
    while frame:
        if frame.f_globals.get("__name__", "").split(".")[0] == "agents":  # the SDK's own code, not a variable of the app
            result = frame.f_locals.get("streamed_result")
            if result is not None: return result
        frame = frame.f_back
    return None


class _Open:
    """A trace or span that has started and not ended."""

    def __init__(self, kind, parent=None, started=0):
        self.kind, self.parent, self.started = kind, parent, started
        # The SDK ends a span while an error passes through it. An error that was there at the start is an older one, for
        # example when the agent is called from an `except` block.
        self.outer_error = sys.exc_info()[1]
        # Whether model calls or tool inputs showed that `trace_include_sensitive_data` is on, or off.
        self.has_content = self.withheld = False

    def raised(self):
        """The error that is ending this span right now, if any."""
        error = sys.exc_info()[1]
        return None if error is self.outer_error else error


class _Run(_Open):
    """An open trace, with what decides whether it failed."""

    def __init__(self, identity, joined=None):
        super().__init__("trace")
        self.identity = identity
        self.joined = joined  # (run id, span id) of the traced function this trace runs in, or None
        self.streamed = False
        self.failures = []  # (error, when, ids of the spans it happened inside, id of its task)
        self.sent_errors = set()


def _hides_cause(failure):
    """Without its real cause, every failure of every tool reads the same, so the text cannot show a repeat."""
    cause = (failure.get("data") or {}).get("error") if isinstance(failure.get("data"), dict) else None
    return not cause or re.search(r"\bredacted\b", str(cause), re.I) is not None


class UncoilTracingProcessor(TracingProcessor):
    """Records each Agents SDK trace as one run, or as a step of the traced function it runs in. Agents, tool calls, handoffs
    and model calls become steps."""

    def __init__(self, **options):
        self.options = options
        self.steps = {}
        # Span types the processor does not record (newer SDKs add "task" and "turn" levels) map to their parent, so
        # recorded steps never point at a parent that was not sent.
        self.skipped = {}
        self.calls = {}  # span id -> (the model call as init() sees it, whether its text may be shown)
        self.open = {}  # span id -> _Open
        self.runs = {}  # trace id -> _Run
        self.clock = 0  # counts starts and failures, to tell a retry from an agent that was already going
        self.lock = threading.RLock()
        _processors.add(self)

    def _all_text(self):
        return bool(getattr(_client(self.options.get("client")), "capture_all_text", False))

    def _observe(self, trace_id, span_id, parent_id, kind, name, model="", input_data=None):
        with self.lock: joined = getattr(self.runs.get(trace_id), "joined", None)
        run_id = joined[0] if joined else trace_id
        if joined and parent_id is None: parent_id = joined[1]
        scope = dict(run_id=run_id, span_id=span_id, parent_span_id=parent_id, root=span_id == trace_id and not joined, type=kind, name=name, report_only=True, late_input=True)
        step = Observation("openai-agents", model, input_data, self.options, scope)
        with self.lock:
            run = self.runs.get(trace_id)
            if run: step.data.update(run.identity)
            self.steps[span_id] = step

    def _name_run(self, trace_id, name):
        """The run goes by its workflow name, or by its first agent when the workflow has none. A name from the app wins."""
        with self.lock:
            run = self.runs.get(trace_id)
            if not run or "traceName" in run.identity or not name or name == _UNNAMED_WORKFLOW or self.options.get("name") or _current_trace.get(): return
            run.identity["traceName"] = str(name)
            root = self.steps.get(trace_id)
            if root: root.data["traceName"] = str(name)

    def _tick(self):
        self.clock += 1
        return self.clock

    def _around(self, span):
        """The open spans around a span, nearest first."""
        parent = span.parent_id
        while parent in self.open:
            yield parent, self.open[parent]
            parent = self.open[parent].parent

    def _note_content(self, span, own, run, failed):
        """The SDK does not say whether `trace_include_sensitive_data` is on. With it off there are no prompts, answers or tool
        inputs, so seeing one proves that it is on for the agent around it. An agent called as a tool can have its own setting,
        so this stops at tool spans."""
        data = span.span_data
        if own.kind == "function": found = bool(getattr(data, "input", None))  # its output can be the SDK's own error text
        elif own.kind in _MODEL_SPANS: found = any(getattr(data, key, None) for key in ("input", "output", "response"))
        else: return
        if not found and (failed or own.kind == "function"): return
        marked = [own, run]
        for _, outer in self._around(span):
            if outer.kind == "function": break
            marked.append(outer)
        for each in marked:
            if each is None: continue
            if found: each.has_content = True
            else: each.withheld = True

    def _may_show_errors(self, span, own):
        if own.kind in ("agent", "task"): return own.has_content and not own.withheld
        return own.has_content or next((outer.has_content and not outer.withheld for _, outer in self._around(span) if outer.kind in ("agent", "function")), False)

    def _error(self, span, own, run, raised):
        """The error to record for a span that failed, or None. `raised` is the exception passing through it."""
        sent = run.sent_errors if run else set()
        def show(text, safe=False):
            if not self._all_text() or not (safe or text in sent or self._may_show_errors(span, own)): return False
            sent.add(text)
            return True
        if span.error:
            # The SDK keeps a generic message ("Error running tool") and puts the real cause under data.error; show both.
            message = str(span.error.get("message") or "Agent step failed")
            detail = span.error.get("data")
            cause = str(detail.get("error") or "") if isinstance(detail, dict) else ""
            safe = own.kind in _MODEL_SPANS or (_AGENT_ERRORS_ARE_SAFE and own.kind in ("agent", "task"))
            return RuntimeError(f"{message}: {cause}" if cause and cause not in message and show(cause, safe) else message)
        if not isinstance(raised, Exception): return None
        # Older SDK versions often leave the error off the span.
        kind, text = type(raised).__name__, _text(raised)
        return _failure(kind, text if text and show(text) else f"Error in {own.kind}: {kind}")

    def _note_outcome(self, span, own, run, error, raised):
        """The SDK does not say whether a trace failed, so its agent runs decide. A failure stands until an agent run that
        started after it, or one that it happened inside, succeeds. A run that was already going next to it does not count, and
        neither do handoffs and agents called inside that run. Before 0.14 a handoff is not tied to its run and counts as new."""
        around = list(self._around(span))
        # The reader of a streamed run gets the error of a broken guardrail, while its agent goes on or is cancelled. So a later
        # success of that agent does not excuse it, and only an agent around the whole run can.
        if own.kind == "guardrail":
            if not error: return
            while around and around[0][1].kind not in ("agent", "task", "function"): around.pop(0)
            if around and around[0][1].kind == "agent": around.pop(0)
            task = around.pop(0)[0] if around and around[0][1].kind == "task" else None
            run.failures.append((_failure(type(raised).__name__, str(error)) if raised else error, self._tick(), {span_id for span_id, _ in around}, task))
            return
        # A task is the whole run its agent belongs to, so it neither excuses that agent nor knows more about what went wrong.
        if own.kind == "task" and any(span.span_id == each[3] for each in run.failures): return
        started = min([own.started] + [outer.started for _, outer in around if outer.kind in ("agent", "task")])
        task = around.pop(0)[0] if around and around[0][1].kind == "task" else None
        if isinstance(raised, asyncio.CancelledError) and not span.error: return
        if error and not raised and span.error and span.error.get("message") == "Max turns exceeded":
            # Without a handler a plain run raises this error, and a streamed one hands it to the reader after the trace has ended.
            result = _streamed_result()
            unhandled = result is not None and not getattr(result, "_max_turns_handled", False)
            error = _failure("MaxTurnsExceeded", str(error)) if unhandled else None
        elif error and isinstance(raised, Exception):
            error = _failure(type(raised).__name__, str(error))
        run.failures = [each for each in run.failures if span.span_id not in each[2] and (error or started < each[1])]
        if error: run.failures.append((error, self._tick(), {span_id for span_id, _ in around}, task))

    def _run_around(self, fields):
        """The run and step a new trace joins, by the same rules as a traced agent called inside another one."""
        own, agent, run_id = self.options.get("client"), _current_agent.get(), current_run_id()
        if run_id == "unknown" or own is not None and not _same_project(own, _current_client.get()): return None
        if agent and not agent.open or any(value != (agent.fields if agent else {}).get(key) for key, value in fields.items()): return None
        return run_id, current_span_id()

    def on_trace_start(self, trace):
        fields = {}
        # Versions before 0.9.0 did not send these, so they wait for the same setting as the prompts.
        identify = self._all_text()
        if identify and getattr(trace, "group_id", None): fields["sessionId"] = str(trace.group_id)
        meta = getattr(trace, "metadata", None) or {}
        user = meta.get("end_user_id") or meta.get("user_id")
        if identify and user: fields["endUserId"] = str(user)
        with self.lock: self.runs[trace.trace_id] = _Run(fields, self._run_around(fields))
        self._name_run(trace.trace_id, trace.name)
        self._observe(trace.trace_id, trace.trace_id, None, "agent", trace.name)

    def on_trace_end(self, trace):
        with self.lock:
            root = self.steps.pop(trace.trace_id, None)
            run = self.runs.pop(trace.trace_id, None)
        if not root: return
        raised = run.raised() if run else None
        error = run.failures[-1][0] if run and run.failures else None
        # A streamed run is cancelled when its reader leaves, which is no failure. A plain run is cancelled by a timeout or a
        # shutdown, and fails like any other agent.
        left = error is None and (isinstance(raised, GeneratorExit) or isinstance(raised, asyncio.CancelledError) and (run.streamed or _streamed_result() is not None))
        if error is None and not left and isinstance(raised, asyncio.CancelledError):
            error = _failure("CancelledError", "The run was cancelled before it finished")
        elif error is None and (isinstance(raised, Exception) or isinstance(raised, SystemExit) and raised.code not in (None, 0)):
            kind, text = type(raised).__name__, _text(raised)
            error = _failure(kind, text if text and self._all_text() and run.has_content and not run.withheld else f"Error in trace: {kind}")
        root.finish(error=error, reader_left=left)

    def on_span_start(self, span):
        data, kind = span.span_data, span.span_data.type
        with self.lock:
            self.open[span.span_id] = _Open(kind, span.parent_id, self._tick())
            run = self.runs.get(span.trace_id)
            if run and kind in ("agent", "task") and _streamed_result() is not None: run.streamed = True
        if kind not in ("agent", "function", "generation", "response", "handoff"):
            with self.lock: self.skipped[span.span_id] = span.parent_id
            return
        name = getattr(data, "name", None) or kind
        if kind == "agent": self._name_run(span.trace_id, name)
        if kind == "handoff": name = "handoff: %s -> %s" % (data.from_agent, data.to_agent)
        model = getattr(data, "model", None) or ""
        step = {"agent": "agent", "function": "tool_call", "handoff": "tool_call"}.get(kind, "llm_call")
        parent = span.parent_id
        with self.lock:
            while parent in self.skipped: parent = self.skipped[parent]
        self._observe(span.trace_id, span.span_id, parent or span.trace_id, step, name if step != "llm_call" else model or kind, model, _plain(getattr(data, "input", None)))

    def on_span_end(self, span):
        with self.lock:
            step = self.steps.pop(span.span_id, None)
            call, call_shown = self.calls.pop(span.span_id, (None, False))
            self.skipped.pop(span.span_id, None)
            own, run = self.open.get(span.span_id) or _Open(span.span_data.type), self.runs.get(span.trace_id)
            raised = own.raised()
            self._note_content(span, own, run, bool(span.error or raised))
            error = self._error(span, own, run, raised)
            if run and own.kind in ("agent", "task", "guardrail"): self._note_outcome(span, own, run, error, raised)
            self.open.pop(span.span_id, None)
        if not step: return
        data = span.span_data
        # The SDK only knows where a handoff goes once it is over.
        if data.type == "handoff": step.data["toolName"] = step.guard_step.name = "handoff: %s -> %s" % (data.from_agent, data.to_agent)
        # Tool spans get their arguments after they start, so read the input again when the step ends.
        if step.data.get("input") in (None, "", []) and getattr(data, "input", None):
            step.data["input"] = _plain(data.input)
            step.hold("input")  # versions before 0.9.0 did not read it again here
        response = getattr(data, "response", None)
        usage = getattr(data, "usage", None) or (_dict(getattr(response, "usage", None)) or None)
        if usage: step.usage(usage, getattr(response, "model", None))
        elif getattr(response, "model", None): step.data["modelId"] = response.model
        output = _plain(getattr(data, "output", None) if response is None else getattr(response, "output", None))
        if span.span_data.type == "agent":
            step.data["metadata"].update({key: getattr(data, key) for key in ("handoffs", "tools", "output_type") if getattr(data, key, None)})
        if call: output = self._add_call(step, call, call_shown, output)
        failure = span.error
        step.guard_step.input = _plain(getattr(data, "input", None)) or None
        cause = str((failure.get("data") or {}).get("error") or "") if failure and isinstance(failure.get("data"), dict) else ""
        vague = bool(error) and (_hides_cause(failure) or cause not in str(error) if failure else str(error).startswith("Error in "))
        call_error = call.error if call else None
        if error and call_error is not None:
            # The SDK often keeps only "Error getting response". The call has the error itself.
            step.data["metadata"] = with_error_code(step.data["metadata"], call_error)
            shown = call_shown and ("error" not in call.held or self._all_text())
            error, vague = (call_error, False) if shown else (_failure(type(call_error).__name__, str(error)), vague)
        elif call_error is not None and not isinstance(call_error, Exception):
            error = call_error  # cancelled, which the span does not say
        if call: call.count(output or call.text or None, call_error, also=step.data)
        step.finish(output, error, vague_error=vague)

    def claim_call(self, span_id):
        """True for the first model call inside a span that is recorded here."""
        with self.lock:
            if span_id not in self.steps or span_id in self.calls: return False
            self.calls[span_id] = (None, False)
            self.steps[span_id].leave_guard()
            return True

    def _add_call(self, step, call, shown, output):
        """Fill in what the span leaves out from the model call that `init()` sees, and return the output to record."""
        seen, facts = call.data, call.data["metadata"]
        if facts.get("usage"): step.usage(facts["usage"], seen["modelId"])
        if "costUsd" not in step.data and "costUsd" in seen:
            step.data["costUsd"] = seen["costUsd"]
            step.data["metadata"]["costKnown"] = True
        if "ttftMs" in seen: step.data["ttftMs"] = seen["ttftMs"]
        if facts.get("finishReason"): step.data["metadata"]["finishReason"] = facts["finishReason"]
        if shown and "input" not in call.held and self.options.get("capture_input") is not False:
            step.data["input"] = seen["input"]
            step.held.discard("input")  # init() sent the prompt before 0.9.0 as well
        return output or (seen.get("output") if shown and "output" not in call.held else output)

    def shutdown(self):
        self.calls.clear(); self.steps.clear(); self.skipped.clear(); self.open.clear(); self.runs.clear()

    def force_flush(self): pass
