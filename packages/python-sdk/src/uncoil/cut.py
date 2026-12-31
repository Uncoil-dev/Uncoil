"""Fits a text that is too long to send within the cap. The start and the end stay, because a prompt starts with its instructions
and ends with its newest message. Mask secrets first: half a secret is not recognised by any rule."""
import json
import re
from typing import Any, Callable, Dict, List

# Text kept while a streamed answer arrives. It is cut to the cap when the step is sent.
_MAX_STREAM_CHARS = 200_000
_STREAM_END = f"… [truncated after {_MAX_STREAM_CHARS} chars]"
# JSON nested deeper than this is cut as plain text. Every level is measured again, so a very deep one would hold up the app.
_MAX_DEPTH = 50
# Share of a text that is kept from its start. The rest is kept from its end.
_START_SHARE = 0.4
# Most of the room that the first message, the newest question and the last message can each count on.
_KEPT_SHARE = 0.3
# Room for a note, with what JSON puts around it.
_NOTE_CHARS = 100
# A shorter piece of a value says too little to be worth its place.
_MIN_PIECE_CHARS = 80
# How far a cut may move to a new line or field.
_MAX_MOVE_CHARS = 500
_BOUNDARY = re.compile(r'\n|\\n|,\s?\\*"|\{')
_SPACE = re.compile(r"\s")
_TOOL_RESULT = re.compile(r'"(?:tool_result|functionResponse|function_response)"')


def _note(chars: int) -> str:
    return f"… [truncated {chars} chars] …"


def add_text(text: str, piece: str) -> str:
    """Add a piece to a streamed text. A text that gets too long ends before the line or word it stopped in, which may be half a secret."""
    joined, start = text + piece, _MAX_STREAM_CHARS - _MAX_MOVE_CHARS
    if len(joined) <= start:
        return joined
    if text.endswith(_STREAM_END):
        return text
    if len(joined) <= _MAX_STREAM_CHARS:
        return joined
    end = joined[start:_MAX_STREAM_CHARS]
    last = [end.rfind("\n")] if "\n" in end else [match.start() for match in _SPACE.finditer(end)]
    return joined[:start + (last[-1] if last else 0)] + _STREAM_END


