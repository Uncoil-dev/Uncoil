"""One-line tracing for the Google Gen AI SDK (`google-genai`). The provider library stays optional."""
import base64
import inspect
import json
import time
import warnings
from typing import Any
from .cut import add_text
from .integrations import Observation, _dict, _stands_in_for

_PROVIDER = "google"


def _parts(response):
    candidates = response.get("candidates") or []
    content = _dict(candidates[0]).get("content") if candidates else None
    return [_dict(part) for part in (_dict(content).get("parts") or [])]


def _text(response):
    # Reads the parts directly: the SDK's `.text` property logs a warning when the reply also holds a function call.
    try: return "".join(part["text"] for part in _parts(response) if isinstance(part.get("text"), str) and not part.get("thought"))
    except Exception: return ""


def _record(obs, value):
    """Fold one response, or one stream chunk, into the observation. What cannot be read is left out, because the caller still has to get it."""
    try: _read(obs, value)
    except Exception: pass


def _read(obs, value):
    response = _dict(value)
    usage = _dict(response.get("usage_metadata"))
    if usage:
        # Gemini counts reasoning tokens apart from candidate tokens but bills both as output.
        obs.usage(dict(usage, input_tokens=usage.get("prompt_token_count") or 0,
                       output_tokens=(usage.get("candidates_token_count") or 0) + (usage.get("thoughts_token_count") or 0)),
                  response.get("model_version"))
    metadata = obs.data["metadata"]
    for part in _parts(response):
        call = _dict(part.get("function_call"))
        if call:
            metadata.setdefault("toolCalls", []).append(dict(id=call.get("id"), name=call.get("name"), arguments=add_text("", json.dumps(call.get("args") or {}, default=str))))
    candidates = response.get("candidates") or []
    reason = _dict(candidates[0]).get("finish_reason") if candidates else None
    if reason:
        metadata["finishReason"] = str(getattr(reason, "value", reason))
        if metadata["finishReason"] == "MAX_TOKENS" and "truncated" not in (obs.data.get("tags") or []):
            obs.data["tags"] = [*(getattr(obs.client, "tags", None) or []), "truncated"]


def _plain(value):
    """Plain data for the trace: model objects become dicts without empty fields, image bytes become base64 text."""
    if isinstance(value, (bytes, bytearray)):
        return f"[{len(value)} bytes not sent]"
    if isinstance(value, (list, tuple)):
        return [_plain(item) for item in value]
    if isinstance(value, dict):
        mime = value.get("mime_type") or value.get("mimeType")
        if isinstance(value.get("data"), (bytes, bytearray)) and isinstance(mime, str) and mime.lower().startswith("image/"):
            value = {**value, "data": base64.b64encode(bytes(value["data"])).decode("ascii")}
        return {key: _plain(item) for key, item in value.items()}
    dump = getattr(value, "model_dump", None)
    if callable(dump):
        try:
            dumped = dump(exclude_none=True)
        except TypeError:
            try:
                dumped = dump()
            except Exception:
                return value
        except Exception:
            return value
        if isinstance(dumped, dict):
            return _plain({key: item for key, item in dumped.items() if item is not None and item != [] and item != {}})
        return _plain(dumped)
    return value


def _input(params):
    config = _dict(params.get("config"))
    system = config.get("system_instruction") or config.get("systemInstruction")
    contents = params.get("contents", "")
    try: contents, system = _plain(contents), _plain(system)
    except Exception: pass  # a value that cannot be read here must not stop the call to Google
    return dict(systemInstruction=system, contents=contents) if system else contents


def _start(params, options):
    return Observation(_PROVIDER, params.get("model", ""), _input(params), options)


def _generate(call, args, params, options):
    obs = _start(params, options)
    try: result = call(*args, **params)
    except BaseException as error:
        obs.finish(error=error)
        raise
    if inspect.isawaitable(result):
        async def resolve():
            try: return _done(obs, await result)
            except BaseException as error:
                obs.finish(error=error)
                raise
        return resolve()
    return _done(obs, result)


