"""Bounded diagnostic tokens for numeric masking."""
import re

_TOKEN = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|[0-9]{4}-[0-9]{2}-[0-9]{2}", re.I)
_WORD = re.compile(r"[A-Za-z0-9_-]")
# The search below is slow, so this one first looks at whether the text before a value can end with a secret name at all.
_SECRET_END = re.compile(r"[:=]|bearer|basic", re.I)
_SECRET_CONTEXT = re.compile(r"(?:(?:password|passwd|secret|token|api[_-]?key|authorization|cookie|credential|signature|sig)[\"']?\s*[:=]\s*[\"']?(?:(?:Bearer|Basic)\s+)?|\b(?:Bearer|Basic)\s+|://[^\s/?#@]*:)$", re.I)
_TIME = re.compile(r"^T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](?:\.[0-9]{1,9})?(?:Z|[+-][0-9]{2}:[0-9]{2})?(?![A-Za-z0-9_-])", re.I)


def _valid_date(token):
    year, month, day = map(int, token.split("-"))
    if year < 1 or not 1 <= month <= 12 or day < 1:
        return False
    leap = year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)
    return day <= (31, 29 if leap else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)[month - 1]


def _attached_numbers(value, start, after):
    left = re.search(r"(?:[0-9][ \t-]*)+$", value[max(0, start - 64):start])
    right = re.match(r"^(?:[ \t-]*[0-9])+", value[after:after + 64])
    for match in (left, right):
        if match:
            token = match.group().strip()
            if _TOKEN.fullmatch(token) and (len(token) != 10 or _valid_date(token)):
                continue
            count = sum(ch.isdigit() for ch in match.group())
            if 0 < count < 10:
                return True
    return False


def _after_secret_name(before):
    """Whether a date or id stands after something like "password: "."""
    end = before.rstrip("\"' \t\r\n").rstrip()
    return _SECRET_END.search(end[-6:]) is not None and _SECRET_CONTEXT.search(before) is not None


def redact_numeric_parts(value, redact):
    end = 0
    parts = []
    for match in _TOKEN.finditer(value):
        start, after = match.span()
        token = match.group()
        if (start and _WORD.match(value[start - 1])) or _after_secret_name(value[max(0, start - 128):start]):
            continue
        if _attached_numbers(value, start, after):
            continue
        date = len(token) == 10
        if date and not _valid_date(token):
            continue
        if after < len(value) and _WORD.match(value[after]):
            if not date or not _TIME.match(value[after:after + 40]):
                continue
        parts.extend((redact(value[end:start]), token))
        end = after
    parts.append(redact(value[end:]))
    return "".join(parts)
