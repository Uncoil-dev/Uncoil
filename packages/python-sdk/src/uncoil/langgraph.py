"""Optional LangGraph/LangChain callback integration."""
import threading
import weakref
try:
    from langchain_core.callbacks import BaseCallbackHandler
    from langchain_core.runnables.config import var_child_runnable_config
except ImportError as error:
    raise ImportError("Install uncoil-sdk[langgraph] to use LangGraph tracing") from error
from .integrations import Observation, _dict
from .guard import GuardStopError, _current as _current_guard
from . import _outside_steps, current_run_id, current_span_id


_handlers: "weakref.WeakSet[UncoilCallbackHandler]" = weakref.WeakSet()


def _open_step():
    """The LangChain or LangGraph step whose code is running, so what that code calls directly becomes a part of it."""
    # Steps opened through Uncoil win; LangChain keeps its own current step in a context variable.
    config = var_child_runnable_config.get() or {}
    step_id = getattr(config.get("callbacks"), "parent_run_id", None)
    if step_id is None: return None
    for handler in list(_handlers):
        with handler.lock: step = handler.runs.get(step_id)
        if step: return step.data["runId"], step.data["spanId"], step.data["traceName"]
    return None


_outside_steps.append(_open_step)


def _restore_message_fields(response, raw, all_text):
    """Serialising an LLMResult drops tool_calls and usage_metadata from each message; copy them back from the live objects. The
    arguments of the calls are new since 0.9.0."""
    for row, live_row in zip(raw.get("generations") or [], getattr(response, "generations", None) or []):
        for item, live in zip(row, live_row):
            message, live_message = item.get("message"), getattr(live, "message", None)
            if not isinstance(message, dict) or live_message is None: continue
            for field in ("tool_calls", "usage_metadata"):
                value = getattr(live_message, field, None)
                if field == "tool_calls" and not all_text: value = [{key: part for key, part in call.items() if key != "args"} for call in value or []]
                if value and field not in message: message[field] = value


