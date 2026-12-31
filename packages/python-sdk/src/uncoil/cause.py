"""Which step an error came from, when an agent raises its own error over a step's."""
from typing import Optional

_STEP_ID = "_uncoil_failed_step_id"
# Code raises these by accident. One raised while another error was handled is a bug in the handler, not a new name for that error.
_ACCIDENTS = (ArithmeticError, AssertionError, AttributeError, LookupError, NameError, TypeError, ValueError)
_MAX_ERRORS = 10


def cause_step_id(error: BaseException, step_id: str) -> Optional[str]:
    """The step that raised the error this one was made from, or None. Ties `error` to `step_id`, the step it leaves now.

    An error that a step inside already raised only passes through, so it stays tied to that step.
    """
    try:
        if hasattr(error, _STEP_ID): return None
        found, at = None, error
        for _ in range(_MAX_ERRORS):
            before = at.__cause__ or (None if at.__suppress_context__ or isinstance(at, _ACCIDENTS) else at.__context__)
            if before is None: break
            found, at = getattr(before, _STEP_ID, None), before
            if found: break
        setattr(error, _STEP_ID, step_id)
        return found
    except Exception:  # an error class that cannot be read or written must not replace the error being recorded
        return None
