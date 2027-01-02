"""Which step an error came from, when an agent raises its own error over a step's."""
from itertools import count
from typing import Optional

from ._safe import raised_by_signal

# On the error: the id of the step it left first, and when that step ended.
_TIED_TO = "_uncoil_tied_to"
# Code raises these by accident. One raised while another error was handled is a bug in the handler, not a new name for that error.
_ACCIDENTS = (ArithmeticError, AssertionError, AttributeError, LookupError, NameError, TypeError, ValueError)
_MAX_ERRORS = 10
_moments = count(1)


def next_moment() -> int:
    """A point in the order of step starts and ends. A clock would put steps of the same moment together."""
    return next(_moments)


def cause_step_id(error: BaseException, step_id: str, started_at: int) -> Optional[str]:
    """The step that raised the error this one was made from, or None. Ties `error` to `step_id`, the step it leaves now.

    An error that a step inside already raised only passes through, so it stays tied to that step. One tied to
    a step that ended before this one began (`started_at`) is raised again, as a shared error object is.
    """
    try:
        tied = getattr(error, _TIED_TO, None)
        if tied and tied[1] > started_at: return None
        found, at = None, error
        for _ in range(_MAX_ERRORS):
            before = at.__cause__ or (None if at.__suppress_context__ or isinstance(at, _ACCIDENTS) else at.__context__)
            if before is None: break
            found, at = getattr(before, _TIED_TO, None), before
            if found: break
        setattr(error, _TIED_TO, (step_id, next_moment()))
        return found[0] if found else None
    except Exception as problem:  # an error class that cannot be read or written must not replace the error being recorded
        if raised_by_signal(problem): raise
        return None
