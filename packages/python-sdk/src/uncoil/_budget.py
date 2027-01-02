"""Keeps the work on one recorded value small. Objects that point at each other have no end of paths through them, and a list can hold
millions of items, while only the start and the end of the text are sent."""
from collections import deque
from typing import Any, Callable, Dict, List, Optional

from ._safe import raised_by_signal
from .images import IMAGE_NOTE, is_image_list

# Most values and characters that are written in full. Past this, or nested deeper than this, the value is shortened first.
_MAX_VALUES = 100_000
_MAX_CHARS = 10_000_000
_MAX_DEPTH = 400
# What a shortened value may hold, in values. A text counts as one for each 50 characters.
_SHORT_VALUES = 20_000
_CHARS_PER_VALUE = 50
# Most that one item may take of the room its list has.
_ITEM_SHARE = 0.25
_START_SHARE = 0.4
_SHORT_DEPTH = 50
_PLAIN = (str, bytes, bytearray, int, float, type(None))
_LISTS = (list, tuple, set, frozenset, deque)


def _writes_its_fields(kind: type) -> bool:
    """Whether the text of such an object is made by a dataclass, an attrs class or pydantic. An own ``__repr__`` can leave things out
    on purpose."""
    written = kind.__repr__
    code = getattr(written, "__code__", None)
    place = code.co_filename if code else ""
    generated = place.endswith(("reprlib.py", "dataclasses.py")) or "<attrs generated" in place or str(getattr(written, "__module__", "")).startswith("pydantic")
    return generated and (kind.__str__ is object.__str__ or str(getattr(kind.__str__, "__module__", "")).startswith("pydantic"))


def _fields(value: Any) -> Optional[Dict[str, Any]]:
    """The fields of an object whose text holds the text of all its fields, without those marked ``repr=False``."""
    kind = type(value)
    for marker in ("__dataclass_fields__", "__attrs_attrs__", "model_fields", "__fields__"):
        fields = getattr(kind, marker, None)
        if fields and _writes_its_fields(kind):
            named = {field.name: field for field in fields} if isinstance(fields, tuple) else dict(fields)
            return {name: getattr(value, name, None) for name, field in named.items() if getattr(getattr(field, "field_info", field), "repr", True)}
    return None


def _children(value: Any) -> Optional[List[Any]]:
    if isinstance(value, dict):
        return list(value.values())
    if isinstance(value, _LISTS):
        return list(value)
    fields = _fields(value)
    return None if fields is None else list(fields.values())


def _is_too_large(root: Any) -> bool:
    values = chars = 0
    path: List[int] = []  # where the walk is, so an object that holds itself is not walked again
    waiting = [iter((root,))]
    while waiting:
        value = next(waiting[-1], waiting)
        if value is waiting:
            waiting.pop()
            if path:
                path.pop()
            continue
        values += 1
        if isinstance(value, (str, bytes, bytearray)):
            chars += len(value)
        if values > _MAX_VALUES or chars > _MAX_CHARS or len(path) > _MAX_DEPTH:
            return True
        if isinstance(value, _PLAIN) or id(value) in path:
            continue
        if isinstance(value, (list, tuple)) and len(value) > _MAX_VALUES:
            return True
        children = _children(value)
        if children:
            path.append(id(value))
            waiting.append(iter(children))
    return False


def within_budget(value: Any) -> Any:
    """The value itself, or a copy with the first and the last items of its long lists and "[truncated]" where something is left out."""
    if isinstance(value, _PLAIN):
        return value
    try:
        return _shorten(value) if _is_too_large(value) else value
    except Exception as error:
        if raised_by_signal(error): raise
        return f"[{type(value).__name__} could not be read]"


def _shorten(root: Any) -> Any:
    path: List[int] = []
    used = 0.0

    def copy(value: Any, room: float) -> Any:
        nonlocal used
        used += 1
        if isinstance(value, _PLAIN):
            if isinstance(value, (str, bytes, bytearray)):
                used += len(value) / _CHARS_PER_VALUE
            return value
        if id(value) in path:
            return "[Circular]"
        fields = value if isinstance(value, dict) else None if isinstance(value, _LISTS) else _fields(value)
        if fields is None and not isinstance(value, _LISTS):
            return value
        if is_image_list(value):
            return IMAGE_NOTE
        if room < 2 or len(path) >= _SHORT_DEPTH:
            return "[truncated]"
        path.append(id(value))
        short: Any = copy_list(list(value), room) if fields is None else copy_fields(fields, room)
        path.pop()
        return short

    def copy_list(items: List[Any], room: float) -> List[Any]:
        start = used
        left: Callable[[], float] = lambda: room - (used - start)
        head: List[Any] = []
        while len(head) < len(items) and used - start < room * _START_SHARE:
            head.append(copy(items[len(head)], min(room * _ITEM_SHARE, left())))
        tail: List[Any] = []
        end = len(items)
        # The newest message is the last item, so that one is always there.
        while end > len(head) and (end == len(items) or left() > 0):
            end -= 1
            tail.append(copy(items[end], min(room * _ITEM_SHARE, left())))
        skipped = end - len(head)
        return head + ([f"[truncated] {skipped} items left out"] if skipped else []) + tail[::-1]

    def copy_fields(fields: Dict[Any, Any], room: float) -> Dict[Any, Any]:
        start = used
        kept = list(fields.items())[:int(room)]
        short = {key: copy(item, (room - (used - start)) / (len(kept) - index)) for index, (key, item) in enumerate(kept)}
        if len(fields) > len(kept):
            short["…"] = f"[truncated] {len(fields) - len(kept)} fields left out"
        return short

    return copy(root, _SHORT_VALUES)
