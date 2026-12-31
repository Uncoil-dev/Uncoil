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
# Most text that a rule of the user gets. Such a rule can take time with the square of the length, on the thread of the app.
MAX_RULE_CHARS = 12_000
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


# A note in a text, also as JSON writes it. A rule of the user may have changed its number, its dots or its case.
_NOTE = re.compile(r"(?:(?:…|\\u2026) )?\[truncated (?!after )(.{1,40}?) chars\](?: (?:…|\\u2026))?", re.IGNORECASE)
_LEFT_OUT = re.compile(r'chars\] (?:…|\\u2026) (\d+) (?:messages|items) left out"')


def _number(text: str) -> int:
    return int(text) if text.isdecimal() else 0


def _chars_in(text: str) -> int:
    """Characters a text stands for, with what an earlier cut left out of it."""
    return len(text) + sum(_number(note.group(1)) - len(note.group(0)) for note in _NOTE.finditer(text))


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
    room = max(0, limit - len(_note(_chars_in(text))))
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
    return text[:head] + _note(_chars_in(text[head:tail])) + text[tail:]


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
            return [f"{_note(_chars_in(self.dumps(items)))} {len(items)} items left out"]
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
            text = self.dumps(item)
            earlier = _LEFT_OUT.search(text)
            left += int(earlier.group(1)) if earlier else 1
            chars += _chars_in(text) + 2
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
                chars += _chars_in(self.dumps(value[key])) + name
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


def _drop_edges(text: str) -> str:
    """Drop the text next to each note, where a cut may have left half of something that a rule would have hidden whole."""
    parts = _NOTE.split(text)
    # Nothing was cut next to the note of a left-out message, item or field.
    if len(parts) == 1 or (len(parts) == 3 and not parts[0].strip() and re.fullmatch(".{1,45} left out", parts[2], re.IGNORECASE)):
        return text
    result, chars = "", 0
    for index in range(0, len(parts), 2):
        part, is_last = parts[index], index + 1 == len(parts)
        start = min(_MAX_MOVE_CHARS, len(part)) if index else 0
        end = len(part) if is_last else max(start, len(part) - _MAX_MOVE_CHARS)
        result += (_note(chars + start) if index else "") + part[start:end]
        chars = len(part) - end + (0 if is_last else _number(parts[index + 1]))
    return result


def _in_strings(value: Any) -> Any:
    if isinstance(value, str):
        return _drop_edges(value)
    if isinstance(value, list):
        return [_in_strings(item) for item in value]
    return {key: _in_strings(item) for key, item in value.items()} if isinstance(value, dict) else value


def with_rule(text: str, rule: Callable[[str], str]) -> str:
    """Run a rule of the user on a text of at most ``MAX_RULE_CHARS``. What the rule returns still has to be cut to size."""
    given = cut_text(text, MAX_RULE_CHARS)
    result = rule(given)
    if given == text or not isinstance(result, str):
        return result
    if len(_NOTE.findall(result)) < len(_NOTE.findall(given)):
        # The rule removed a note, so it is unknown where the text was cut. Its start alone has one cut, at the end.
        start = rule(text[:MAX_RULE_CHARS])[:-_MAX_MOVE_CHARS]
        return start and start + _note(len(text) - MAX_RULE_CHARS + _MAX_MOVE_CHARS)
    if result.lstrip()[:1] in ("{", "["):
        try:
            return json.dumps(_in_strings(json.loads(result)), ensure_ascii=result.isascii()).encode("utf-8", "replace").decode("utf-8")
        except (ValueError, RecursionError):  # not JSON
            pass
    return _drop_edges(result)
