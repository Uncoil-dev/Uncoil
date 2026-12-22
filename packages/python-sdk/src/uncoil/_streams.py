"""Keeps one step open while a generator is read.

A generator pauses at every `yield`, and whatever it set in context variables then leaks to the code reading it.
Web servers also read each item in a new copy of the context, where those values are gone. So the values that say
which run and step is current are put in place only while the generator's own code runs, and taken out at each `yield`.
"""
import asyncio
import functools
import inspect
import sys
import time
from contextvars import ContextVar, Token
from typing import Any, Callable, ContextManager, Dict, List, Optional, Sequence, Tuple


# When a stream was abandoned: the time its last item went out, and the time it was closed.
_abandoned: "ContextVar[Optional[Tuple[float, float]]]" = ContextVar("uncoil_stream_abandoned", default=None)


def elapsed_ms(started: float, ended: Optional[float] = None) -> int:
    """How long a step took. A stream nobody reads any more can sit in memory for minutes before Python closes it; that
    wait is left out."""
    ended = ended or time.time()
    gap = _abandoned.get()
    if gap and started <= gap[0] and ended >= gap[1]:
        ended -= gap[1] - gap[0]
    return int((ended - started) * 1000)


def restore(var: "ContextVar[Any]", token: "Token[Any]", value: Any) -> None:
    """Undo `var.set(value)`, also when a generator opened a step in one context and ends it in another."""
    try:
        var.reset(token)
    except ValueError:
        if value is not None and var.get(None) is value:
            var.set(None if token.old_value is Token.MISSING else token.old_value)


class StreamStep:
    """An open step for one stream. Use it as a context manager, and run the generator's code inside `active()`."""

    def __init__(self, step: ContextManager[Any], variables: Sequence["ContextVar[Any]"], initial: Dict["ContextVar[Any]", Any],
                 max_items: int, capture_output: bool = True):
        self._step = step
        self._variables = (*variables, _abandoned)
        self._initial = initial
        self._saved: Optional[List[Any]] = None
        self._items: List[Any] = []
        self._last_item_at = 0.0
        self._opened: Any = None
        self._max_items = max_items if capture_output else 0
        self._capture_output = capture_output

    def active(self) -> "_Active":
        return _Active(self)

    def closed_by_reader(self) -> None:
        assert self._saved is not None
        self._saved[-1] = (self._last_item_at, time.time())  # _abandoned is the last variable

    def add(self, item: Any) -> None:
        self._last_item_at = time.time()
        # Items past this count could never fit in the recorded output, so a long stream is not kept in memory.
        if len(self._items) < self._max_items:
            self._items.append(item)

    def __enter__(self) -> "StreamStep":
        with self.active():
            step = self._opened = self._step.__enter__()
            # Set now and filled as items pass, so a stream that is stopped early still shows what it sent.
            if self._capture_output:
                step.set_output(self._items)
        return self

    def __exit__(self, *error: Any) -> Optional[bool]:
        # The reader left. That reaches the agent as a close or, in the middle of an await, as a cancelled task; both are the
        # end of the stream and not a failure of the agent.
        if isinstance(error[1], (GeneratorExit, asyncio.CancelledError)):
            self._opened.metadata["cancelled"] = True
            error = (GeneratorExit, GeneratorExit(), None)
        with self.active():
            return self._step.__exit__(*error)


class _Active:
    def __init__(self, stream: StreamStep):
        self._stream = stream
        self._tokens: List[Tuple["ContextVar[Any]", "Token[Any]"]] = []

    def __enter__(self) -> None:
        stream = self._stream
        if stream._saved is None:
            stream._saved = [stream._initial.get(var, var.get()) for var in stream._variables]
        self._tokens = [(var, var.set(value)) for var, value in zip(stream._variables, stream._saved)]

    def __exit__(self, *error: Any) -> None:
        stream = self._stream
        stream._saved = [var.get() for var in stream._variables]
        for var, token in self._tokens:
            try:
                var.reset(token)
            except ValueError:
                pass  # a stream abandoned in the middle of an await is cleaned up in another context, which never held these values


def _first_item(generator: Any) -> Any:
    """Ask for the first item without the event loop noticing this generator, so that closing an abandoned stream is left
    to its wrapper. A loop closes every async generator it has seen, all at once: with both on its list, the agent's
    cleanup would be started twice and fail."""
    hooks = sys.get_asyncgen_hooks()
    sys.set_asyncgen_hooks(None, None)
    try:
        return generator.asend(None)
    finally:
        sys.set_asyncgen_hooks(*hooks)


def wrap_generator(func: Callable[..., Any], open_stream: Callable[[tuple, Dict[str, Any]], ContextManager[StreamStep]]) -> Callable[..., Any]:
    """Wrap a normal or async generator function. Values sent in, errors thrown in, early closes, the return value and
    errors raised all pass through unchanged, and the result is still a generator function."""
    if inspect.isasyncgenfunction(func):
        @functools.wraps(func)
        async def asyncgen_wrapper(*args, **kwargs):
            with open_stream(args, kwargs) as stream:
                generator = func(*args, **kwargs)
                first = _first_item(generator)
                resume, value = lambda _: first, None
                while True:
                    with stream.active():
                        try:
                            item = await resume(value)
                        except StopAsyncIteration:
                            return
                        finally:
                            value = None
                    stream.add(item)
                    try:
                        value = yield item
                        resume = generator.asend
                    except BaseException as error:
                        # GeneratorExit too: the agent's own cleanup runs, and answers as it would without the wrapper.
                        if isinstance(error, GeneratorExit):
                            stream.closed_by_reader()
                        resume, value = generator.athrow, error
        return asyncgen_wrapper

    @functools.wraps(func)
    def generator_wrapper(*args, **kwargs):
        with open_stream(args, kwargs) as stream:
            generator = func(*args, **kwargs)
            resume, value = generator.send, None
            while True:
                with stream.active():
                    try:
                        item = resume(value)
                    except StopIteration as stop:
                        return stop.value
                    finally:
                        value = None
                stream.add(item)
                try:
                    value = yield item
                    resume = generator.send
                except BaseException as error:
                    if isinstance(error, GeneratorExit):
                        stream.closed_by_reader()
                    resume, value = generator.throw, error
    return generator_wrapper
