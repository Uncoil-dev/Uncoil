"""Keeps the SDK safe when Python's garbage collector ends a step.

A generator that nobody can reach any more, but that sits in a reference cycle, is closed by the garbage collector. That
runs the end of its step inside whatever the thread was doing at that moment, which may be the SDK itself:

- Up to Python 3.11 the collector can run in the middle of `ContextVar.set()`. Changing any context variable there crashes
  the whole process. So `Var` leaves the value in place, and the context it was set in lets go of it at the next use.
- The interrupted code can be another run, with another client. So the end of the step runs in a copy of the context the
  step was opened in (see `Place`). Cleanup code in the generator itself still sees the interrupted context.
- The thread may be holding a lock. Waiting for it there would never end, so the client only sets the span aside
  (see `UncoilClient._send_span`).
"""
import atexit
import gc
import threading
from contextvars import ContextVar, Token, copy_context
from functools import partial
from operator import methodcaller
from typing import Any, Callable, Dict, Generic, Optional, Sequence, Tuple, TypeVar

_T = TypeVar("_T")

# Python tells `gc.callbacks` that a collection starts or stops, and drops every error that comes out of them. A signal that arrived
# during the collection is handled at the first Python code after it. If that was a callback here, an error raised by the app's
# handler, such as its time limit, would be lost. So these callbacks are C code only: `getattr(state, "start", info)` runs the
# property below, which calls a method written in C.


class _State(threading.local):
    running = False  # whether this thread is collecting garbage right now
    start = property(methodcaller("__setattr__", "running", True))
    stop = property(methodcaller("__setattr__", "running", False))


class _Changes(dict):
    """What code run by the collector set, instead of changing the interrupted context. It is empty again for the next collection."""
    start = stop = property(methodcaller("clear"))


_state = _State()
_changes = _Changes()
# In `_changes` while the collector's thread is inside `Place.run`, in a context that the interrupted code does not use.
_APART: Any = object()
_MISSING: Any = object()
# Python implementations without this hook do not collect garbage in the middle of an operation.
_hooks = [partial(getattr, _state), partial(getattr, _changes)]
getattr(gc, "callbacks", []).extend(_hooks)


def _unhook() -> None:
    for hook in _hooks:
        if hook in gc.callbacks: gc.callbacks.remove(hook)


# gevent and eventlet put their own class in the place of `threading.local`. It no longer works once Python shuts down, and every
# collection from there on would print an error.
if threading.local.__module__ != "_thread":
    atexit.register(_unhook)


def in_collection() -> bool:
    """Whether this code is run by the garbage collector."""
    return _state.running


_mark: "ContextVar[None]" = ContextVar("uncoil_mark", default=None)


class Place:
    """The context a step was opened in, so that its end uses the step's own client and run wherever that end happens."""

    def __init__(self, is_current: Callable[[], bool], values: "Sequence[Tuple[Var[Any], Any]]"):
        self._is_current = is_current  # whether the step is the current one
        self._values = values  # what the step set
        # The garbage collector may be running this code already. Then no context is changed or copied.
        self._copy = None if in_collection() else copy_context()
        self._token = None if self._copy is None else _mark.set(None)

    def run(self, work: Callable[[], None]) -> None:
        """Run `work` with the values of the step."""
        if self._copy is None:
            work()
        elif not in_collection():
            work() if self._is_current() else self._copy.run(work)
        else:
            before = _changes.get(_APART, False)
            _changes[_APART] = True
            try:
                self._copy.run(work)
            finally:
                _changes[_APART] = before

    def leave(self, end: Callable[[], None]) -> None:
        """Run the end of the step, which takes back what the step set."""
        current = self._copy is None or not in_collection() and self._is_current()
        try:
            self.run(end)
        finally:
            if not current and not in_collection() and self._opened_here():
                # When a step inside this one is still open, it keeps its own values, and this context gets back what it had.
                for var, undo in self._values:
                    var.take_from_below(undo)

    def _opened_here(self) -> bool:
        try:
            _mark.reset(self._token)  # type: ignore[arg-type]
            return True
        except (ValueError, RuntimeError):
            return False


