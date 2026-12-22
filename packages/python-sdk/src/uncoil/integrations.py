"""One-line, optional provider instrumentation. Provider libraries remain optional."""
import contextvars
import inspect
import json
import time
import uuid
from typing import Any
from urllib.parse import urlsplit
from . import _client, _current_trace, current_run_id, current_span_id, _payload
from .guard import GuardStep, GuardStopError, _current as _current_guard
from .privacy import with_error_code


def _dict(value):
    if isinstance(value, dict): return value
    if hasattr(value, "model_dump"): return value.model_dump()
    return {}


class Observation:
    def __init__(self, provider, model, input_data, options, scope=None):
        self.options = options
        self.client = _client(options.get("client"))
        self.started = time.time()
        self.ended = False
        self.text = ""
        self.calls = None
        self.tool_calls = {}
        inherited = current_run_id()
        self.implicit = scope is None and inherited == "unknown"
        self.root_id = str(uuid.uuid4()) if self.implicit else None
        scope = scope or {}
        self.data = dict(runId=scope.get("run_id") or (str(uuid.uuid4()) if self.implicit else inherited), spanId=scope.get("span_id") or str(uuid.uuid4()),
                         parentSpanId=scope.get("parent_span_id") or self.root_id or current_span_id(), spanType=scope.get("type", "llm_call"),
                         toolName=scope.get("name") or "%s.%s" % (provider, model or "call"), modelId=model,
                         traceName=_current_trace.get() or options.get("name") or provider,
                         input="[not captured]" if options.get("capture_input") is False else input_data,
                         createdAt=__import__("datetime").datetime.fromtimestamp(self.started, __import__("datetime").timezone.utc).isoformat(),
                         metadata=dict(provider=provider, costKnown=False))
        self.root = scope.get("root", False)
        # Calls observed before they run (no scope) are checked by the run's guard first; a stop raises before the call.
        # Model and tool steps reported by a framework's callbacks (scoped) are checked and counted the same way; the
        # enclosing agent, trace and chain spans are not steps.
        # `own_guard` means the integration does this itself; `guard` is the run's guard when its hooks may run elsewhere.
        counts_as_step = not scope or (not scope.get("root") and not scope.get("own_guard") and scope.get("type", "llm_call") in ("llm_call", "tool_call"))
        self.guard = (scope.get("guard") or _current_guard.get()) if counts_as_step else None
        is_tool = scope.get("type") == "tool_call"
        self.guard_step = GuardStep(scope.get("name") if is_tool and scope.get("name") else "%s.%s" % (provider, model or "call"), "tool" if is_tool else "llm", input_data, scope.get("late_input", False))
        # Some frameworks drop errors raised in their tracing hooks, so there a guard stop is noted instead of raised.
        # `how_to_stop` replaces the advice printed when the framework then keeps going.
        self.report_only = scope.get("report_only", False)
        self.how_to_stop = scope.get("how_to_stop")
        self.reserved = 0
        try:
            if self.guard: self.reserved = self.guard.before_step(self.guard_step)
        except GuardStopError:
            if not self.report_only: raise

    def usage(self, raw, model=None):
        usage = _dict(raw)
        self.data["modelId"] = model or self.data["modelId"]
        self.data["inputTokens"] = int(usage.get("input_tokens", usage.get("prompt_tokens", 0)) or 0)
        if self.data["metadata"]["provider"] == "anthropic":
            self.data["inputTokens"] += int(usage.get("cache_creation_input_tokens", 0) or 0) + int(usage.get("cache_read_input_tokens", 0) or 0)
        self.data["outputTokens"] = int(usage.get("output_tokens", usage.get("completion_tokens", 0)) or 0)
        self.data["metadata"]["usage"] = usage
        calculate = self.options.get("calculate_cost")
        if calculate:
            try:
                cost = float(calculate(dict(provider=self.data["metadata"]["provider"], model=self.data["modelId"], input_tokens=self.data["inputTokens"], output_tokens=self.data["outputTokens"], usage=usage)))
                if cost >= 0 and __import__("math").isfinite(cost):
                    self.data["costUsd"] = cost
                    self.data["metadata"]["costKnown"] = True
            except Exception: pass

    def _anthropic_tools(self, event, result):
        """Record tool_use blocks, whole in a reply and in pieces (start, then input_json_delta) in a stream."""
        calls = self.data["metadata"].setdefault("toolCalls", [])
        slots = self.__dict__.setdefault("_tool_slots", {})
        if isinstance(result.get("content"), list):
            for block in result["content"]:
                block = _dict(block)
                if block.get("type") == "tool_use":
                    calls.append(dict(id=block.get("id"), name=block.get("name"), arguments=json.dumps(block.get("input") or {})[:10000]))
        block = _dict(event.get("content_block") or {})
        if event.get("type") == "content_block_start" and block.get("type") == "tool_use":
            self.data.setdefault("ttftMs", int((time.time() - self.started) * 1000))
            slots[event.get("index")] = len(calls)
            calls.append(dict(id=block.get("id"), name=block.get("name"), arguments=""))
        delta = event.get("delta")
        if event.get("type") == "content_block_delta" and isinstance(delta, dict) and delta.get("type") == "input_json_delta" and event.get("index") in slots:
            call = calls[slots[event["index"]]]
            call["arguments"] = (call["arguments"] + (delta.get("partial_json") or ""))[:10000]
        if not calls: self.data["metadata"].pop("toolCalls")

    def collect(self, value):
        event = _dict(value)
        result = next((part for part in (event.get("response"), event.get("message")) if isinstance(part, dict) and part), event)
        if result.get("usage") and event.get("type") != "message_delta": self.usage(result["usage"], result.get("model"))
        if result.get("model"): self.data["modelId"] = result["model"]
        delta = event.get("delta") or {}
        choices = event.get("choices") or []
        text = (choices[0].get("delta", {}).get("content") if choices else None) or (delta.get("text") if isinstance(delta, dict) else delta if event.get("type") == "response.output_text.delta" else "") or ""
        if text:
            self.data.setdefault("ttftMs", int((time.time() - self.started) * 1000))
            self.text = (self.text + text)[:10000]
        self._anthropic_tools(event, result)
        for call in (choices[0].get("delta") or {}).get("tool_calls") or [] if choices else []:
            # Chat completion streams send each tool call in pieces keyed by index; the arguments string arrives in fragments.
            entry = self.tool_calls.setdefault(call.get("index", 0), dict(id=None, type="function", function=dict(name="", arguments="")))
            entry["id"] = call.get("id") or entry["id"]
            function = call.get("function") or {}
            entry["function"]["name"] += function.get("name") or ""
            entry["function"]["arguments"] = (entry["function"]["arguments"] + (function.get("arguments") or ""))[:10000]
        if event.get("type") == "message_delta" and event.get("usage"):
            self.usage(dict(self.data["metadata"].get("usage", {}), **{key: value for key, value in event["usage"].items() if value is not None}))
        reason = (choices[0].get("finish_reason") if choices else None) or (delta.get("stop_reason") if isinstance(delta, dict) else None) or result.get("stop_reason") or (result.get("incomplete_details") or {}).get("reason")
        if reason: self.data["metadata"]["finishReason"] = reason
        items = result.get("output") if event.get("type") == "response.completed" else None
        if isinstance(items, list) and any(_dict(item).get("type") == "function_call" for item in items):
            # A streamed Responses reply that calls tools has no text deltas; the completed event carries the calls.
            self.calls = [_dict(item) or item for item in items]
        if event.get("type") in ("error", "response.failed"):
            error = event.get("error") or result.get("error") or {}
            # Responses API error events carry the message at the top level instead of under "error".
            message = error.get("message") if isinstance(error, dict) else None
            self.finish(error=RuntimeError(message or (event["message"] if isinstance(event.get("message"), str) else None) or "Provider stream failed"))
        return text

    def finish(self, output=None, error=None, cancelled=False, ended_at=None, vague_error=False):
        """`vague_error` tells the run's guard that the error text hides its cause, so it cannot show a repeat."""
        if self.ended: return
        self.ended = True
        self.data["latencyMs"] = int(((ended_at or time.time()) - self.started) * 1000)
        streamed = [dict(message=dict(role="assistant", content=self.text or None, tool_calls=[self.tool_calls[key] for key in sorted(self.tool_calls)]))] if self.tool_calls else self.text
        result = output if output is not None else self.calls if self.calls is not None else streamed
        self.data["output"] = "[not captured]" if self.options.get("capture_output") is False else result
        self.data["metadata"]["cancelled"] = cancelled
        if self.data["metadata"].get("finishReason") in ("length", "max_tokens", "max_output_tokens"):
            # The model hit its token limit, so the answer is cut off; the tag makes that easy to filter for.
            self.data["tags"] = [*(getattr(self.client, "tags", None) or []), "truncated"]
        if error is not None or cancelled:
            self.data["errorType"] = "AbortError" if cancelled else error.__class__.__name__
            self.data["errorMessage"] = _payload("Stream cancelled before completion" if cancelled else str(error) or error.__class__.__name__)
            if error is not None:
                self.data["metadata"] = with_error_code(self.data["metadata"], error)
        if self.guard:
            if self.report_only and error is None and not cancelled: self.guard.note_outran(*([self.how_to_stop] if self.how_to_stop else []))
            self.guard.after_step(self.guard_step, dict(cost_usd=self.data.get("costUsd"), input_tokens=self.data.get("inputTokens"), output_tokens=self.data.get("outputTokens"),
                                                         output=result, error=error if error is not None else RuntimeError("cancelled") if cancelled else None, vague_error=vague_error), self.reserved)
        if self.root: self.data["spanType"] = "error" if error is not None or cancelled else "run_end"
        try: self.client.ingest(**self.data)
        except Exception: pass
        if self.implicit:
            root = dict(self.data, spanId=self.root_id, spanType="error" if error is not None or cancelled else "run_end", toolName=self.options.get("name") or self.data["metadata"]["provider"], parentSpanId=None, costUsd=0, inputTokens=0, outputTokens=0)
            root["metadata"] = dict(provider=self.data["metadata"]["provider"], implicitRoot=True)
            if "errorCode" in self.data["metadata"]: root["metadata"]["errorCode"] = self.data["metadata"]["errorCode"]
            try: self.client.ingest(**root)
            except Exception: pass


