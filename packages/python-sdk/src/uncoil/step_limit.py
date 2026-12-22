"""Step budget for one traced run: stops a runaway loop instead of letting it run up a bill."""
import contextvars
import threading
from typing import Optional


class StepLimitError(RuntimeError):
    """Raised when a traced run starts more steps than its `max_steps` allows."""

    code = "step_limit_exceeded"

    def __init__(self, max_steps: int):
        super().__init__(f"Step limit reached: the run tried to start step {max_steps + 1} but max_steps is {max_steps}.")
        self.max_steps = max_steps


class StepLimit:
    """Counts the steps started under one run's root step."""

    def __init__(self, max_steps: int):
        self.max = max_steps
        self.started = 0
        self.lock = threading.Lock()  # steps of one run can start in several threads at once


_limit: "contextvars.ContextVar[Optional[StepLimit]]" = contextvars.ContextVar("uncoil_step_limit", default=None)


def open_limit(max_steps: Optional[int]) -> "contextvars.Token":
    """Start the budget for a run's root step. Anything but a positive whole number leaves the guard off."""
    valid = isinstance(max_steps, int) and not isinstance(max_steps, bool) and max_steps > 0
    return _limit.set(StepLimit(max_steps) if valid else None)  # type: ignore[arg-type]


def count_step() -> Optional[StepLimit]:
    """Count one more step. Raises StepLimitError once the run has started more than its limit."""
    limit = _limit.get()
    if limit is None:
        return None
    with limit.lock:
        limit.started += 1
        over = limit.started > limit.max
    if over:
        raise StepLimitError(limit.max)
    return limit
