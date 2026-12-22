"""Step budget for one traced run: stops a runaway loop instead of letting it run up a bill."""
import contextvars
from typing import Optional


class StepLimitError(RuntimeError):
    """Raised when a traced run starts more steps than its `max_steps` allows."""

    code = "step_limit_exceeded"

    def __init__(self, max_steps: int, nested: bool = False):
        super().__init__(f"Step limit reached: the run tried to start step {max_steps + 1} but max_steps is {max_steps}.")
        self.max_steps = max_steps
        # The limit belongs to an agent called inside another one, so reaching it does not end the run.
        self.nested = nested


class StepLimit:
    """Counts the steps started under one agent. `outer` is the limit of the agent that called it, which counts them too until it has `ended`."""

    def __init__(self, max_steps: int, outer: "Optional[StepLimit]" = None, nested: bool = False):
        self.max = max_steps
        self.outer = outer
        self.nested = nested
        self.started = 0
        self.ended = False


_limit: "contextvars.ContextVar[Optional[StepLimit]]" = contextvars.ContextVar("uncoil_step_limit", default=None)


def open_limit(max_steps: Optional[int], nested: bool = False) -> "contextvars.Token":
    """Start the budget of an agent. Anything but a positive whole number leaves it to the agent around a nested one, if any."""
    outer = _limit.get() if nested else None
    valid = isinstance(max_steps, int) and not isinstance(max_steps, bool) and max_steps > 0
    return _limit.set(StepLimit(max_steps, outer, nested) if valid else outer)  # type: ignore[arg-type]


def count_step() -> Optional[StepLimit]:
    """Count one more step. Raises StepLimitError once an agent has started more than its limit."""
    current = limit = _limit.get()
    while limit is not None:
        # A limit that was reached keeps refusing; one of an agent that ended below it lets go of what still runs inside.
        if not limit.ended or limit.started > limit.max:
            limit.started += 1
        if limit.started > limit.max:
            raise StepLimitError(limit.max, limit.nested)
        limit = limit.outer
    return current