def _cut_middle(text: str, limit: int) -> str:
    """Leave the middle out of a text. Both cuts move to a new line or field where one is near, so neither part holds half a value,
    or a value without the name that shows it is a secret."""
    if len(text) <= limit:
        return text
    room = max(0, limit - len(_note(len(text))))
    head = int(room * _START_SHARE)
    tail = len(text) - (room - head)
    move = min(_MAX_MOVE_CHARS, head // 2)
    before, after = text[head - move:head], text[tail:tail + move]
    last = [match.start() for match in _BOUNDARY.finditer(before)] or [match.start() for match in _SPACE.finditer(before)]
    first = _BOUNDARY.search(after) or _SPACE.search(after)
    if last:
        head += last[-1] - move
    if first:
        tail += first.start()
    return text[:head] + _note(tail - head) + text[tail:]


class _Shrinker:
    def __init__(self, ascii_only: bool):
        self._ascii = ascii_only

    def dumps(self, value: Any) -> str:
        return json.dumps(value, ensure_ascii=self._ascii)

    def _size(self, value: Any) -> int:
        return len(self.dumps(value))

    def shrink(self, value: Any, limit: int) -> Any:
        if self._size(value) <= limit:
            return value
        if isinstance(value, str):
            return self._text(value, limit)
        if isinstance(value, list):
            return self._list(value, limit)
        return self._fields(value, limit) if isinstance(value, dict) else value

    def _text(self, text: str, limit: int) -> str:
        """Cut a string inside JSON, where quotes and line breaks take more room than in the text itself."""
        room = limit - 2
        while True:
            short = _cut_middle(text, room)
            if self._size(short) <= limit or room < _MIN_PIECE_CHARS:
                return short
            room = int(room * 0.85)

    def _list(self, items: List[Any], limit: int) -> List[Any]:
        """Leave items out of the middle of a list. A chat keeps its first message, the newest question, and as many of the newest
        messages as fit."""
        def role(item: Any) -> Any:
            return item.get("role") if isinstance(item, dict) else None

        costs = [self._size(item) + 2 for item in items]
        if len(items) > 1 and limit < 4 * _NOTE_CHARS:
            return [f"{_note(sum(costs))} {len(items)} items left out"]
        is_chat = any(isinstance(role(item), str) for item in items)
        question = next((index for index in range(len(items) - 1, -1, -1) if role(items[index]) == "user" and not _TOOL_RESULT.search(self.dumps(items[index]))), 0)
        # The most telling one first: it is also the first to get what is left over.
        kept = list(dict.fromkeys([len(items) - 1, question, 0]))
        room = limit - 2 - (2 * _NOTE_CHARS if len(items) > 1 else 0)
        given: Dict[int, int] = {}
        share = int(room * _KEPT_SHARE)
        for index in kept:
            given[index] = min(costs[index], share)
            room -= given[index]
        if not is_chat:
            # The first results of a search matter as much as the last ones.
            end_room = room * (1 - _START_SHARE)
            for index in range(1, len(items)):
                if room - costs[index] < end_room:
                    break
                if index not in given:
                    given[index] = costs[index]
                    room -= costs[index]
        for index in range(len(items) - 1, -1, -1):
            if index in given:
                continue
            if costs[index] > room:
                if room > 2 * _MIN_PIECE_CHARS:
                    given[index] = room
                    room = 0
                break
            given[index] = costs[index]
            room -= costs[index]
        for index in kept:
            more = min(costs[index] - given[index], max(0, room))
            given[index] += more
            room -= more

        result: List[Any] = []
        left = chars = 0
        for index, item in enumerate(items):
            if index in given:
                result.append(self.shrink(item, given[index] - 2))
                continue
            left += 1
            chars += costs[index]
            if index + 1 in given or index + 1 == len(items):
                note = f"{_note(chars)} {left} {'messages' if is_chat else 'items'} left out"
                # Shaped like a message, so the list can still be read as a chat.
                result.append({"role": "truncated", "content": note} if is_chat else note)
                left = chars = 0
        return result

    def _fields(self, value: Dict[str, Any], limit: int) -> Dict[str, Any]:
        """Keep the short fields of an object whole, such as a role or a name, and share the rest of the room among the long ones."""
        sizes = {key: self._size(item) for key, item in value.items()}
        kept: Dict[str, Any] = {}
        room = limit - 2 - _NOTE_CHARS
        left = chars = 0
        for index, key in enumerate(sorted(value, key=lambda key: sizes[key])):
            name = self._size(key) + 4
            share = room // (len(value) - index) - name
            # Of very many fields the shortest are kept, until half of the room that is left is not enough.
            if sizes[key] <= share or (share < _MIN_PIECE_CHARS and sizes[key] + name <= room / 2):
                kept[key] = value[key]
            elif share >= _MIN_PIECE_CHARS:
                kept[key] = self.shrink(value[key], share)
            else:
                left += 1
                chars += sizes[key] + name
                continue
            room -= name + self._size(kept[key])
        result = {key: kept[key] for key in value if key in kept}
        if left:
            result["…"] = f"{_note(chars)} {left} fields left out"
        return result


def _is_deep(value: Any, left: int = _MAX_DEPTH) -> bool:
    if not isinstance(value, (dict, list)):
        return False
    return left == 0 or any(_is_deep(item, left - 1) for item in (value.values() if isinstance(value, dict) else value))


def cut_text(text: str, limit: int) -> str:
    """The text within ``limit`` characters. A JSON object or list stays valid JSON, so a long prompt can still be read as messages."""
    if len(text) <= limit:
        return text
    if text.lstrip()[:1] in ("{", "["):
        try:
            shrinker, value, room = _Shrinker(text.isascii()), json.loads(text), limit
            deep = _is_deep(value)
            # Many small pieces with a note each can come out a little too long, so it tries again with less room.
            while room > limit / 2 and not deep:
                short = shrinker.dumps(shrinker.shrink(value, room))
                if len(short) <= limit:
                    # Reading JSON can turn an escape into half of a character pair, which cannot be sent.
                    return short.encode("utf-8", "replace").decode("utf-8")
                room = int(room * 0.9)
        except (ValueError, RecursionError):  # not JSON, or nested too deep to walk
            pass
    return _cut_middle(text, limit)


def with_rule(text: str, limit: int, rule: Callable[[str], str]) -> str:
    """Run a rule of the user. On a text longer than ``limit`` it gets the start alone, and only that start is sent. On the whole text a
    rule can take time with the square of the length, and on several parts it can miss a value that lies across a cut."""
    if len(text) <= limit:
        return rule(text)
    start = rule(text[:limit])
    # The last characters may be half of a value that the rule would have hidden.
    return f"{start[:-_MAX_MOVE_CHARS]}… [truncated {len(text) - limit + _MAX_MOVE_CHARS} chars]" if start and isinstance(start, str) else start
