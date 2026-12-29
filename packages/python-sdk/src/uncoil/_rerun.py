"""Lets `uncoil rerun` read the steps of the agent it runs, whichever client sends them."""

from contextlib import contextmanager
from typing import Any, Dict, Iterator, List, Optional

_steps: Optional[List[Dict[str, Any]]] = None
_of = ""


def running() -> bool:
    """Whether a rerun is going on. It needs every step, so sampling is off meanwhile."""
    return _steps is not None


def note(span: Dict[str, Any]) -> None:
    """Keeps the step while a rerun is going on, and marks the new run with the run it repeats, if any."""
    if _steps is None:
        return
    if _of and not span.get("parentSpanId"):
        span["metadata"] = {**(span.get("metadata") or {}), "rerunOf": _of}
    _steps.append(span)


@contextmanager
def collecting(run_id: str = "") -> Iterator[List[Dict[str, Any]]]:
    global _steps, _of
    _steps, _of = [], run_id
    try:
        yield _steps
    finally:
        _steps = None