class _Stream:
    def __init__(self, raw, observation): self.raw, self.observation = raw, observation
    def __getattr__(self, key):
        if key == "text_stream":
            if hasattr(self.raw, "__aiter__"):
                async def texts():
                    async for event in self:
                        text = _dict(event).get("delta", {}).get("text")
                        if text: yield text
                return texts()
            def texts():
                for event in self:
                    text = _dict(event).get("delta", {}).get("text")
                    if text: yield text
            return texts()
        return getattr(self.raw, key)
    def __iter__(self):
        complete = False
        try:
            for value in self.raw:
                self.observation.collect(value)
                yield value
            complete = True
        except GeneratorExit: raise
        except BaseException as error:
            self.observation.finish(error=error)
            raise
        finally: self.observation.finish(cancelled=not complete)
    async def __aiter__(self):
        complete = False
        try:
            async for value in self.raw:
                self.observation.collect(value)
                yield value
            complete = True
        except GeneratorExit: raise
        except BaseException as error:
            self.observation.finish(error=error)
            raise
        finally: self.observation.finish(cancelled=not complete)
    def close(self):
        try: return self.raw.close()
        finally: self.observation.finish(cancelled=True)
    async def aclose(self):
        try:
            result = self.raw.close()
            if inspect.isawaitable(result): await result
        finally: self.observation.finish(cancelled=True)
    def __enter__(self): return self
    def __exit__(self, typ, error, tb):
        self.observation.finish(error=error, cancelled=not self.observation.ended)
        return self.raw.__exit__(typ, error, tb)
    async def __aenter__(self): return self
    async def __aexit__(self, typ, error, tb):
        self.observation.finish(error=error, cancelled=not self.observation.ended)
        return await self.raw.__aexit__(typ, error, tb)
    def get_final_message(self):
        if hasattr(self.raw, "__aiter__"):
            async def final():
                async for _ in self: pass
                message = await self.raw.get_final_message()
                self.observation.collect(message)
                self.observation.finish(_dict(message).get("content"))
                return message
            return final()
        for _ in self: pass
        message = self.raw.get_final_message()
        self.observation.collect(message)
        self.observation.finish(_dict(message).get("content"))
        return message
    def get_final_text(self):
        # Goes through get_final_message so the stream is read by this wrapper and its usage is recorded.
        if hasattr(self.raw, "__aiter__"):
            async def final(): return _message_text(await self.get_final_message())
            return final()
        return _message_text(self.get_final_message())
    def until_done(self):
        if hasattr(self.raw, "__aiter__"):
            async def done():
                async for _ in self: pass
            return done()
        for _ in self: pass


