"""Step budget for one traced run: stops a runaway loop instead of letting it run up a bill."""
import threading
from typing import Any, Optional

from ._collecting import Var


class StepLimitError(RuntimeError):
    """Raised when a traced run starts more steps than its `max_steps` allows."""

    code = "step_limit_exceeded"

    def __init__(self, max_steps: int, nested: bool = False):
        super().__init__(f"Step limit reached: the run tried to start step {max_steps + 1} but max_steps is {max_steps}.")
        self.max_steps = max_steps
        # The limit belongs to an agent called inside another one, so reaching it does not end the run.
        self.nested = nested


class StepLimit:
    """Counts the steps started under one `agent`. `outer` is the limit of the agent that called it, which counts them too until it has `ended`."""

    def __init__(self, max_steps: int, outer: "Optional[StepLimit]" = None, nested: bool = False, agent: Any = None):
        self.max = max_steps
        self.outer = outer
        self.nested = nested
        self.agent = agent
        self.started = 0
        self.lock = threading.RLock()  # steps of one run can start in several threads at once
        self.ended = False


_limit: "Var[Optional[StepLimit]]" = Var("uncoil_step_limit", default=None)


def open_limit(max_steps: Optional[int], nested: bool = False, agent: Any = None) -> Any:
    """Start the budget of an agent. Anything but a positive whole number leaves it to the agent around a nested one, if any."""
    outer = _limit.get() if nested else None
    valid = isinstance(max_steps, int) and not isinstance(max_steps, bool) and max_steps > 0
    return _limit.set(StepLimit(max_steps, outer, nested, agent) if valid else outer)  # type: ignore[arg-type]


def count_step(agent: Any = None) -> Optional[StepLimit]:
    """Count one more step, taken by `agent`. Raises StepLimitError once an agent has started more than its limit."""
    current = limit = _limit.get()
    while limit is not None:
        with limit.lock:
            # An agent that ended below its limit lets go of the agents still running inside it. Work it left behind itself
            # still counts, and a limit that was reached keeps refusing.
            if not limit.ended or limit.agent is agent or limit.started > limit.max:
                limit.started += 1
            over = limit.started > limit.max
        if over:
            raise StepLimitError(limit.max, limit.nested)
        limit = limit.outer
    return current


def reset_after_fork() -> None:
    """In a forked child: another thread of the parent may have held the lock of a limit at that moment."""
    limit = _limit.get()
    while limit is not None:
        limit.lock = threading.RLock()
        limit = limit.outer
