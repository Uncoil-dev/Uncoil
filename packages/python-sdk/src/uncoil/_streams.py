"""Keeps one step open while a generator is read.

A generator pauses at every `yield`, and whatever it set in context variables then leaks to the code reading it.
Web servers also read each item in a new copy of the context, where those values are gone. So the values that say
which run and step is current are put in place only while the generator's own code runs, and taken out at each `yield`.
"""
import asyncio
import codecs
import functools
import inspect
import os
import re
import sys
import time
import weakref
from typing import Any, Callable, ContextManager, Dict, Iterator, List, Optional, Sequence, Tuple

from ._collecting import Var
from ._safe import Moment, passed

# How long the end of a stream may wait for the run's last spans, when its route called flush() before returning it.
END_WAIT_SECONDS = 2.0


# When a stream was abandoned: the time its last item went out, and the time it was closed.
_abandoned: "Var[Optional[Tuple[float, float]]]" = Var("uncoil_stream_abandoned", default=None)


def elapsed_ms(started: float, ended: Optional[float] = None) -> int:
    """How long a step took. A stream nobody reads any more can sit in memory for minutes before Python closes it; that
    wait is left out."""
    ended = ended or Moment.now()
    took, gap = passed(started, ended), _abandoned.get()
    if gap and started <= gap[0] and ended >= gap[1]:
        took -= passed(*gap)
    return max(0, int(took * 1000))


def restore(var: "Var[Any]", token: Any, value: Any) -> None:
    """Undo `var.set(value)`, also when a generator opened a step in one context and ends it in another."""
    try:
        var.reset(token)
    except ValueError:
        if value is not None and var.get() is value:
            var.put_back(token)


# Streams whose step has not ended, with the process that opened them: a forked child does not end those of its parent.
_open: "Dict[int, Tuple[int, weakref.ref[StreamStep]]]" = {}


def end_open_streams() -> None:
    """End the steps of streams that are still half read when the program ends. Python closes them later, when nothing can be
    sent any more, and their runs would never end. The app's own code in them does not run here."""
    for process, reference in _open.copy().values():
        stream = reference() if process == os.getpid() else None
        try:
            if stream is not None:
                stream.closed_by_reader()
                stream.__exit__(GeneratorExit, GeneratorExit(), None)
        except (Exception, GeneratorExit):
            pass


class StreamStep:
    """An open step for one stream. Use it as a context manager, and run the generator's code inside `active()`."""

    def __init__(self, step: ContextManager[Any], variables: Sequence["Var[Any]"], initial: Dict["Var[Any]", Any],
                 max_items: int, capture_output: bool = True, sent_before: bool = False):
        # Versions before 0.9.0 recorded the items of these streams too, if they were read to the end.
        self._sent_before = sent_before
        self._step = step
        self._variables = (*variables, _abandoned)
        self._initial = initial
        self._saved: Optional[List[Any]] = None
        self._items: List[Any] = []
        self._last_item_at = 0.0
        self._opened: Any = None
        self._max_items = max_items if capture_output else 0
        self._capture_output = capture_output
        self._count = 0
        self._keeps_items = False

    def active(self) -> "_Active":
        return _Active(self)

    def closed_by_reader(self) -> None:
        assert self._saved is not None
        self._saved[-1] = (self._last_item_at, Moment.now())  # _abandoned is the last variable

    def unsent(self) -> Iterator[float]:
        """Pauses to make before the reader is told that the stream ended, until its spans are sent."""
        return iter(())

    def _opened_now(self) -> None:
        """The output is set now and filled as items pass, so a stream that is stopped early still shows what it sent."""
        _open[id(self)] = (os.getpid(), weakref.ref(self))
        self._opened.hides_error = not self._sent_before
        self._keeps_items = self._capture_output and (self._opened.all_text or self._sent_before)
        if self._keeps_items: self._opened.set_output(self._items)

    def _size_note(self) -> str:
        """What the step shows when the streamed text itself is not recorded."""
        return f"[stream, {self._count} parts]" if self._count else ""

    def add(self, item: Any) -> None:
        self._last_item_at = Moment.now()
        self._count += 1
        # Items past this count could never fit in the recorded output, so a long stream is not kept in memory.
        if self._keeps_items and len(self._items) < self._max_items:
            self._items.append(item)

    def __enter__(self) -> "StreamStep":
        with self.active():
            self._opened = self._step.__enter__()
            self._opened_now()
        return self

    def __exit__(self, *error: Any) -> Optional[bool]:
        if _open.pop(id(self), None) is None:
            return None  # ended by `end_open_streams`
        cut_short = error[1] is not None and self._opened.output is self._items and not self._opened.all_text
        if self._capture_output and (cut_short or not self._keeps_items and self._opened.output is None):
            self._opened.set_output(self._size_note())
        # The reader left. That reaches the agent as a close or, in the middle of an await, as a cancelled task; both are the
        # end of the stream and not a failure of the agent.
        if isinstance(error[1], (GeneratorExit, asyncio.CancelledError)):
            self._opened.metadata["cancelled"] = True
            left = GeneratorExit()
            try:
                with self.active():
                    return self._step.__exit__(GeneratorExit, left, None)
            finally:
                # Before Python 3.11 this error and its frames keep each other alive, and with them what the agent was reading.
                left.__traceback__ = left.__context__ = None
        with self.active():
            return self._step.__exit__(*error)


