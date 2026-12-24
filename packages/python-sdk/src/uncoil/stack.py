"""The stack trace of an error, short enough to send with the step it failed."""
import os
from collections import deque
from typing import List, Optional, Set

# Same cap as the TypeScript SDK.
MAX_STACK_TRACE_CHARS = 4_000
_MAX_FRAMES = 30
_MAX_CAUSES = 5
_SDK_DIR = os.path.dirname(os.path.abspath(__file__)) + os.sep


def _frames(error: BaseException) -> list:
    """File, line and function of each frame, the one that raised first. Source lines and variables are never read."""
    frames: deque = deque(maxlen=_MAX_FRAMES)
    entry = error.__traceback__
    while entry is not None:
        code = entry.tb_frame.f_code
        if not code.co_filename.startswith(_SDK_DIR):
            frames.append(f'  File "{code.co_filename}", line {entry.tb_lineno}, in {code.co_name}')
        entry = entry.tb_next
    return list(reversed(frames))


def stack_trace(error: Optional[BaseException]) -> Optional[str]:
    """The frames of an error and of the errors that caused it, or None when it was never raised.

    The frame that raised comes first, because a long trace is cut at the end.
    """
    try:
        parts: List[str] = []
        seen: Set[int] = set()
        intro = ""
        while error is not None and id(error) not in seen and len(seen) < _MAX_CAUSES:
            seen.add(id(error))
            frames = _frames(error)
            if frames:
                parts.append("\n".join([f"{intro}{type(error).__name__}: {str(error)[:500]}", "Most recent call first:", *frames]))
            intro = "Caused by " if error.__cause__ is not None else "Raised while handling "
            error = error.__cause__ or (None if error.__suppress_context__ else error.__context__)
        return "\n\n".join(parts) or None
    except Exception:  # an error class that cannot be read must not replace the error being recorded
        return None