def _message_text(message):
    blocks = _dict(message).get("content") or []
    return "".join(b.get("text") or "" for b in blocks if isinstance(b, dict) and b.get("type") == "text")


class _StreamManager:
    def __init__(self, raw, observation): self.raw, self.observation = raw, observation
    def __enter__(self):
        try: return _Stream(self.raw.__enter__(), self.observation)
        except BaseException as e:
            self.observation.finish(error=e)
            raise
    def __exit__(self, typ, error, tb):
        try: return self.raw.__exit__(typ, error, tb)
        finally: self.observation.finish(error=error, cancelled=not self.observation.ended)
    async def __aenter__(self):
        try: return _Stream(await self.raw.__aenter__(), self.observation)
        except BaseException as e:
            self.observation.finish(error=e)
            raise
    async def __aexit__(self, typ, error, tb):
        try: return await self.raw.__aexit__(typ, error, tb)
        finally: self.observation.finish(error=error, cancelled=not self.observation.ended)


def _is_raw_response(result):
    """True for the OpenAI SDK's `with_raw_response` result (used by CrewAI and others): the body is behind `.parse()`."""
    return callable(getattr(result, "parse", None)) and hasattr(result, "http_response") and not hasattr(result, "__aiter__")


def _observe_parsed(parsed, obs):
    if parsed is None or isinstance(parsed, (str, bytes)) or hasattr(parsed, "__iter__") and hasattr(parsed, "close"):
        obs.finish()  # a raw stream or an unreadable body: record the call without a body
    else:
        _observe_result(parsed, obs)