def _done(obs, response):
    _record(obs, response)
    obs.finish(_text(_dict(response)))
    return response


def _stream_sync(raw, obs):
    text, complete = "", False
    try:
        for chunk in raw:
            delta = _text(_dict(chunk))
            if delta:
                obs.data.setdefault("ttftMs", int((time.time() - obs.started) * 1000))
                text = add_text(text, delta)
            _record(obs, chunk)
            yield chunk
        complete = True
    except GeneratorExit: raise
    except BaseException as error:
        obs.finish(text, error=error)
        raise
    finally: obs.finish(text, cancelled=not complete)


async def _stream_async(raw, obs):
    text, complete = "", False
    try:
        async for chunk in raw:
            delta = _text(_dict(chunk))
            if delta:
                obs.data.setdefault("ttftMs", int((time.time() - obs.started) * 1000))
                text = add_text(text, delta)
            _record(obs, chunk)
            yield chunk
        complete = True
    except GeneratorExit: raise
    except BaseException as error:
        obs.finish(text, error=error)
        raise
    finally: obs.finish(text, cancelled=not complete)


def _generate_stream(call, args, params, options):
    obs = _start(params, options)
    try: result = call(*args, **params)
    except BaseException as error:
        obs.finish(error=error)
        raise
    if inspect.isawaitable(result):  # the async client returns the iterator from a coroutine
        async def resolve():
            try: return _stream_async(await result, obs)
            except BaseException as error:
                obs.finish(error=error)
                raise
        return resolve()
    return _stream_sync(result, obs)


def _warn_about_chats():
    """Chats keep their own reference to the unwrapped models, so their calls never pass through the wrapper."""
    try:
        warnings.warn("Uncoil does not record calls through client.chats of a wrapped Gemini client. Use client.models.generate_content, "
                      "or put chat.send_message in uncoil.span(\"gemini\", type=\"llm\") and set model, input_tokens and output_tokens.", stacklevel=3)
    except Warning: pass  # an app that turns warnings into errors must keep working after an update


class _GoogleProxy:
    """Traces `generate_content` and `generate_content_stream` on `models` (and `aio.models`); everything else passes through."""
    __class__ = _stands_in_for("_target")
    def __init__(self, target, options, path=""):
        self._target, self._options, self._path = target, options, path
    def __getattr__(self, key):
        if key == "_target": raise AttributeError(key)  # not set yet, as while it is copied
        value = getattr(self._target, key)
        path = self._path + ("." if self._path else "") + key
        if self._path.endswith("models") and callable(value) and key in ("generate_content", "generate_content_stream"):
            run = _generate if key == "generate_content" else _generate_stream
            return lambda *args, **params: run(value, args, params, self._options)
        if path in ("models", "aio", "aio.models"):
            return _GoogleProxy(value, self._options, path)
        if path in ("chats", "aio.chats"): _warn_about_chats()
        return value


def _can_record(provider_client):
    try:
        return (hasattr(getattr(provider_client, "models", None), "generate_content")
                or hasattr(getattr(getattr(provider_client, "aio", None), "models", None), "generate_content"))
    except Exception: return True  # a client that cannot be inspected yet may still work later


def wrap_google_genai(provider_client: Any, **options: Any) -> Any:
    """Wrap a `google.genai.Client`: `client.models` and `client.aio.models` record generate_content and generate_content_stream. Calls through `client.chats` are not recorded, and a warning says so."""
    if isinstance(provider_client, _GoogleProxy): return provider_client
    if not _can_record(provider_client):
        try:
            warnings.warn("uncoil.wrap_google_genai() records nothing for this object: it needs a google.genai.Client. "
                          "The older google-generativeai package (genai.GenerativeModel) is not supported. Move to google-genai, "
                          "or put each call in uncoil.span(\"gemini\", type=\"llm\") and set model, input_tokens and output_tokens.", stacklevel=2)
        except Warning: pass  # an app that turns warnings into errors must keep working after an update
    return _GoogleProxy(provider_client, options)