class _Active:
    def __init__(self, stream: StreamStep):
        self._stream = stream
        self._tokens: List[Tuple["Var[Any]", Any]] = []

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


class _Flushes:
    """The clients that were flushed since one step opened, by the code that opened it."""

    def __init__(self) -> None:
        self.clients: List[Any] = []


# The steps this request (or thread) opened that may still turn into a stream. A flush() in another request has its own.
_flushes: "Var[Tuple[weakref.ref[_Flushes], ...]]" = Var("uncoil_stream_flushes", default=())


def note_flush(client: Any) -> None:
    for reference in _flushes.get():
        noted = reference()
        if noted is not None and client not in noted.clients:
            noted.clients.append(client)


class OpenStep:
    """Runs a function inside a step, and can leave the step open when the function returned a stream that is read later."""

    def __init__(self, step: ContextManager[Any], variables: Sequence["Var[Any]"], max_items: int, capture_output: bool = True):
        self._step = step
        self._variables = variables
        self._max_items = max_items
        self._capture_output = capture_output
        self._before: List[Tuple["Var[Any]", Any]] = []
        self.opened: Any = None
        self.handed_over = False
        self._flushes = _Flushes()

    def __enter__(self) -> "OpenStep":
        # Left in place after the step, because a route can also call flush() between the agent's return and its own.
        _flushes.keep((*(known for known in _flushes.get() if known() is not None), weakref.ref(self._flushes)))
        self._before = [(var, var.set(var.get())) for var in self._variables]
        try:
            self.opened = self._step.__enter__()
        except BaseException:  # a stopped agent refuses to start
            self._drop()
            raise
        return self

    def _drop(self) -> None:
        for var, undo in reversed(self._before):
            var.drop(undo)

    def __exit__(self, *error: Any) -> Optional[bool]:
        if not self.handed_over:
            try:
                return self._step.__exit__(*error)
            finally:
                self._drop()
        for var, token in self._before:
            var.reset(token)
        return None

    def result(self, value: Any) -> Any:
        """Record what the function returned, and return what the caller gets. A generator, or a FastAPI, Starlette, Flask or
        Django response with a streamed body, keeps the step open until it was read. The response stays the same object."""
        returned = self._stream(value)
        # A Flask view may also return its body with a status or headers: `return tokens(), 200, {"Content-Type": "text/plain"}`.
        if returned is None and type(value) is tuple and value and _in_flask_request():
            body = self._stream(value[0])
            if body is not None: returned = (body, *value[1:])
        if returned is None:
            if self._capture_output: self.opened.set_output(value)
            return value
        return returned

    def _stream(self, value: Any) -> Any:
        """What the caller gets instead of a stream, with the step left open, or None when this is no stream."""
        # An old-style coroutine is a generator too, but it is awaited and not read.
        if inspect.isasyncgen(value) or inspect.isgenerator(value) and not inspect.isawaitable(value):
            return self._hand_over(value, _HandedOver(self._step, self._variables, {}, self._max_items, self._capture_output))
        found = _streamed_body(value)
        if found is None: return None
        body, content_type, replace = found
        try:
            replace(body)
        except Exception:  # a response class of the app that does not let its body be replaced is left as it is
            return None
        settings: Any = (self._step, self._variables, {}, self._max_items, self._capture_output)
        if hasattr(body, "__aiter__"):
            stream = _HandedOverBody(*settings)
            traced = self._hand_over(body if inspect.isasyncgen(body) else _as_generator(body), stream)
        else:
            stream = closed = _ClosedBody(*settings)
            traced = _Body(body, self._hand_over(body if inspect.isgenerator(body) else _as_normal_generator(body), stream), closed)
        stream.media_type = content_type or ""
        replace(traced)
        return value

    def _hand_over(self, generator: Any, stream: "_HandedOver") -> Any:
        stream.adopt(self.opened, self._flushes)
        self.handed_over = True
        traced = wrap_generator(lambda: generator, lambda args, kwargs: stream, inspect.isasyncgen(generator))()
        # A generator that is dropped before its first item never runs any code, so its step is ended from here.
        weakref.finalize(traced, stream.dropped)
        return traced