def _observe_raw(result, obs):
    """Read usage and output from a raw response. parse() caches its result, so the caller still gets the same object."""
    try:
        parsed = result.parse()
    except Exception:
        parsed = None
    _observe_parsed(parsed, obs)
    return result


def _observe_result(result, obs):
    if _is_raw_response(result):
        return _observe_raw(result, obs)
    if hasattr(result, "__iter__") and hasattr(result, "close") or hasattr(result, "__aiter__"):
        return _Stream(result, obs)
    if hasattr(result, "__enter__") or hasattr(result, "__aenter__"):
        return _StreamManager(result, obs)
    obs.collect(result)
    value = _dict(result)
    if obs.data["spanType"] == "retrieval":
        # Embedding vectors are large and not useful in a trace, so only their count is recorded.
        obs.finish(dict(embeddings=len(value.get("data") or [])))
        return result
    obs.finish(value.get("choices", value.get("output", value.get("content", value))))
    return result


# Set while a wrapped client calls the provider, so auto-instrumentation does not record the call twice.
_inside_wrapped = contextvars.ContextVar("uncoil_inside_wrapped", default=False)


def _traced_call(provider, path, value, args, kwargs, options, label=None):
    """Run one provider call (`value`) and record it. Shared by wrapped clients and `auto_instrument`."""
    params = dict(kwargs)
    if provider == "openai" and path.startswith("chat.") and params.get("stream") and "include_usage" not in (params.get("stream_options") or {}): params["stream_options"] = dict(params.get("stream_options") or {}, include_usage=True)
    input_data = params.get("messages", params.get("input", ""))
    if params.get("system"): input_data = [dict(role="system", content=params["system"])] + list(params.get("messages", []))
    if params.get("instructions"): input_data = dict(instructions=params["instructions"], input=params.get("input"))
    obs = Observation(label or provider, params.get("model", ""), input_data, options)
    if path == "embeddings.create": obs.data["spanType"] = "retrieval"
    try: result = value(*args, **params)
    except BaseException as error:
        obs.finish(error=error)
        raise
    if inspect.isawaitable(result):
        async def resolve():
            try: return _observe_result(await result, obs)
            except BaseException as error:
                obs.finish(error=error)
                raise
        return resolve()
    return _observe_result(result, obs)