class UncoilCallbackHandler(BaseCallbackHandler):
    run_inline = True
    enabled = True
    @property
    def raise_error(self):
        # LangChain swallows handler errors unless this is set; inside a guarded run a stop must reach the caller.
        return _current_guard.get() is not None
    def __init__(self, **options):
        # raise_error makes LangChain re-raise every handler error, so only guard stops may escape; any other error
        # is printed and dropped so a tracing bug never breaks the user's graph.
        for name in dir(type(self)):
            method = getattr(self, name)
            if name.startswith("on_") and callable(method):
                setattr(self, name, self._only_guard_stops(name, method))
        self.options = options
        self.runs = {}
        self.lock = threading.RLock()
        _handlers.add(self)
    @staticmethod
    def _only_guard_stops(name, method):
        def call(*args, **kwargs):
            try:
                return method(*args, **kwargs)
            except GuardStopError:
                raise
            except Exception as error:
                print(f"Uncoil Warning: {name} failed: {error}")
        return call
    def _start(self, kind, name, inputs, run_id, parent_run_id=None, model=""):
        with self.lock:
            if not self.enabled or run_id in self.runs: return
            parent = self.runs.get(parent_run_id)
            outer = not parent and current_run_id() != "unknown"
            self.runs[run_id] = Observation("langgraph", model, inputs, self.options, dict(run_id=parent.data["runId"] if parent else current_run_id() if outer else str(run_id), span_id=str(run_id), parent_span_id=parent.data["spanId"] if parent else current_span_id() if outer else None, root=parent is None and not outer, type=kind, name=name))
    def _end(self, run_id, output=None, error=None, interrupted=False):
        with self.lock:
            run = self.runs.pop(run_id, None)
            if not run: return
            # An interrupt pauses the whole run, so the steps still open around it are marked too.
            for step in [run, *self.runs.values()] if interrupted else []:
                if step.data["runId"] == run.data["runId"]: step.data["metadata"]["interrupted"] = True
        run.finish(output, error)
    def on_chain_start(self, serialized, inputs, *, run_id, parent_run_id=None, **kwargs):
        self._start("agent", kwargs.get("name") or (serialized or {}).get("name") or "graph", inputs, run_id, parent_run_id)
    def on_chain_end(self, outputs, *, run_id, **kwargs): self._end(run_id, outputs)
    def _end_with_error(self, run_id, error):
        # A human-in-the-loop pause raises GraphInterrupt; it ends the step normally instead of failing the run.
        if any(cls.__name__ == "GraphInterrupt" for cls in type(error).__mro__): self._end(run_id, interrupted=True)
        else: self._end(run_id, error=error)
    def on_chain_error(self, error, *, run_id, **kwargs): self._end_with_error(run_id, error)
    def on_tool_start(self, serialized, input_str, *, run_id, parent_run_id=None, **kwargs): self._start("tool_call", kwargs.get("name") or (serialized or {}).get("name") or "tool", kwargs["inputs"] if isinstance(kwargs.get("inputs"), dict) else input_str, run_id, parent_run_id)
    def on_tool_end(self, output, *, run_id, **kwargs):
        # A tool called with a tool-call id returns a ToolMessage; record its text rather than the object's repr.
        self._end(run_id, getattr(output, "content", output))
    def on_tool_error(self, error, *, run_id, **kwargs): self._end_with_error(run_id, error)
    def on_retriever_start(self, serialized, query, *, run_id, parent_run_id=None, **kwargs): self._start("retrieval", kwargs.get("name") or (serialized or {}).get("name") or "retriever", query, run_id, parent_run_id)
    def on_retriever_end(self, documents, *, run_id, **kwargs): self._end(run_id, [getattr(doc, "page_content", doc) for doc in documents or []])
    def on_retriever_error(self, error, *, run_id, **kwargs): self._end(run_id, error=error)
    def on_llm_start(self, serialized, prompts, *, run_id, parent_run_id=None, **kwargs):
        params, meta = kwargs.get("invocation_params") or {}, kwargs.get("metadata") or {}
        # Chat models name the model under different keys; LangChain also copies it to metadata as ls_model_name.
        found = params.get("model") or params.get("model_name") or params.get("model_id") or meta.get("ls_model_name")
        model = found if isinstance(found, str) and found else (serialized or {}).get("name") or "model"
        self._start("llm_call", model, prompts, run_id, parent_run_id, model)
    def on_chat_model_start(self, serialized, messages, *, run_id, parent_run_id=None, **kwargs): self.on_llm_start(serialized, messages, run_id=run_id, parent_run_id=parent_run_id, **kwargs)
    def on_llm_new_token(self, token, *, run_id, **kwargs):
        with self.lock: run = self.runs.get(run_id)
        if run: run.data.setdefault("ttftMs", int((__import__("time").time() - run.started) * 1000))
    def on_llm_end(self, response, *, run_id, **kwargs):
        with self.lock: run = self.runs.get(run_id)
        raw = None
        if run:
            raw = _dict(response)
            generations = raw.get("generations") or [[]]
            message = (generations[0][0].get("message") if generations and generations[0] else None) or {}
            output = raw.get("llm_output") or {}
            _restore_message_fields(response, raw, run.all_text)
            message = (generations[0][0].get("message") if generations and generations[0] else None) or {}
            usage = output.get("token_usage") or output.get("usage") or message.get("usage_metadata")
            # The provider reports the concrete model (e.g. a dated snapshot) that served the call.
            served = output.get("model_name") or (message.get("response_metadata") or {}).get("model_name")
            # ChatBedrock has its own name for cache writes; add the one pricing reads.
            if usage and usage.get("cache_write_input_tokens"): usage = dict(usage, cache_creation_input_tokens=usage["cache_write_input_tokens"])
            # llm_output holds the provider's own counts, and Claude's leave out cached tokens; usage_metadata has the full input.
            if usage: run.usage(usage, served if isinstance(served, str) and served else None, (message.get("usage_metadata") or {}).get("input_tokens"))
            elif isinstance(served, str) and served: run.data["modelId"] = served
        self._end(run_id, raw if run else _dict(response))
    def on_llm_error(self, error, *, run_id, **kwargs):
        self._end(run_id, error=error)
