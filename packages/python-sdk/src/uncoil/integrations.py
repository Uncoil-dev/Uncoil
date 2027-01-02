"""One-line, optional provider instrumentation. Provider libraries remain optional."""
import contextvars
import copy
import inspect
import json
import time
import uuid
import weakref
from types import SimpleNamespace
from typing import Any, Set
from urllib.parse import urlsplit
from . import _client, _current_trace_name, current_run_id, current_span_id, _clean_text
from ._collecting import Var
from ._streams import elapsed_ms
from .cut import add_text
from .guard import GuardStep, GuardStopError, _current as _current_guard
from .privacy import ALL_PARTS, hold_back, resolve_capture_content, strip_span_content, with_error_code
from .cause import cause_step_id, next_moment
from .stack import stack_trace
from ._unfinished import step_closed, step_opened


def _dict(value):
    if isinstance(value, dict): return value
    try: fields = value.model_dump() if hasattr(value, "model_dump") else None
    except Exception: fields = None  # recording must not fail on an object that cannot be read
    return fields if isinstance(fields, dict) else {}


def _plain_text(content):
    """The text of a streamed piece. Some services, such as Mistral with its thinking models, send a list of typed parts."""
    if isinstance(content, str): return content
    parts = [_dict(part).get("text") for part in content] if isinstance(content, list) else []
    return "".join(part for part in parts if isinstance(part, str))