class _HandedOver(StreamStep):
    """The step of a stream whose function has already returned."""
    _started = False
    _flushed = False
    _left = False

    def adopt(self, opened: Any, flushes: _Flushes) -> None:
        self._opened = opened
        self._flushes = flushes
        self._saved = [var.get() for var in self._variables]
        self._last_item_at = Moment.now()
        self._opened_now()

    def __enter__(self) -> "StreamStep":
        self._started = True
        self._flushed = self._opened.sender in self._flushes.clients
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
            self._started = True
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
        self._last_item_at = Moment.now()
        is_text = not self.media_type or re.match(r"text/|.*(json|xml)", self.media_type, re.I)
        self._size += item.nbytes if isinstance(item, memoryview) else len(item)
        # Twice the recorded size, so a secret at the cut is still seen whole and a long answer is not kept in memory.
        if self._keeps_items and is_text and self._length < 2 * self._max_items:
            text = item if isinstance(item, str) else self._decoder.decode(bytes(item))
            self._text.append(text)
            self._length += len(text)

    def _size_note(self) -> str:
        return f"[{self.media_type or 'stream'}, {self._size} bytes]" if self._size else super()._size_note()

    def __exit__(self, *error: Any) -> Optional[bool]:
        if self._keeps_items and not self._items:
            self._opened.set_output("".join(self._text) if self._text or not self._size else self._size_note())
        return super().__exit__(*error)


class _ClosedBody(_HandedOverBody):
    """The same for a body that is closed by the web server, which happens after the reader got the end of the answer. So that
    is where the last spans are waited for."""

    def unsent(self) -> Iterator[float]:
        return iter(())

    def unsent_at_close(self) -> Iterator[float]:
        yield from super().unsent()
        self._flushed = False  # a second close does not wait again


class _Body:
    """The body of a Flask or Django response. The server reads it, and always closes it: after the last item, when the reader
    left, and when it read nothing at all, as for a HEAD request."""

    def __init__(self, source: Any, traced: Any, stream: _ClosedBody):
        self._source = source
        self._traced = traced
        self._stream = stream

    def __iter__(self) -> "_Body":
        return self

    def __next__(self) -> Any:
        return next(self._traced)

    def close(self) -> None:
        stream = self._stream
        try:
            # A generator that was being read is closed through its wrapper, which records what its cleanup raises.
            close = None if stream._started and inspect.isgenerator(self._source) else getattr(self._source, "close", None)
            if close is not None:
                with stream.active():
                    close()
        finally:
            self._traced.close()
            stream.dropped()
        if not _in_event_loop():
            for pause in stream.unsent_at_close(): time.sleep(pause)


def _loaded(module: str, name: str) -> Any:
    """Something from a package the app has already imported, or None. The SDK itself never imports a web framework."""
    return getattr(sys.modules.get(module), name, None)


def _in_flask_request() -> bool:
    has_request_context = _loaded("flask", "has_request_context")
    return has_request_context is not None and has_request_context()


def _streamed_body(value: Any) -> Optional[Tuple[Any, Optional[str], Callable[[Any], None]]]:
    """For a response that is sent in pieces: its body, its content type, and a function that puts another body in place."""
    starlette = _loaded("starlette.responses", "Response")  # also FastAPI
    if starlette is not None and isinstance(value, starlette):
        body = getattr(value, "body_iterator", None)
        if not hasattr(body, "__aiter__"): return None
        return body, value.headers.get("content-type"), functools.partial(setattr, value, "body_iterator")

    werkzeug = _loaded("werkzeug.wrappers", "Response")  # Flask
    if werkzeug is not None and isinstance(value, werkzeug):
        body = value.response
        # A file is handed to the server as it is, which may send it without reading it in Python.
        if not value.is_streamed or value.direct_passthrough and not inspect.isgenerator(body): return None
        return body, value.headers.get("content-type"), functools.partial(setattr, value, "response")

    django = _loaded("django.http.response", "StreamingHttpResponse")
    if django is not None and isinstance(value, django):
        body = getattr(value, "_iterator", None)
        if body is None or getattr(value, "file_to_stream", None) is not None: return None  # a file, as above

        def replace(new: Any) -> None:
            value.streaming_content = new
            # Django keeps a list of what to close. The old body is closed by the new one, while its step is still open.
            closers, close = getattr(value, "_resource_closers", []), getattr(body, "close", None)
            if close in closers: closers.remove(close)
        return body, value.get("Content-Type"), replace
    return None


def _as_normal_generator(source: Any) -> Any:
    for item in source:
        yield item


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
