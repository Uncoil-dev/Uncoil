"""Small helpers for everything the SDK does on the app's own thread, where a problem of ours must never become the app's."""
import signal
import sys
import threading
import time
from typing import Optional


def raised_by_signal(error: BaseException) -> bool:
    """Whether a signal handler of the app raised this, such as a time limit built on SIGALRM. It can land in the middle of our
    own code, and then it has to go on to the app instead of being dropped like a problem of ours."""
    if threading.current_thread() is not threading.main_thread():
        return False  # Python runs signal handlers on the main thread only
    try:
        handlers = {getattr(signal.getsignal(number), "__code__", None) for number in signal.valid_signals()}
    except RecursionError:  # the app is at Python's recursion limit
        return False
    entry = error.__traceback__
    while entry is not None:
        if entry.tb_frame.f_code in handlers:
            return True
        entry = entry.tb_next
    return False


def say(message: str) -> None:
    """Print a message of the SDK. It goes to stderr, because other programs read what the app prints. A stderr that is closed,
    full or replaced must not disturb the app."""
    try:
        if sys.stderr is not None:
            sys.stderr.write(message + "\n")
    except Exception as error:
        if raised_by_signal(error): raise


def text_of(error: BaseException) -> str:
    """The text of an error, or the name of its type when its own text cannot be read."""
    try:
        return str(error)
    except Exception as problem:
        if raised_by_signal(problem): raise
        return type(error).__name__


class Moment(float):
    """A time of day, as ``time.time()`` gives it, that also knows the monotonic clock. The time of day can jump while a step runs,
    when the machine sets its clock."""
    ticks: float

    @classmethod
    def now(cls) -> "Moment":
        moment = cls(time.time())
        moment.ticks = time.monotonic()
        return moment


def passed(started: float, ended: Optional[float] = None) -> float:
    """Seconds between two moments, never below zero."""
    if ended is None: ended = Moment.now()
    if isinstance(started, Moment) and isinstance(ended, Moment):
        return max(0.0, ended.ticks - started.ticks)
    return max(0.0, ended - started)
