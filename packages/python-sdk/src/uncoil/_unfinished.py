"""Names the step an agent is stuck in.

A step is sent when it ends, so an agent that hangs and is then killed would leave no sign of the step it hung in. When
the innermost open step has been quiet for `NOTE_AFTER_SECONDS`, a small note about it is sent: its name, its kind and when
it started, never its input. The note's id is the step's id plus `NOTE_SUFFIX`, so Uncoil drops it once the step itself arrives.

Nothing here takes a lock, because the garbage collector can end a step in the middle of any of it.
"""
import contextvars
import threading
import time
from datetime import datetime, timezone
from typing import Any, Callable, Dict, Optional

from ._collecting import in_collection
from ._safe import Moment, passed, raised_by_signal

NOTE_AFTER_SECONDS = 30.0
CHECK_EVERY_SECONDS = 5.0
NOTE_TYPE = "unfinished"
NOTE_SUFFIX = ":unfinished"
# What a note takes over from its step. The rest is content, or only known at the end.
_FIELDS = ("runId", "parentSpanId", "traceName", "sessionId", "endUserId", "environment", "release", "tags")


class _Open:
    def __init__(self, client: Any, parent: Optional[str], read: Callable[[], Optional[Dict[str, Any]]]):
        self.client, self.parent, self.read = client, parent, read
        self.context = contextvars.copy_context()
        self.started = Moment.now()
        self.quiet_since = time.monotonic()
        self.noted = False


_open: Dict[str, _Open] = {}
_watcher: Optional[threading.Thread] = None


def step_opened(span_id: str, client: Any, parent: Optional[str], read: Callable[[], Optional[Dict[str, Any]]]) -> None:
    """Watch a step until `step_closed`. `read` gives its data when a note is due, or None when nobody holds the step any more."""
    global _watcher
    if in_collection() or not getattr(client, "api_key", None):
        return
    _open[span_id] = _Open(client, parent, read)
    if _watcher is None:
        try:
            _watcher = threading.Thread(target=_watch, name="uncoil-unfinished", daemon=True)
            _watcher.start()
        except Exception as error:
            _watcher = None  # no more threads, or a sub-interpreter without them; the next step tries again
            if raised_by_signal(error): raise


def step_closed(span_id: str) -> None:
    step = _open.pop(span_id, None)
    around = _open.get(step.parent) if step and step.parent else None
    if around:
        around.quiet_since = time.monotonic()


def reset_after_fork() -> None:
    """The open steps belong to the parent process, and its watcher does not run in the child."""
    global _watcher
    _open.clear()
    _watcher = None


def _watch() -> None:
    global _watcher
    while True:
        time.sleep(CHECK_EVERY_SECONDS)
        try:
            _note_quiet_steps()
        except Exception:
            pass  # tracing never breaks the app, and the next round tries again
        if not _open:
            _watcher = None
            if not _open:
                return
            _watcher = threading.current_thread()  # a step opened just now and saw this watcher still there


def _note_quiet_steps() -> None:
    steps = _open.copy()
    around = {step.parent for step in steps.values()}
    for span_id, step in steps.items():
        data = step.read()
        if data is None:
            _open.pop(span_id, None)
        elif not step.noted and span_id not in around and time.monotonic() - step.quiet_since >= NOTE_AFTER_SECONDS:
            step.noted = True
            step.context.run(_send_note, span_id, step, data)


def _send_note(span_id: str, step: _Open, data: Dict[str, Any]) -> None:
    open_for = passed(step.started)
    note = {key: data[key] for key in _FIELDS if data.get(key) is not None}
    # A step without a parent would read as the end of the run, so the note of an outermost step hangs from that step.
    note.setdefault("parentSpanId", span_id)
    step.client.ingest(
        **note, spanId=span_id + NOTE_SUFFIX, spanType=NOTE_TYPE, toolName=f"{data['toolName']} (not finished)",
        output=f"This step started and had not finished after {int(open_for)} seconds. Uncoil has not received its end.",
        latencyMs=int(open_for * 1000), costUsd=0, metadata={"stepType": data["spanType"]},
        createdAt=datetime.fromtimestamp(step.started, timezone.utc).isoformat().replace("+00:00", "Z"),
    )