def _untouchable() -> bool:
    return in_collection() and not _changes.get(_APART, False)


class _Entry:
    """One value given to a variable. `before` is what it replaced, until its step ends. `token` is there once its step
    ended in a place that could not take the value back."""
    __slots__ = ("value", "before", "token")

    def __init__(self, value: Any):
        self.value = value
        self.before: Optional[_Entry] = None
        self.token: Any = None


class _Undo:
    """What `Var.set()` returns, for `Var.reset()`."""
    __slots__ = ("entry", "before", "token")

    def __init__(self, entry: _Entry, before: Any, token: Any):
        self.entry = entry
        self.before = before
        self.token = token


class Var(Generic[_T]):
    """A context variable for the SDK's own state, which a step may also change while the garbage collector ends it."""

    def __init__(self, name: str, *, default: _T):
        self._var: "ContextVar[Optional[_Entry]]" = ContextVar(name, default=None)
        self._default = default

    def get(self) -> _T:
        entry = self._during_collection() if _untouchable() else self._settled()
        return self._default if entry is None else entry.value

    def _during_collection(self) -> Optional[_Entry]:
        # Up to Python 3.11 `ContextVar.get()` remembers what it found. When the collector interrupted a `reset()`, that is
        # the value about to be freed, and the next `get()` would return freed memory. A copy is read without remembering.
        return _changes[self] if self in _changes else copy_context().get(self._var)

    def _settled(self) -> Optional[_Entry]:
        """The current entry, after taking back the values of steps that ended elsewhere."""
        entry = self._var.get()
        while entry is not None and entry.token is not None:
            try:
                self._var.reset(entry.token)
            except (ValueError, RuntimeError):
                break  # a copy of the context it was set in, such as a task the step started: the value still counts here
            entry = self._var.get()
        return entry

    def set(self, value: _T) -> Any:
        entry = _Entry(value)
        if _untouchable():
            before = _changes.get(self, _MISSING)
            _changes[self] = entry
            return _Undo(entry, before, None)
        self._settled()  # so that ended steps do not pile up behind the new value
        token = self._var.set(entry)
        entry.before = None if token.old_value is Token.MISSING else token.old_value
        return _Undo(entry, entry.before, token)

    def keep(self, value: _T) -> None:
        """Set a value that is never taken back. The value it replaces is let go of, so doing this for every run uses no memory."""
        self.set(value).entry.before = None

    def reset(self, undo: Any) -> None:
        """Raises ValueError in another context than the one the value was set in. That one lets go of it at its next use."""
        undo.entry.before = None
        if undo.token is None:
            if undo.before is _MISSING:
                _changes.pop(self, None)
            elif _untouchable():
                _changes[self] = undo.before
        elif _untouchable():
            undo.entry.token = undo.token
            _changes[self] = undo.before
        else:
            try:
                self._var.reset(undo.token)
            except ValueError:
                undo.entry.token = undo.token
                raise

    def drop(self, undo: Any) -> None:
        """Take back `set()` unless `keep()` replaced its value since. Never raises."""
        if undo.token is not None and not _untouchable() and self._var.get() is not undo.entry:
            undo.entry.token = undo.token  # goes at the next use, if a step above it is still open
            return
        try:
            self.reset(undo)
        except (ValueError, RuntimeError):
            pass

    def put_back(self, undo: Any) -> None:
        """Bring back what `undo` replaced, without `reset()`."""
        self._var.set(undo.before)

    def take_from_below(self, undo: Any) -> None:
        """Bring back what `undo` replaced if its value, or one set on top of it, is the current one."""
        entry = self._var.get()
        while entry is not None and entry is not undo.entry:
            entry = entry.before
        if entry is not None:
            self._var.set(undo.before)