class _ClientProxy:
    def __init__(self, target, provider, options, path="", cache=None, label=None):
        self._target, self._provider, self._options, self._path, self._label = target, provider, options, path, label
        self._cache = cache if cache is not None else {}
    def __enter__(self):
        self._target.__enter__()
        return self
    def __exit__(self, *args): return self._target.__exit__(*args)
    async def __aenter__(self):
        await self._target.__aenter__()
        return self
    async def __aexit__(self, *args): return await self._target.__aexit__(*args)
    def __getattr__(self, key):
        value = getattr(self._target, key)
        path = self._path + ("." if self._path else "") + key
        allowed = ("chat.completions.create", "chat.completions.parse", "responses.create", "responses.parse", "embeddings.create", "chat.completions.with_raw_response.create", "responses.with_raw_response.create", "embeddings.with_raw_response.create") if self._provider == "openai" else ("messages.create", "messages.stream", "beta.messages.create", "beta.messages.stream", "messages.with_raw_response.create", "beta.messages.with_raw_response.create")
        if path in allowed and callable(value):
            def call(*args, **kwargs):
                token = _inside_wrapped.set(True)
                try: return _traced_call(self._provider, path, value, args, kwargs, self._options, self._label)
                finally: _inside_wrapped.reset(token)
            return call
        if path in ("chat", "chat.completions", "chat.completions.with_raw_response", "responses", "responses.with_raw_response", "embeddings", "embeddings.with_raw_response", "messages", "messages.with_raw_response", "beta", "beta.messages", "beta.messages.with_raw_response"):
            if path not in self._cache: self._cache[path] = _ClientProxy(value, self._provider, self._options, path, self._cache, self._label)
            return self._cache[path]
        return value


_OPENAI_COMPATIBLE_HOSTS = (("api.groq.com", "groq"), ("api.mistral.ai", "mistral"), ("together.ai", "together"), ("together.xyz", "together"), ("openrouter.ai", "openrouter"))


def _provider_from_base_url(base_url: Any) -> str:
    """Name the service an OpenAI client talks to, so Groq, Mistral, Together and OpenRouter calls are not recorded as OpenAI."""
    try: host = (urlsplit(str(base_url)).hostname or "").lower()
    except ValueError: return "openai"
    return next((name for suffix, name in _OPENAI_COMPATIBLE_HOSTS if host == suffix or host.endswith("." + suffix)), "openai")


def wrap_openai(provider_client: Any, **options: Any) -> Any:
    """Wrap an OpenAI/AsyncOpenAI client without importing the provider SDK. Clients pointed at Groq, Mistral, Together or OpenRouter are recorded under that provider."""
    if isinstance(provider_client, _ClientProxy): return provider_client
    return _ClientProxy(provider_client, "openai", options, label=_provider_from_base_url(getattr(provider_client, "base_url", None)))


def wrap_anthropic(provider_client: Any, **options: Any) -> Any:
    """Wrap an Anthropic/AsyncAnthropic client, including messages.stream helpers."""
    return provider_client if isinstance(provider_client, _ClientProxy) else _ClientProxy(provider_client, "anthropic", options)
