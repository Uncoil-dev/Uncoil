"""Fits a text that is too long to send within the cap. The start and the end stay, because a prompt starts with its instructions
and ends with its newest message. Mask secrets first: half a secret is not recognised by any rule."""
import json
import re
from typing import Any, Callable, Dict, List, Optional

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

# A longer text is cut once before it is cleaned, to about this length.
FIRST_CUT_CHARS = 40_000
# What that first cut keeps of a text, of a list and of each long text in it. Far more than is sent, so the places it cuts are left
# out later.
_FIRST_HEAD = 16_000
_FIRST_TAIL = 24_000
# A value with more pieces than fit in this is cut as plain text.
_MAX_FIRST_CUT_CHARS = 200_000
# How much of what the first cut keeps may go to leave no half of a secret at the cut.
_SECRET_REACH = 8_000
# Around the numbers that the first cut leaves in its place: how many characters, and for a list how many items.
_MARK = "\ue000"
# JSON can write it as an escape.
_ANY_MARK = r"(?:\ue000|\\ue000)"
_MARKS = re.compile(_ANY_MARK + r"(\d+)(?:,(\d+))?" + _ANY_MARK)


def _note(chars: int) -> str:
    return f"… [truncated {chars} chars] …"


def _is_marked(text: str) -> bool:
    """Whether the text holds a place where the first cut left something out."""
    return _MARK in text or "\\ue000" in text


def _full_length(text: str) -> int:
    """The length of a text before the first cut."""
    return len(text) + sum(int(mark.group(1)) - len(mark.group()) for mark in _MARKS.finditer(text)) if _is_marked(text) else len(text)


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


def _newest_question(items: List[Any]) -> int:
    """Where the newest message of the user stands in a chat, or -1."""
    for index in range(len(items) - 1, -1, -1):
        if isinstance(items[index], dict) and items[index].get("role") == "user" and not _TOOL_RESULT.search(json.dumps(items[index])):
            return index
    return -1


def _cut_middle(text: str, limit: int) -> str:
    """Leave the middle out of a text. Both cuts move to a new line or field where one is near, so neither part holds half a value,
    or a value without the name that shows it is a secret."""
    if len(text) <= limit:
        return text
    room = max(0, limit - len(_note(_full_length(text))))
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
    return text[:head] + _note(_full_length(text[head:tail])) + text[tail:]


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

        # What the first cut left out of this list counts for its full length, so the same items are kept as without that cut.
        gaps = [_MARKS.fullmatch(item) if isinstance(item, str) and item.startswith(_MARK) else None for item in items]
        costs = [int(gap.group(1)) if gap else self._size(item) + 2 for gap, item in zip(gaps, items)]
        if len(items) > 1 and limit < 4 * _NOTE_CHARS:
            return [f"{_note(sum(costs))} {len(items)} items left out"]
        is_chat = any(isinstance(role(item), str) for item in items)
        question = max(0, _newest_question(items))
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
            gap = gaps[index]
            left += int(gap.group(2) or 1) if gap else 1
            chars += costs[index] if gap else _full_length(self.dumps(item)) + 2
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
                chars += _full_length(self.dumps(value[key])) + name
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


# A word ends here, as the values in the secret rules do.
_WORD_END = re.compile("[\\x00- \"',}\\xa0]")
_KEY_START, _KEY_END = "-----BEGIN ", "-----END "
# The name that shows the word after it to be a secret.
_SECRET_NAME = r"""(?:bearer|basic|api[_-]?key|password|secret|token)\\*["']?\s*[:=]?\s*(?:\\*["'])?"""
_NAME_BEFORE = re.compile(_SECRET_NAME + r"\Z", re.IGNORECASE)
# The start of a token inside a word. No rule recognises a token by its end alone.
_IN_SECRET = re.compile(r"""(?:sk|pk|rk)[-_]|gh[pousr]_|github_pat_|xox[abposr]-|(?:api[_-]?key|password|secret|token)\\*["']?[:=]""", re.IGNORECASE)
# What one of those holds in any case. Plain searches take a tenth of the time.
_IN_ANY_SECRET = ("sk-", "sk_", "pk-", "pk_", "rk-", "rk_", "ghp_", "gho_", "ghu_", "ghs_", "ghr_", "github_pat_", "xox", "key", "password", "secret", "token")
# The start or the end of a number in groups, such as a phone or a card number.
_NUMBER_AFTER = re.compile(r"[\d+(]")
_NUMBER_BEFORE = re.compile(r"[\d+(][\d\s().+-]{0,40}\Z")
_MAX_WORDS_SKIPPED = 20


class _Uncuttable(Exception):
    pass


def _check_long_word(text: str, start: int, end: int) -> None:
    """A cut inside this very long word. That is fine for encoded data, and not for a token: its second half would look like any text."""
    token, word = text.find("eyJ", start, end), text[start:end]
    lower = word.lower()
    if (token >= 0 and text.count(".", token, end) >= 2) or _NAME_BEFORE.search(text[max(0, start - 60):start]) or (
            any(part in lower for part in _IN_ANY_SECRET) and _IN_SECRET.search(word)):
        raise _Uncuttable


def _word_start(text: str, at: int) -> int:
    before = _WORD_END.search(text[:at][::-1])
    return at - before.start() if before else 0


def _word_end(text: str, at: int) -> int:
    after = _WORD_END.search(text, at)
    return after.start() if after else len(text)


