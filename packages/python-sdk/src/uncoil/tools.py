import asyncio
import functools
import inspect
import time
from datetime import datetime, timezone
from typing import Any, Callable, Dict, Optional


def _mcp_error(value: Any) -> Optional[Exception]:
    """An MCP tool reports failure by returning an error result (`isError` true) rather than raising."""
    if isinstance(value, dict):
        flagged, content = value.get("isError"), value.get("content")
    else:
        flagged, content = getattr(value, "isError", None), getattr(value, "content", None)
    if flagged is not True:
        return None
    parts = content if isinstance(content, (list, tuple)) else []
    texts = [p.get("text") if isinstance(p, dict) else getattr(p, "text", None) for p in parts]
    return Exception("\n".join(t for t in texts if isinstance(t, str) and t) or "Tool returned an error result")


def _wrap(name: str, fn: Callable, client: Any = None) -> Callable:
    from . import _client, _clean_text  # imported late: this module is loaded from the package itself
    from .guard import GuardStep, current_guard
    from .privacy import with_error_code
    from .stack import stack_trace

    def describe(args, kwargs):
        return {"args": list(args), "kwargs": kwargs} if kwargs or len(args) != 1 else args[0]

    def check(args, kwargs):
        """Ask the run's guard before the tool runs; a stop raises and the tool never starts."""
        guard = current_guard()
        step = GuardStep(name, "tool", describe(args, kwargs))
        return (guard, step, guard.before_step(step)) if guard else (None, step, 0)

    def record(args, kwargs, output, started, error=None, guarded=(None, None, 0)):
        data = {
            "spanType": "tool_call",
            "toolName": name,
            "input": describe(args, kwargs),
            "output": output,
            "createdAt": datetime.fromtimestamp(started, timezone.utc).isoformat(),
            "latencyMs": int((time.time() - started) * 1000),
        }
        if error is None:
            error = _mcp_error(output)
        if error is not None:
            data["errorType"] = type(error).__name__
            data["errorMessage"] = _clean_text(str(error) or type(error).__name__)
            data["stackTrace"] = stack_trace(error, getattr(_client(client), "capture_all_text", False))
            data["metadata"] = with_error_code(None, error)
        guard, step, reserved = guarded
        if guard:
            guard.after_step(step, {"output": output, "error": error}, reserved)
        try:
            _client(client).ingest(**data)
        except Exception:
            pass  # telemetry must never change how the tool behaves

    if inspect.iscoroutinefunction(fn):
        @functools.wraps(fn)
        async def async_wrapper(*args, **kwargs):
            guarded = check(args, kwargs)
            started = time.time()
            try:
                result = await fn(*args, **kwargs)
            except (Exception, asyncio.CancelledError) as error:
                # A tool cut off by a timeout or a cancelled task raises CancelledError, which is not an Exception.
                record(args, kwargs, None, started, error, guarded)
                raise
            record(args, kwargs, result, started, guarded=guarded)
            return result
        return async_wrapper

    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        guarded = check(args, kwargs)
        started = time.time()
        try:
            result = fn(*args, **kwargs)
        except Exception as error:
            record(args, kwargs, None, started, error, guarded)
            raise
        if inspect.isawaitable(result):
            # A callable object with an async __call__ looks synchronous but returns a coroutine: record once it is awaited.
            async def finish():
                try:
                    value = await result
                except Exception as error:
                    record(args, kwargs, None, started, error, guarded)
                    raise
                record(args, kwargs, value, started, guarded=guarded)
                return value
            return finish()
        record(args, kwargs, result, started, guarded=guarded)
        return result
    return wrapper


def trace_tools(tools: Dict[str, Callable], client: Optional[Any] = None) -> Dict[str, Callable]:
    """Trace a set of tools in one line.

        tools = trace_tools({"search_docs": search_docs, "send_email": send_email})

    The returned dict has the same keys and the functions behave the same; each call is recorded as a tool step.
    Works with plain and async functions.
    """
    return {name: _wrap(name, fn, client) if callable(fn) else fn for name, fn in tools.items()}
