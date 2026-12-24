"""The stack trace of an error, short enough to send with the step it failed."""
import os
from collections import deque
from typing import List, Optional, Set

# Same cap as the TypeScript SDK.
MAX_STACK_TRACE_CHARS = 4_000
_MAX_FRAMES = 30
_MAX_ERRORS = 5
_INSTALLED = (f"{os.sep}site-packages{os.sep}", f"{os.sep}dist-packages{os.sep}")
_SDK_DIR = os.path.dirname(os.path.abspath(__file__)) + os.sep


def _frames(error: BaseException) -> list:
    """File, line and function of each frame, the one that raised first. Source lines and variables are never read.

    Of the frames inside installed packages only the one that raised is kept, so the caller's own code is near the top.
    """
    frames: deque = deque(maxlen=_MAX_FRAMES)
    entry = error.__traceback__
    while entry is not None:
        code = entry.tb_frame.f_code
        if not code.co_filename.startswith(_SDK_DIR):
            frames.append((code.co_filename, f'  File "{code.co_filename}", line {entry.tb_lineno}, in {code.co_name}'))
        entry = entry.tb_next
    return [text for index, (path, text) in enumerate(reversed(frames)) if index == 0 or not any(part in path for part in _INSTALLED)]


def stack_trace(error: Optional[BaseException]) -> Optional[str]:
    """The frames of an error and of up to four errors that led to it, or None when it was never raised. Each error is
    named by its type only: the text of a cause is not recorded anywhere else, and it can hold customer data.

    The frame that raised comes first, because a long trace is cut at the end.
    """
    try:
        parts: List[str] = []
        seen: Set[int] = set()
        intro = ""
        while error is not None and id(error) not in seen and len(seen) < _MAX_ERRORS:
            seen.add(id(error))
            frames = _frames(error)
            if frames:
                parts.append("\n".join([f"{intro}{type(error).__name__}", "Most recent call first:", *frames]))
            intro = "Caused by " if error.__cause__ is not None else "Raised while handling "
            error = error.__cause__ or (None if error.__suppress_context__ else error.__context__)
        return "\n\n".join(parts) or None
    except Exception:  # an error class that cannot be read must not replace the error being recorded
        return None
