"""Keeps the SDK safe when Python's garbage collector ends a step.

A generator that nobody can reach any more, but that sits in a reference cycle, is closed by the garbage collector. That
runs the end of its step inside whatever the thread was doing at that moment, which may be the SDK itself:

- Up to Python 3.11 the collector can run in the middle of `ContextVar.set()`. Changing any context variable there crashes
  the whole process. On later versions the change would hit the step that is open now. So `Var` keeps such changes to
  itself, and only remembers that the value set by the ended step no longer counts.
- The thread may be holding a lock. Waiting for it there would never end, so the client only sets the span aside
  (see `UncoilClient._send_span`).
"""
import gc
from _thread import get_ident
from contextvars import ContextVar, Token, copy_context
from typing import Any, Dict, Generic, Optional, TypeVar

_T = TypeVar("_T")

_thread: Optional[int] = None  # the thread that is collecting garbage right now
_changes: Dict[Any, Any] = {}  # the entry each variable has for the steps that this collection ends


def _notice(phase: str, info: Any) -> None:
    global _thread
    _thread = get_ident() if phase == "start" else None
    if _changes:
        _changes.clear()


# Python implementations without this hook do not collect garbage in the middle of an operation.
getattr(gc, "callbacks", []).append(_notice)


def in_collection() -> bool:
    """Whether this code is run by the garbage collector."""
    return _thread is not None and _thread == get_ident()


class _Entry:
    """One value given to a variable. Once the garbage collector has ended the step that set it, `instead` is what counts."""
    __slots__ = ("value", "ended", "instead")

    def __init__(self, value: Any):
        self.value = value
        self.ended = False
        self.instead: Optional[_Entry] = None


class _Undo:
    """What `Var.set()` returns, for `Var.reset()`."""
    __slots__ = ("entry", "before", "token")

    def __init__(self, entry: _Entry, before: Optional[_Entry], token: Any):
        self.entry = entry
        self.before = before
        self.token = token


def _current(entry: Optional[_Entry]) -> Optional[_Entry]:
    found = entry
    while found is not None and found.ended:
        found = found.instead
    if entry is not None and entry.ended:
        entry.instead = found  # keeps a row of ended steps from growing
    return found


class Var(Generic[_T]):
    """A context variable for the SDK's own state, which a step may also change while the garbage collector ends it."""

    def __init__(self, name: str, *, default: _T):
        self._var: "ContextVar[Optional[_Entry]]" = ContextVar(name, default=None)
        self._default = default

    def get(self) -> _T:
        entry = _current(self._during_collection() if in_collection() else self._var.get())
        return self._default if entry is None else entry.value

    def _during_collection(self) -> Optional[_Entry]:
        # Up to Python 3.11 `ContextVar.get()` remembers what it found. When the collector interrupted a `reset()`, that is
        # the value about to be freed, and the next `get()` would return freed memory. A copy is read without remembering.
        return _changes[self] if self in _changes else copy_context().get(self._var)

    def set(self, value: _T) -> Any:
        entry = _Entry(value)
        if in_collection():
            before = self._during_collection()
            _changes[self] = entry
            return _Undo(entry, before, None)
        token = self._var.set(entry)
        return _Undo(entry, None if token.old_value is Token.MISSING else token.old_value, token)

    def reset(self, undo: Any) -> None:
        if in_collection():
            undo.entry.ended = True
            undo.entry.instead = undo.before
            _changes[self] = undo.before
        elif undo.token is not None:
            self._var.reset(undo.token)

    def put_back(self, undo: Any) -> None:
        """Bring back what `undo` replaced in a context where `reset()` is refused, because the value was set in another one."""
        self._var.set(undo.before)
