"""Keeps one step open while a generator is read.

A generator pauses at every `yield`, and whatever it set in context variables then leaks to the code reading it.
Web servers also read each item in a new copy of the context, where those values are gone. So the values that say
which run and step is current are put in place only while the generator's own code runs, and taken out at each `yield`.
"""
import asyncio
import codecs
import functools
import inspect
import re
import sys
import time
import weakref
from contextvars import ContextVar, Token
from typing import Any, Callable, ContextManager, Dict, Iterator, List, Optional, Sequence, Tuple

# How long the end of a stream may wait for the run's last spans, when its route called flush() before returning it.
END_WAIT_SECONDS = 2.0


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

    def unsent(self) -> Iterator[float]:
        """Pauses to make before the reader is told that the stream ended, until its spans are sent."""
        return iter(())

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


class OpenStep:
    """Runs a function inside a step, and can leave the step open when the function returned a stream that is read later."""

    def __init__(self, step: ContextManager[Any], variables: Sequence["ContextVar[Any]"], max_items: int, capture_output: bool = True):
        self._step = step
        self._variables = variables
        self._max_items = max_items
        self._capture_output = capture_output
        self._before: List[Tuple["ContextVar[Any]", "Token[Any]"]] = []
        self._opened: Any = None
        self._handed_over = False

    def __enter__(self) -> "OpenStep":
        self._before = [(var, var.set(var.get())) for var in self._variables]
        self._opened = self._step.__enter__()
        return self

    def __exit__(self, *error: Any) -> Optional[bool]:
        if not self._handed_over:
            return self._step.__exit__(*error)
        for var, token in self._before:
            var.reset(token)
        return None

    def result(self, value: Any) -> Any:
        """Record what the function returned, and return what the caller gets. A generator, or a FastAPI or Starlette response
        with a streamed body, keeps the step open until it was read. The response stays the same object."""
        # An old-style coroutine is a generator too, but it is awaited and not read.
        if inspect.isasyncgen(value) or inspect.isgenerator(value) and not inspect.isawaitable(value):
            return self._hand_over(value, _HandedOver(self._step, self._variables, {}, self._max_items, self._capture_output))
        body = _streamed_body(value)
        if body is None:
            if self._capture_output: self._opened.set_output(value)
            return value
        try:
            value.body_iterator = body
        except Exception:  # a response class of the app that does not let its body be replaced is left as it is
            return value
        stream = _HandedOverBody(self._step, self._variables, {}, self._max_items, self._capture_output)
        stream.media_type = value.headers.get("content-type") or ""
        value.body_iterator = self._hand_over(body if inspect.isasyncgen(body) else _as_generator(body), stream)
        return value

    def _hand_over(self, generator: Any, stream: "_HandedOver") -> Any:
        stream.adopt(self._opened)
        self._handed_over = True
        traced = wrap_generator(lambda: generator, lambda args, kwargs: stream, inspect.isasyncgen(generator))()
        # A generator that is dropped before its first item never runs any code, so its step is ended from here.
        weakref.finalize(traced, stream.dropped)
        return traced


class _HandedOver(StreamStep):
    """The step of a stream whose function has already returned."""
    _started = False
    _flushed = False
    _left = False

    def adopt(self, opened: Any) -> None:
        self._opened = opened
        self._flushes = opened.sender.flushes if opened.sender else 0
        self._saved = [var.get() for var in self._variables]
        self._last_item_at = time.time()
        if self._capture_output:
            opened.set_output(self._items)

    def __enter__(self) -> "StreamStep":
        self._started = True
        self._flushed = bool(self._opened.sender) and self._opened.sender.flushes != self._flushes
        return self

    def closed_by_reader(self) -> None:
        self._left = True
        super().closed_by_reader()

    def __exit__(self, *error: Any) -> Optional[bool]:
        self._left = self._left or isinstance(error[1], (GeneratorExit, asyncio.CancelledError))
        return super().__exit__(*error)

    def unsent(self) -> Iterator[float]:
        # A route that called flush() before it returned the stream may be frozen once the answer ends, so the last spans go
        # first. A reader that left is not kept: its work is being cancelled.
        if not self._flushed or self._left: return
        deadline = time.monotonic() + END_WAIT_SECONDS
        # Only what is waiting now: on a busy server new spans keep coming.
        sent = self._opened.sender.sent_marker()
        while not sent() and time.monotonic() < deadline:
            yield 0.005

    def dropped(self) -> None:
        # Python calls this before it closes a generator, so one that has started is left to end its own step.
        if not self._started:
            self.closed_by_reader()
            try:
                self.__exit__(GeneratorExit, GeneratorExit(), None)
            except GeneratorExit:
                pass