def _safe_end(text: str, at: int) -> int:
    """The last place up to ``at`` where the text before it holds no half of a secret. Raises when that is far away."""
    key = text.rfind(_KEY_START, 0, at)
    end = key if key > text.rfind(_KEY_END, 0, at) else at
    start = _word_start(text, end)
    if end - start >= _SECRET_REACH:
        _check_long_word(text, start, _word_end(text, at))
    else:
        end = start
    if at - end >= _SECRET_REACH:
        raise _Uncuttable
    number = _NUMBER_BEFORE.search(text[max(0, end - 50):end])
    return end - len(number.group()) if number else end


def _safe_start(text: str, at: int) -> int:
    """The first place from ``at`` on where the text after it holds no half of a secret."""
    key_start, key_end = text.find(_KEY_START, at), text.find(_KEY_END, at)
    start = key_end + len(_KEY_END) if key_end >= 0 and (key_start < 0 or key_end < key_start) else at
    if start - at >= _SECRET_REACH:
        raise _Uncuttable
    for _ in range(_MAX_WORDS_SKIPPED):
        end = _word_end(text, start)
        if end - start >= _SECRET_REACH:
            _check_long_word(text, _word_start(text, start), end)
            return start
        start = end
        while start < len(text) and _WORD_END.match(text, start):
            start += 1
        if not _NUMBER_AFTER.match(text, start) and not _NAME_BEFORE.search(text[max(0, start - 60):start]):
            break
    return start


def _cut_long_text(text: str, parts: int = 1) -> str:
    if len(text) <= FIRST_CUT_CHARS // parts:
        return text
    head, tail = _safe_end(text, _FIRST_HEAD // parts), _safe_start(text, len(text) - _FIRST_TAIL // parts)
    return f"{text[:head]}{_MARK}{tail - head}{_MARK}{text[tail:]}"


def _first_cut(value: Any, size: Callable[[Any], int], parts: int = 1) -> Any:
    if isinstance(value, str):
        return _cut_long_text(value, parts)
    if isinstance(value, dict):
        return {key: _first_cut(item, size, parts) for key, item in value.items()}
    return _cut_long_list(value, size) if isinstance(value, list) else value


def _cut_long_list(items: List[Any], size: Callable[[Any], int]) -> List[Any]:
    """Keep the items at both ends of a list, and the newest question of a chat. A long text in it is cut to half, so that two of them
    fit at each end: the message before the last one is often sent in part."""
    kept: Dict[int, Any] = {}
    for order, room in ((range(len(items)), _FIRST_HEAD), (range(len(items) - 1, -1, -1), _FIRST_TAIL)):
        for index in order:
            if room <= 0 or index in kept:
                break
            kept[index] = _first_cut(items[index], size, 2)
            # A long one fills no more than half of the start, so the short ones after it are there too.
            room -= min(size(kept[index]) + 2, _FIRST_HEAD // 2)
    if len(kept) < len(items):
        question = _newest_question(items)
        if question >= 0 and question not in kept:
            kept[question] = _first_cut(items[question], size, 2)
    result: List[Any] = []
    left = chars = 0
    for index in range(len(items) + 1):
        if index < len(items) and index not in kept:
            left += 1
            chars += size(items[index]) + 2
            continue
        if left:
            result.append(f"{_MARK}{chars},{left}{_MARK}")
        left = chars = 0
        if index < len(items):
            result.append(kept[index])
    return result


def _cut_first(text: str) -> Optional[str]:
    """A first, rough cut of a long text that still has its secrets. JSON stays JSON, and ``cut_text`` makes the same of it as of the
    whole text. None when the text has to be cleaned whole, because the cut goes through a secret."""
    if _is_marked(text):
        return None
    try:
        if text.lstrip()[:1] in ("{", "["):
            try:
                value = json.loads(text)
                if not _is_deep(value):
                    shrinker = _Shrinker(text.isascii())
                    short = shrinker.dumps(_first_cut(value, shrinker._size))
                    if len(short) <= _MAX_FIRST_CUT_CHARS:
                        return short.encode("utf-8", "replace").decode("utf-8")
            except (ValueError, RecursionError):  # not JSON, or nested too deep to walk
                pass
        return _cut_long_text(text)
    except _Uncuttable:
        return None


def clean_long(text: str, limit: int, clean: Callable[[str], str]) -> str:
    """The cleaned text, for ``cut_text`` to cut to ``limit``. The rules take seconds on many megabytes, so a long text is cut roughly
    first, unless so much of that is masked that too little is left."""
    first = _cut_first(text) if len(text) > FIRST_CUT_CHARS else None
    if first is not None:
        cleaned = clean(first)
        if len(cleaned) >= 2 * limit:
            return cleaned
    return clean(text)


def clean_and_cut(text: str, limit: int, clean: Callable[[str], str]) -> str:
    short = cut_text(clean_long(text, limit, clean), limit)
    if not _is_marked(short):
        return short
    if not _is_marked(text):
        # A place the first cut left is never sent: what stands next to it could be half of a value.
        return cut_text(clean(text), limit)
    # The text went through ``clean_long`` before, such as an error message, and more of it was masked since.
    return cut_text(_MARKS.sub(lambda mark: _note(int(mark.group(1))), short), limit)


def with_rule(text: str, limit: int, rule: Callable[[str], str]) -> str:
    """Run a rule of the user. On a text longer than ``limit`` it gets the start alone, and only that start is sent. On the whole text a
    rule can take time with the square of the length, and on several parts it can miss a value that lies across a cut."""
    if len(text) <= limit:
        return rule(text)
    start = rule(text[:limit])
    # The last characters may be half of a value that the rule would have hidden.
    return f"{start[:-_MAX_MOVE_CHARS]}… [truncated {len(text) - limit + _MAX_MOVE_CHARS} chars]" if start and isinstance(start, str) else start