class Observation:
    def __init__(self, provider, model, input_data, options, scope=None):
        self.options = options
        self.client = _client(options.get("client"))
        self.started = time.time()
        self.started_at = next_moment()
        self.ended = False
        self.reported = False  # A tracing processor records this call and reads what it needs from here, so nothing is sent.
        self.error = None
        self.hide_usage = False
        self.managed = False  # A stream helper's `with` block ends this step when its stream is not read to the end.
        self.reading = False  # The caller is reading the body of a raw response, which ends this step.
        self.held = set()
        self.text = ""
        self.calls = None
        self.tool_calls = {}
        inherited = current_run_id()
        self.implicit = scope is None and inherited == "unknown"
        self.root_id = str(uuid.uuid4()) if self.implicit else None
        scope = scope or {}
        self.data = dict(runId=scope.get("run_id") or (str(uuid.uuid4()) if self.implicit else inherited), spanId=scope.get("span_id") or str(uuid.uuid4()),
                         parentSpanId=scope.get("parent_span_id") or self.root_id or (None if scope.get("root") else current_span_id()), spanType=scope.get("type", "llm_call"),
                         toolName=scope.get("name") or "%s.%s" % (provider, model or "call"), modelId=model,
                         traceName=_current_trace_name() or options.get("name") or provider,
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
        self.checked = False
        self.counted = None  # the cost and tokens that the guard has for this step
        try:
            if self.guard:
                self.reserved = self.guard.before_step(self.guard_step)
                self.checked = True
        except GuardStopError:
            if not self.report_only: raise
        # Held weakly: a framework can start a step and never say that it ended.
        myself = weakref.ref(self)
        step_opened(self.data["spanId"], self.client, self.data["parentSpanId"], lambda: getattr(myself(), "data", None))

    @property
    def all_text(self):
        return bool(getattr(self.client, "capture_all_text", False))

    def hold(self, *parts):
        """Send these parts ("input", "output", "error"; all of them if none are named) only with `capture_all_text` on. For
        text that older versions did not send, so that an update alone never sends more of what an app handles."""
        self.held.update(parts or ALL_PARTS)

    def leave_guard(self):
        """Another Observation of the same call tells the guard about it."""
        if self.guard and self.guard_step and self.checked: self.guard.forget(self.guard_step, self.reserved)
        self.guard = None

    def count(self, output=None, error=None, vague_error=False, also=None):
        """Tell the run's guard what this step cost. `also` is the data of a second record of the same call, which can know
        more. When this runs again, only what came on top is added."""
        if not self.guard: return
        records = [self.data, also or {}]
        costs = [each["costUsd"] for each in records if each.get("costUsd") is not None]
        kinds = {key: max(each.get(key) or 0 for each in records) for key in ("inputTokens", "outputTokens")}
        cost, tokens = max(costs) if costs else None, sum(kinds.values())
        if self.counted is None:
            self.guard.after_step(self.guard_step, dict(cost_usd=cost, input_tokens=kinds["inputTokens"], output_tokens=kinds["outputTokens"], output=output, error=error, vague_error=vague_error,
                                                         shown_error=self.data.get("errorType") if "error" in self.held and not self.all_text else None), self.reserved)
            self.counted = (cost or 0, tokens)
        else:
            before = self.counted
            self.counted = (max(before[0], cost or 0), max(before[1], tokens))
            self.guard.add_spend(self.counted[0] - before[0], self.counted[1] - before[1], self.counted[0])

    def began(self, at):
        """Move the start of a step whose start only becomes known later."""
        self.started = at
        self.data["createdAt"] = __import__("datetime").datetime.fromtimestamp(at, __import__("datetime").timezone.utc).isoformat()

    def drop(self):
        """Take back a step whose call never happened: nothing is sent, watched or counted."""
        self.ended = True
        step_closed(self.data["spanId"])
        self.leave_guard()

    def usage(self, raw, model=None, input_tokens=None):
        """Record a call's tokens. `input_tokens` is the full input with cached tokens, when a framework already worked it out."""
        usage = _dict(raw)
        self.data["modelId"] = model or self.data["modelId"]
        self.data["inputTokens"] = int(usage.get("input_tokens", usage.get("prompt_tokens", 0)) or 0)
        if input_tokens: self.data["inputTokens"] = int(input_tokens)
        elif self.data["metadata"]["provider"] in ("anthropic", "claude-agent-sdk"):
            # Claude reports cached tokens beside input_tokens, not inside it.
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
        whole = [block for block in map(_dict, result["content"]) if block.get("type") == "tool_use"] if isinstance(result.get("content"), list) else []
        # A stream's final message repeats the calls that arrived in pieces.
        if whole: calls[:] = [dict(id=block.get("id"), name=block.get("name"), arguments=add_text("", json.dumps(block.get("input") or {}))) for block in whole]
        block = _dict(event.get("content_block") or {})
        if event.get("type") == "content_block_start" and block.get("type") == "tool_use":
            self.data.setdefault("ttftMs", int((time.time() - self.started) * 1000))
            slots[event.get("index")] = len(calls)
            calls.append(dict(id=block.get("id"), name=block.get("name"), arguments=""))
        delta = event.get("delta")
        if event.get("type") == "content_block_delta" and isinstance(delta, dict) and delta.get("type") == "input_json_delta" and event.get("index") in slots:
            call = calls[slots[event["index"]]]
            call["arguments"] = add_text(call["arguments"], delta.get("partial_json") or "")
        if not calls: self.data["metadata"].pop("toolCalls")

    def collect(self, value):
        """Record a reply or a piece of a stream. One that cannot be read is left out, because the caller still has to get it."""
        try: self._collect(value)
        except GuardStopError: raise
        except Exception: pass

    def _collect(self, value):
        event = _dict(value)
        result = next((part for part in (event.get("response"), event.get("message")) if isinstance(part, dict) and part), event)
        if result.get("usage") and event.get("type") != "message_delta": self.usage(result["usage"], result.get("model"))
        if result.get("model"): self.data["modelId"] = result["model"]
        # Groq counts a stream's tokens on its last chunk, under `x_groq`, and has no option to ask for them.
        groq = event.get("x_groq")
        if isinstance(groq, dict) and groq.get("usage"): self.usage(groq["usage"])
        delta = event.get("delta") or {}
        choices = event.get("choices") or []
        piece = _dict(_dict(choices[0]).get("delta")) if choices else {}
        text = _plain_text(piece.get("content")) or _plain_text(delta.get("text") if isinstance(delta, dict) else delta if event.get("type") == "response.output_text.delta" else "")
        if text:
            self.data.setdefault("ttftMs", int((time.time() - self.started) * 1000))
            self.text = add_text(self.text, text)
        self._anthropic_tools(event, result)
        for call in map(_dict, piece.get("tool_calls") or []):
            # Chat completion streams send each tool call in pieces keyed by index; the arguments string arrives in fragments.
            index = call.get("index")
            entry = self.tool_calls.setdefault(index if isinstance(index, int) else 0, dict(id=None, type="function", function=dict(name="", arguments="")))
            entry["id"] = call.get("id") or entry["id"]
            function = call.get("function") or {}
            entry["function"]["name"] += function.get("name") or ""
            arguments = function.get("arguments") or ""
            entry["function"]["arguments"] = add_text(entry["function"]["arguments"], arguments if isinstance(arguments, str) else json.dumps(arguments))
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

    def finish(self, output=None, error=None, cancelled=False, ended_at=None, reader_left=False, vague_error=False):
        """End the step. `cancelled` records a failure; `reader_left` a stream that nobody reads any more, which is not one.
        `vague_error` tells the run's guard that the error text hides its cause, so it cannot show a repeat."""
        if self.ended: return
        self.ended = True
        step_closed(self.data["spanId"])
        self.data["latencyMs"] = elapsed_ms(self.started, ended_at)
        streamed = [dict(message=dict(role="assistant", content=self.text or None, tool_calls=[self.tool_calls[key] for key in sorted(self.tool_calls)]))] if self.tool_calls else self.text
        result = output if output is not None else self.calls if self.calls is not None else streamed
        calls = self.data["metadata"].get("toolCalls")
        if not result and calls: result = _called(calls, self.data["metadata"]["provider"])
        self.data["output"] = "[not captured]" if self.options.get("capture_output") is False else result
        if calls and self.options.get("capture_output") is False:
            self.data["metadata"]["toolCalls"] = [{key: value for key, value in call.items() if key != "arguments"} for call in calls]
        self.data["metadata"]["cancelled"] = cancelled or reader_left
        if self.data["metadata"].get("finishReason") in ("length", "max_tokens", "max_output_tokens"):
            # The model hit its token limit, so the answer is cut off; the tag makes that easy to filter for.
            self.data["tags"] = [*(getattr(self.client, "tags", None) or []), "truncated"]
        if error is not None or cancelled:
            self.data["errorType"] = "AbortError" if cancelled else error.__class__.__name__
            self.data["errorMessage"] = _clean_text("Stream cancelled before completion" if cancelled else str(error) or error.__class__.__name__)
            if error is not None:
                self.data["metadata"] = with_error_code(self.data["metadata"], error)
                cause_id = cause_step_id(error, self.data["spanId"], self.started_at)
                if cause_id: self.data["metadata"]["causeStepId"] = cause_id
                self.data["stackTrace"] = stack_trace(error, self.all_text)
        if self.guard and self.report_only and error is None and not cancelled: self.guard.note_outran(*([self.how_to_stop] if self.how_to_stop else []))
        self.count(result, error if error is not None else RuntimeError("cancelled") if cancelled else None, vague_error)
        if self.reported:
            self.error = error
            return
        if self.root: self.data["spanType"] = "error" if error is not None or cancelled else "run_end"
        sent = self.data if self.all_text or not self.held else hold_back(self.data, self.held)
        if self.options.get("capture_content") is not None and not resolve_capture_content(self.options["capture_content"]): sent = strip_span_content(sent)
        try: self.client.ingest(**sent)
        except Exception: pass
        if self.implicit:
            root = dict(sent, spanId=self.root_id, spanType="error" if error is not None or cancelled else "run_end", toolName=self.options.get("name") or self.data["metadata"]["provider"], parentSpanId=None, costUsd=0, inputTokens=0, outputTokens=0)
            root["metadata"] = dict(provider=self.data["metadata"]["provider"], implicitRoot=True)
            if sent["metadata"].get("contentRecorded") is False: root["metadata"]["contentRecorded"] = False
            if "errorCode" in self.data["metadata"]: root["metadata"]["errorCode"] = self.data["metadata"]["errorCode"]
            try: self.client.ingest(**root)
            except Exception: pass


def _called(calls, provider):
    """The output of a reply that only calls tools, in the provider's own shape."""
    def arguments(text):
        try: return json.loads(text)
        except ValueError: return text  # cut off, or never finished
    kind, key = ("function_call", "args") if provider == "google" else ("tool_use", "input")
    return [{"type": kind, "id": call["id"], "name": call["name"], **({key: arguments(call["arguments"] or "{}")} if "arguments" in call else {})} for call in calls]


def _stands_in_for(attribute):
    """`isinstance` sees the class of the wrapped object: frameworks check it before they use a client or a stream."""
    return property(lambda self: object.__getattribute__(self, attribute).__class__)


class _Stream:
    __class__ = _stands_in_for("raw")
    def __init__(self, raw, observation): self.raw, self.observation, self.reader = raw, observation, None
    def __getattr__(self, key):
        if key == "text_stream":
            if hasattr(self.raw, "__aiter__"):
                async def texts():
                    async for event in self:
                        text = _dict(_dict(event).get("delta")).get("text")
                        if text: yield text
                return texts()
            def texts():
                for event in self:
                    text = _dict(_dict(event).get("delta")).get("text")
                    if text: yield text
            return texts()
        return getattr(self.raw, key)
    # Reading piece by piece with next() keeps one reader open. A loop gets its own, which ends the step when the loop is left.
    def __iter__(self): return self.reader or self._read()
    def __aiter__(self): return self.reader or self._read_async()
    def __next__(self):
        self.reader = self.reader or self._read()
        return next(self.reader)
    async def __anext__(self):
        self.reader = self.reader or self._read_async()
        return await self.reader.__anext__()
    def _read(self):
        self.observation.reading = True
        complete = False
        try:
            for value in self.raw:
                self.observation.collect(value)
                if self.observation.hide_usage and _only_for_us(value): continue
                yield value
            complete = True
        except GeneratorExit: raise
        except BaseException as error:
            self.observation.finish(error=error)
            raise
        finally:
            if complete or not self.observation.managed: self.observation.finish(cancelled=not complete)
    async def _read_async(self):
        self.observation.reading = True
        complete = False
        try:
            async for value in self.raw:
                self.observation.collect(value)
                if self.observation.hide_usage and _only_for_us(value): continue
                yield value
            complete = True
        except GeneratorExit: raise
        except BaseException as error:
            self.observation.finish(error=error)
            raise
        finally:
            if complete or not self.observation.managed: self.observation.finish(cancelled=not complete)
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
    __class__ = _stands_in_for("raw")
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


class _HelperStreamManager:
    """The manager an OpenAI `.stream()` helper returns. The caller gets OpenAI's own stream object; the request behind
    it is what is recorded, and leaving the block ends that record when the stream was not read to its end."""
    __class__ = _stands_in_for("raw")
    def __init__(self, raw, observed): self.raw, self.observed = raw, observed
    def __getattr__(self, key): return getattr(self.raw, key)
    def _end(self, error, tb):
        # An error raised while OpenAI's helper read or parsed the reply belongs to the call; any other one is the caller leaving.
        failed = False
        while error is not None and tb is not None and not failed:
            failed = tb.tb_frame.f_globals.get("__name__", "").startswith("openai.lib.streaming")
            tb = tb.tb_next
        for observation in self.observed: observation.finish(error=error if failed else None, cancelled=not failed)
    def __enter__(self): return self.raw.__enter__()
    def __exit__(self, typ, error, tb):
        self._end(error, tb)
        return self.raw.__exit__(typ, error, tb)
    async def __aenter__(self): return await self.raw.__aenter__()
    async def __aexit__(self, typ, error, tb):
        self._end(error, tb)
        return await self.raw.__aexit__(typ, error, tb)


def _only_for_us(chunk):
    """True for the extra last chunk a chat stream gets when usage is asked for: token counts and no choices. The caller did
    not ask, and code that reads `choices[0]` of every chunk fails on it. The other chunks lose the empty `usage` they get."""
    if getattr(chunk, "usage", None) is not None: return getattr(chunk, "choices", None) == []
    fields = getattr(chunk, "model_fields_set", None)
    if isinstance(fields, set): fields.discard("usage")
    return False


def _is_raw_response(result):
    """True for the OpenAI SDK's `with_raw_response` result (used by CrewAI and others): the body is behind `.parse()`."""
    return callable(getattr(result, "parse", None)) and hasattr(result, "http_response") and not hasattr(result, "__aiter__")


def _is_stream(value):
    # A manager opens its stream in a `with` block. Datadog's stand-in for one can also be iterated, so the class it stands in
    # for is asked: a stream's own class always has an iterator.
    kind = value.__class__
    if (hasattr(kind, "__enter__") or hasattr(kind, "__aenter__")) and not (hasattr(kind, "__iter__") or hasattr(kind, "__aiter__")): return False
    return hasattr(value, "__aiter__") or hasattr(value, "__iter__") and hasattr(value, "close")


def _observe_parsed(parsed, obs):
    """Record what `.parse()` returned. A stream comes back wrapped, so it is recorded while the caller reads it."""
    if _is_stream(parsed):
        return _Stream(parsed, obs)
    if parsed is None or isinstance(parsed, (str, bytes)):
        obs.finish()  # an unreadable body: record the call without it
    else:
        _observe_result(parsed, obs)
    return parsed


def _observe_raw(result, obs):
    """Record a raw response. A whole body is read here: parse() caches its result, so the caller still gets the same object.

    A stream, and any body behind an async parse(), can only be read by the caller, so it is recorded when they parse it."""
    if inspect.iscoroutinefunction(result.parse): return _observe_on_parse(result, obs)
    try: parsed = result.parse()
    except Exception: parsed = None
    if _is_stream(parsed): return _observe_on_parse(result, obs)
    _observe_parsed(parsed, obs)
    return result


def _observe_on_parse(result, obs):
    parse, seen = result.parse, {}
    obs.hold("output", "error")
    context = contextvars.copy_context()  # The step may end in a garbage collection, while another run is open.
    def record(parsed):
        # parse() returns the same object every time, and so does this.
        if id(parsed) not in seen:
            body = _observe_parsed(parsed, obs)
            seen[id(parsed)] = (parsed, body)
            if isinstance(body, _Stream):
                obs.reading = False
                body.response_owner = result  # Callers often keep only the stream, and dropping the response ends the step.
                weakref.finalize(body, context.run, _end_unread, obs)
        return seen[id(parsed)][1]
    def parse_and_record(*args, **kwargs):
        obs.reading = True
        try: return record(parse(*args, **kwargs))
        except BaseException as error:
            obs.finish(error=error)
            raise
    async def parse_and_record_async(*args, **kwargs):
        obs.reading = True
        try: return record(await parse(*args, **kwargs))
        except BaseException as error:
            obs.finish(error=error)
            raise
    # The caller can also read the body without parse(), or never read it. The step then ends without a body, when the
    # response is closed or dropped.
    try:
        result.parse = parse_and_record_async if inspect.iscoroutinefunction(parse) else parse_and_record
        _after(result.http_response, ("close", "aclose"), lambda: _end_unread(obs))
        _after(result, ("close",), lambda: obs.finish(cancelled=True))
        weakref.finalize(result, context.run, _end_unread, obs)
    except Exception:
        obs.finish()  # a response that cannot be changed
    return result


def _end_unread(obs):
    if not obs.reading: obs.finish()


def _after(target, names, done):
    """Call `done` after each of the target's methods `names`, sync or async."""
    def wrap(method):
        def call(*args, **kwargs):
            try: return method(*args, **kwargs)
            finally: done()
        async def call_async(*args, **kwargs):
            try: return await method(*args, **kwargs)
            finally: done()
        return call_async if inspect.iscoroutinefunction(method) else call
    for name in names:
        method = getattr(target, name, None)
        if callable(method): setattr(target, name, wrap(method))


def _observe_result(result, obs):
    if _is_raw_response(result):
        return _observe_raw(result, obs)
    if _is_stream(result):
        return _Stream(result, obs)
    if hasattr(result, "__enter__") or hasattr(result, "__aenter__"):
        return _StreamManager(result, obs)
    obs.collect(result)
    value = _dict(result)
    if obs.data["spanType"] == "retrieval":
        # Embedding vectors are large and not useful in a trace, so only their count is recorded.
        data = value.get("data")
        obs.finish(dict(embeddings=len(data) if isinstance(data, list) else 0))
        return result
    obs.finish(value.get("choices", value.get("output", value.get("content", value))))
    return result


# Set while a wrapped client calls the provider, so auto-instrumentation does not record the call twice.
_inside_wrapped = Var("uncoil_inside_wrapped", default=False)


# (address, model) pairs that refused `stream_options`. Kept by address because many apps make a client per request.
_refuses_usage: Set[Any] = set()


def _usage_key(resource, model):
    client = getattr(resource, "_client", None) or getattr(getattr(resource, "_completions", None), "_client", None)
    address = getattr(client, "base_url", None)
    return (str(address), str(model)) if address else None


def _counts_unasked(key):
    """OpenRouter ends every stream with the counts, so there they belong to the caller."""
    return key is not None and _provider_from_base_url(key[0]) == "openrouter"


def _refused_usage(error):
    """True when the provider turned the request down because of the usage option, which some do not know."""
    if getattr(error, "status_code", None) not in (400, 422): return False
    # OpenAI's error message leaves out bodies that are not in its own format, such as {"detail": [...]}.
    try: body = error.response.text
    except Exception: body = None
    if body is not None and not body.strip(): return True  # No reason given, so it may be the option.
    reason = str(error) + (body or "")
    return "stream_options" in reason or "include_usage" in reason


def _takes(call, name):
    """True when `call` accepts the argument `name`, by name or through ``**kwargs``. Also when its signature cannot be read."""
    try: parameters = inspect.signature(call).parameters
    except Exception: return True
    return name in parameters or any(parameter.kind is parameter.VAR_KEYWORD for parameter in parameters.values())


def _failed_call(provider, obs, error):
    """End the step of a call that raised. The Anthropic library refuses a long request without streaming before it sends it,
    and callers such as Pydantic AI then stream, so inside a run that is no step. Alone, the step is all that shows it."""
    if provider == "anthropic" and not obs.implicit and isinstance(error, ValueError) and str(error).startswith("Streaming is required"): obs.drop()
    else: obs.finish(error=error)


def _traced_call(provider, path, value, args, kwargs, options, label=None, observed=None, resource=None, hold=False, report=None):
    """Run one provider call (`value`) and record it. Shared by wrapped clients and `auto_instrument`.

    `observed`, when given, is a list that receives the call's Observation. `resource` is the object `value` belongs to.
    `hold` is for calls that older versions did not record: their text is only sent with `capture_all_text` on.
    `report` gets the Observation when the call starts, and nothing is sent here.
    """
    # OpenAI's helpers pass every parameter on, with an Omit or NotGiven marker for the ones the caller left out.
    params = {key: item for key, item in kwargs.items() if type(item).__name__ not in ("Omit", "NotGiven")}
    hide_usage = False
    own_params = None  # The caller's request, kept while it can be sent again without the option added here.
    # The caller can read the bytes of a raw response, where nothing can be hidden, so nothing is added to that request.
    raw = "with_raw_response" in path or "X-Stainless-Raw-Response" in (params.get("extra_headers") or {})
    usage_key = _usage_key(resource, params.get("model"))
    if provider == "openai" and path.startswith("chat.") and params.get("stream") and not raw and not _counts_unasked(usage_key) and "include_usage" not in (params.get("stream_options") or {}) and usage_key not in _refuses_usage and _takes(value, "stream_options"):
        if not params.get("stream_options"): own_params = dict(params)
        params["stream_options"] = dict(params.get("stream_options") or {}, include_usage=True)
        hide_usage = True
    input_data = params.get("messages", params.get("input", ""))
    if params.get("system"): input_data = [dict(role="system", content=params["system"])] + list(params.get("messages", []))
    if params.get("instructions"): input_data = dict(instructions=params["instructions"], input=params.get("input"))
    obs = Observation(label or provider, params.get("model", ""), input_data, options, dict(type="llm_call") if report else None)
    if report:
        obs.reported = True
        step_closed(obs.data["spanId"])  # the tracing processor's own step for this call is the one that is watched
        report(obs)
    obs.hide_usage = hide_usage
    if hold: obs.hold()
    if observed is not None:
        obs.managed = True
        observed.append(obs)
    if path == "embeddings.create": obs.data["spanType"] = "retrieval"
    def send_own():
        # An async call is sent again after the caller's own guard was reset.
        token = _inside_wrapped.set(True)
        try: return value(*args, **own_params)
        finally: _inside_wrapped.reset(token)
    def accepted_own():
        obs.hide_usage = False
        if usage_key: _refuses_usage.add(usage_key)
    try:
        try: result = value(*args, **params)
        except Exception as error:
            if own_params is None or not _refused_usage(error): raise
            result = send_own()
            accepted_own()
    except BaseException as error:
        _failed_call(provider, obs, error)
        raise
    if inspect.isawaitable(result):
        async def receive():
            try: return await result
            except Exception as error:
                if own_params is None or not _refused_usage(error): raise
            reply = await send_own()
            accepted_own()
            return reply
        async def resolve():
            try: return _observe_result(await receive(), obs)
            except BaseException as error:
                _failed_call(provider, obs, error)
                raise
        return resolve()
    return _observe_result(result, obs)


def _traced_stream_helper(provider, path, resource, helper, args, kwargs, options, label=None, hold=False):
    """Run an OpenAI `.stream()` helper and record the `create` request it makes.

    `helper` is called with a copy of `resource` whose `create` is recorded, so the request is counted once and the
    helper's own events and final result stay as they are.
    """
    observed = []
    # Before openai 1.92 the chat helper lived under `client.beta` and used the client's own `chat.completions.create`.
    own_create = hasattr(resource, "create")
    create = resource.create if own_create else resource._client.chat.completions.create
    def traced_create(*create_args, **params):
        # The helper sends its request when the `with` block is entered, after the caller's own guard was reset.
        token = _inside_wrapped.set(True)
        try: return _traced_call(provider, path.replace(".stream", ".create"), create, create_args, params, options, label, observed, resource, hold)
        finally: _inside_wrapped.reset(token)
    recorded = copy.copy(resource)
    if own_create: recorded.create = traced_create
    else: recorded._client = SimpleNamespace(chat=SimpleNamespace(completions=SimpleNamespace(create=traced_create)))
    return _HelperStreamManager(helper(recorded, *args, **kwargs), observed)


def _init_recorded(resource, method):
    """Whether `init()` is on and recorded this call before 0.9.0 too, also when a wrapped client passed it on unrecorded."""
    patched = getattr(getattr(type(resource), method, None), "_uncoil_recorded_before", None)
    return bool(patched and patched())


# Calls that wrapped clients did not record before 0.9.0.
_HELD_PATHS = ("chat.completions.stream", "responses.stream", "messages.parse", "beta.messages.parse")

# What a wrapped client keeps for itself: its own fields, and what it records through. Code that replaces one of the latter has
# usually built on the recorded one, so passing it on to the client would record the call twice.
_KEPT_BY_PROXY = ("_target", "_provider", "_options", "_path", "_label", "_cache", "_hold", "chat", "responses", "embeddings", "messages", "beta", "with_options", "copy")


class _ClientProxy:
    __class__ = _stands_in_for("_target")
    def __init__(self, target, provider, options, path="", cache=None, label=None, hold=False):
        self._hold = hold  # older versions did not record what goes through this client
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
    def __setattr__(self, key, value):
        # A setting such as `api_key` belongs to the client, which reads it for every request.
        if key in _KEPT_BY_PROXY or self._path: object.__setattr__(self, key, value)
        else: setattr(self._target, key, value)
    def __delattr__(self, key):
        if key in self.__dict__: object.__delattr__(self, key)
        else: delattr(self._target, key)
    def __copy__(self):
        copied = object.__new__(_ClientProxy)
        copied.__dict__.update(self.__dict__, _target=copy.copy(self._target), _cache={})
        return copied
    def __getattr__(self, key):
        if key == "_target": raise AttributeError(key)  # not set yet, as while it is unpickled
        value = getattr(self._target, key)
        full_path = self._path + ("." if self._path else "") + key
        # OpenAI also offers the chat helpers under `client.beta.chat`, where they started.
        path = full_path[len("beta."):] if self._provider == "openai" and (full_path + ".").startswith("beta.chat.") else full_path
        allowed = ("chat.completions.create", "chat.completions.parse", "chat.completions.stream", "responses.create", "responses.parse", "responses.stream", "embeddings.create", "chat.completions.with_raw_response.create", "responses.with_raw_response.create", "embeddings.with_raw_response.create") if self._provider == "openai" else ("messages.create", "messages.parse", "messages.stream", "beta.messages.create", "beta.messages.parse", "beta.messages.stream", "messages.with_raw_response.create", "beta.messages.with_raw_response.create")
        hold = self._hold or path != full_path or path in _HELD_PATHS
        if hold and path in allowed: hold = not _init_recorded(self._target, key)
        if path in allowed and callable(value):
            def call(*args, **kwargs):
                token = _inside_wrapped.set(True)
                try:
                    if self._provider == "openai" and key == "stream":
                        return _traced_stream_helper(self._provider, path, self._target, lambda resource, *a, **k: resource.stream(*a, **k), args, kwargs, self._options, self._label, hold)
                    return _traced_call(self._provider, path, value, args, kwargs, self._options, self._label, resource=self._target, hold=hold)
                finally: _inside_wrapped.reset(token)
            return call
        if not self._path and key in ("with_options", "copy") and callable(value):
            return lambda *args, **kwargs: _ClientProxy(value(*args, **kwargs), self._provider, self._options, label=self._label, hold=True)
        if self._provider == "anthropic" and path in ("beta.messages.tool_runner", "beta.messages.thread") and callable(value):
            # These make their own requests later, through the client of the object they are called on.
            recorded = copy.copy(self._target)
            recorded._client = _ClientProxy(self._target._client, self._provider, self._options, hold=True)
            return getattr(recorded, key)
        if path in ("chat", "chat.completions", "chat.completions.with_raw_response", "responses", "responses.with_raw_response", "embeddings", "embeddings.with_raw_response", "messages", "messages.with_raw_response", "beta", "beta.messages", "beta.messages.with_raw_response"):
            if full_path not in self._cache: self._cache[full_path] = _ClientProxy(value, self._provider, self._options, full_path, self._cache, self._label, hold)
            return self._cache[full_path]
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