class _HandedOverBody(_HandedOver):
    """The same for the body of a response, recorded as its text. For audio, images and other data only the type and size."""

    def __init__(self, *args: Any):
        super().__init__(*args)
        self.media_type = ""
        self._decoder = codecs.getincrementaldecoder("utf-8")("replace")
        self._text: List[str] = []
        self._length = 0
        self._size = 0

    def add(self, item: Any) -> None:
        if not isinstance(item, (str, bytes, bytearray, memoryview)):
            return super().add(item)  # an event object that the response class turns into text itself
        self._last_item_at = time.time()
        is_text = not self.media_type or re.match(r"text/|.*(json|xml)", self.media_type, re.I)
        self._size += item.nbytes if isinstance(item, memoryview) else len(item)
        # Twice the recorded size, so a secret at the cut is still seen whole and a long answer is not kept in memory.
        if is_text and self._length < 2 * self._max_items:
            text = item if isinstance(item, str) else self._decoder.decode(bytes(item))
            self._text.append(text)
            self._length += len(text)

    def __exit__(self, *error: Any) -> Optional[bool]:
        if self._capture_output and not self._items:
            self._opened.set_output("".join(self._text) if self._text or not self._size else f"[{self.media_type}, {self._size} bytes]")
        return super().__exit__(*error)


def _streamed_body(value: Any) -> Any:
    """The body of a Starlette (and so FastAPI) response that is sent in pieces, or None."""
    responses = sys.modules.get("starlette.responses")
    if responses is None or not isinstance(value, responses.Response):
        return None
    body = getattr(value, "body_iterator", None)
    return body if hasattr(body, "__aiter__") else None


async def _as_generator(source: Any) -> Any:
    """Read any async iterable as a generator. It is closed like one, if it can be, when the reader leaves."""
    try:
        async for item in source:
            yield item
    except GeneratorExit:
        close = getattr(source, "aclose", None)
        if close is not None: await close()
        raise


def _first_item(generator: Any) -> Tuple[Any, bool]:
    """Ask for the first item without the event loop noticing this generator, so that closing an abandoned stream is left
    to its wrapper. A loop closes every async generator it has seen, all at once: with both on its list, the agent's
    cleanup would be started twice and fail. Also tells whether the loop knew the generator already, because the agent
    read an item before it returned the stream."""
    unseen: List[Any] = []
    hooks = sys.get_asyncgen_hooks()
    # The empty finalizer keeps the garbage collector from closing the generator itself, which cuts off its async cleanup.
    sys.set_asyncgen_hooks(unseen.append, lambda _: None)
    try:
        return generator.asend(None), not unseen
    finally:
        sys.set_asyncgen_hooks(*hooks)


async def _closed_by_loop(generator: Any) -> None:
    """If the event loop is closing this generator as well, let it finish. Two closes at once fail."""
    if not _in_event_loop(): return
    await asyncio.sleep(0)
    while generator.ag_running:
        await asyncio.sleep(0.001)


def _in_event_loop() -> bool:
    try:
        asyncio.get_running_loop()
        return True
    except RuntimeError:
        return False


def is_stream_function(func: Callable[..., Any]) -> bool:
    """Whether calling this gives a stream. An old-style coroutine is a generator function too, but it is awaited and not read."""
    flags = getattr(getattr(func, "__code__", None), "co_flags", 0)
    return inspect.isasyncgenfunction(func) or inspect.isgeneratorfunction(func) and not flags & inspect.CO_ITERABLE_COROUTINE


def wrap_generator(func: Callable[..., Any], open_stream: Callable[[tuple, Dict[str, Any]], ContextManager[StreamStep]],
                   is_async: Optional[bool] = None) -> Callable[..., Any]:
    """Wrap a normal or async generator function. Values sent in, errors thrown in, early closes, the return value and
    errors raised all pass through unchanged, and the result is still a generator function."""
    if inspect.isasyncgenfunction(func) if is_async is None else is_async:
        @functools.wraps(func)
        async def asyncgen_wrapper(*args, **kwargs):
            stream = None
            try:
                with open_stream(args, kwargs) as stream:
                    generator = func(*args, **kwargs)
                    first, known_to_loop = _first_item(generator)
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
                                if known_to_loop: await _closed_by_loop(generator)
                                if generator.ag_frame is None: raise
                            resume, value = generator.athrow, error
            finally:
                if stream is not None and _in_event_loop():
                    for pause in stream.unsent(): await asyncio.sleep(pause)
        return asyncgen_wrapper

    @functools.wraps(func)
    def generator_wrapper(*args, **kwargs):
        stream = None
        try:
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
        finally:
            if stream is not None and not _in_event_loop():
                for pause in stream.unsent(): time.sleep(pause)
    return generator_wrapper
