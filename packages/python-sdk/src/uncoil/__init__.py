import os
import math
import sys
import time
import atexit
import collections
import collections.abc
import queue
import weakref
import json
import math
import uuid
import functools
import inspect
import asyncio
import random
import threading
import re
import contextlib
import contextvars
import dataclasses
import inspect
from urllib.parse import quote, urlsplit
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from ._tls import trusted
from ._env_file import MASKED_KEY_FIX as _MASKED_KEY_FIX, ODD_KEY_FIX as _ODD_KEY_FIX, is_masked_key as _is_masked_key, key_under_another_name as _key_under_another_name, read_env_text as _read_env_text, where_env_was_looked_for as _where_env_was_looked_for
from .region import region_of_host
from .release import resolve_release
from .step_limit import StepLimitError as StepLimitError, reset_after_fork as _reset_limits, open_limit, count_step, _limit as _current_limit
from .guard import describe_stop, resolve_guard, safe_policy as safe_policy, GuardPolicy as GuardPolicy, GuardStep as GuardStep, GuardStopError as GuardStopError, RemoteKillSwitch as RemoteKillSwitch, SpendGuard as SpendGuard, current_guard as current_guard, fingerprint as fingerprint, reset_guard_spend as reset_guard_spend, kill_agent as kill_agent, kill_all as kill_all, kill_run as kill_run, resume_agent as resume_agent, resume_all as resume_all, reset_after_fork as _reset_guards, _current as _current_guard, _current_agent
from .version import __version__ as __version__
from .recent_runs import note_start, notes_are_off, remember_run
from .spool import Spool
from . import _signals
from ._collecting import Place, Var, in_collection
import _thread
from _thread import get_ident, start_new_thread
from ._unfinished import reset_after_fork as _forget_open_steps, step_closed, step_opened
from ._streams import OpenStep, StreamStep, elapsed_ms, end_open_streams, is_stream_function, note_flush, restore, wrap_generator
from ._diagnostic_tokens import _after_secret_name, redact_numeric_parts
from concurrent.futures import Future, TimeoutError as FuturesTimeout
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, Iterator, List, Optional, Tuple, Union, TypeVar, cast

try:
    import httpx
    _HAS_HTTPX = True
except ImportError:
    _HAS_HTTPX = False

import requests as _requests_fallback

from .images import extract_images, hide_image_data, without_images, without_image_data
from ._rerun import note as note_for_rerun, running as rerun_running
from ._budget import within_budget
from .cut import clean_and_cut, clean_long, cut_text, with_rule
from ._safe import Moment, passed, raised_by_signal, say, text_of
from .privacy import content_off_for_app, resolve_capture_all_text, resolve_capture_content, resolve_capture_images, resolve_enabled, mask_feedback_content, strip_feedback_content, strip_span_content, turns_content_off, with_error_code
from .cause import cause_step_id, next_moment
from .stack import MAX_STACK_TRACE_CHARS, stack_trace

# Seconds to wait on each span sent to ingest, with or without httpx installed.
INGEST_TIMEOUT_SECONDS = 10
# A cost check sits in front of a model call, so it gives up sooner than other requests.
COST_CHECK_TIMEOUT_SECONDS = 5
HALT_CHECK_TIMEOUT_SECONDS = 5
PROMPT_TIMEOUT_SECONDS = 10
# Most that is read of an answer, and of one that holds a prompt.
MAX_ANSWER_BYTES = 64 * 1024
MAX_PROMPT_BYTES = 10 * 1024 * 1024
# Sums of floats fall just short (ten $0.10 calls make 0.9999999999999999), which has to count as reached.
ROUNDING_USD = 1e-9
# Runs, days and users whose spend one client remembers; the least recently used is dropped past this.
MAX_OWN_SPEND_PERIODS = 1_000


_T = TypeVar("_T")
_F = TypeVar("_F", bound=Callable[..., Any])

# The current run and step for this thread or async task. Context variables keep concurrent runs apart, so
# steps from two agents running at once never land in each other's trace.
_current_run: "Var[Optional[str]]" = Var("uncoil_run", default=None)
_last_run: "Var[Optional[str]]" = Var("uncoil_last_run", default=None)
_current_span: "Var[Optional[str]]" = Var("uncoil_span", default=None)
# The framework step that was running when the current step was opened; see `_outside_step`.
_opened_in: "Var[Optional[str]]" = Var("uncoil_opened_in", default=None)

_current_client: "Var[Optional[UncoilClient]]" = Var("uncoil_client", default=None)
_current_trace: "Var[Optional[str]]" = Var("uncoil_trace", default=None)
# True on the SDK's own threads, and a mark while a thread of the app makes a request or runs the app's redact function. An app can trace the HTTP client we send with,
# a log handler that client writes to, or a helper of its redact function: recording those would make a new step for every step.
_own_work: "Var[Any]" = Var("uncoil_own_work", default=False)
# Identity fields (sessionId, endUserId, ...) given to trace_agent for the current call; they apply to every step in it.
_trace_fields: "Var[Dict[str, Any]]" = Var("uncoil_trace_fields", default={})


class _Mark:
    """`frame` is the running call of `_not_recorded`, and None once that ended as it should."""
    __slots__ = ("frame",)

    def __init__(self, frame: Any):
        self.frame = frame


def _not_recorded(work: Callable[[], _T]) -> _T:
    """Run something whose steps are not recorded, also those of a thread or task it starts with a copy of its context."""
    mark = _Mark(sys._getframe())
    token = _own_work.set(mark)
    try:
        return work()
    finally:
        restore(_own_work, token, mark)
        if _own_work.get() is not mark: mark.frame = None


def _is_own_work() -> bool:
    """An error raised by a signal handler of the app can stop `_not_recorded` before it takes its mark back. Such a mark does not
    count, nor do copies of it: otherwise nothing would be recorded or guarded any more."""
    mark = _own_work.get()
    if isinstance(mark, bool):
        return mark
    frame = mark.frame
    if frame is None:
        return True  # only a copy of the context still has this mark
    try:
        frame.clear()
    except RuntimeError:
        return True  # Python refuses this for a call that still runs, on whatever thread or greenlet
    if mark.frame is None:
        return True  # it ended just now
    if not in_collection(): _own_work.keep(False)
    return False


def _keep_last_run(run_id: str) -> None:
    if not _is_own_work(): _last_run.keep(run_id)


class _AgentScope:
    """The agent a step belongs to. A traced agent called while it is open joins its run."""

    def __init__(self, client: "UncoilClient", fields: Dict[str, Any], nested: bool):
        self.client = client  # the client of the run's outermost agent, which decides about sampling
        self.fields = fields  # session, user and so on, the same for every step of the run
        self.nested = nested
        self.open = True


# A client of one's own may only have ingest(), so it has no fields of its own and shares a run only with itself.
def _run_fields_of(client: Any) -> Dict[str, Any]:
    return client._run_fields() if isinstance(client, UncoilClient) else {}


def _same_project(one: Any, other: Any) -> bool:
    return one is other or isinstance(one, UncoilClient) and isinstance(other, UncoilClient) and one._sends_with(other)



MAX_PAYLOAD_CHARS = 10_000
# Most tags, and longest tag, the ingest route accepts on one span.
MAX_TAGS = 20
MAX_TAG_LENGTH = 64
_LONG_WORD = r"(?<![A-Za-z0-9_-])(?=[A-Za-z0-9_-]{11,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8})([A-Za-z0-9_-]*?)"
_SECRET_PATTERNS = [
    # The user name and password in an address, such as postgres://user:password@host.
    re.compile(r"(?<=://)[^\s/@:\"'\\]{0,200}:[^\s/@\"'\\]{1,300}(?=@)"),
    re.compile(r"(?i)\bbearer\s+[a-z0-9._~+/=-]{12,}"),
    re.compile(r"\b(?:sk|pk|rk)[-_](?:live|test|proj|ant)?[-_]?[A-Za-z0-9_-]{16,}"),
    # It looks once per word whether the word has the three parts. Trying every "eyJ" in a long word takes a time that grows with the square of its length.
    re.compile(_LONG_WORD + r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}"),
    # A whole private key: its last lines are not recognised as one when the first line is left out at a cut.
    re.compile(r'-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----(?:(?!-----BEGIN)[^"])*?-----END [A-Z ]{0,30}PRIVATE KEY-----'),
    # Provider token formats with a fixed prefix: GitHub, AWS access key ids, Slack, Google API keys and npm.
    re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}|AKIA[0-9A-Z]{16}|xox[abposr]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|npm_[A-Za-z0-9]{36})(?![A-Za-z0-9_])"),
    # Backslashes (at any nesting depth) let it match JSON that was serialised into a string first, such as model tool call arguments.
    re.compile(r"(?i)((?:api[_-]?key|password|secret|token)\\*[\"']?\s*[:=]\s*(?:\\*[\"'])?)((?:[^\s\"',}\\]|\\+(?![\"'\\])){6,})"),
]
_QUOTED_NAME = re.compile(r"(\\{0,32}[\"'])\s*[:=]\s*$")
# Line breaks and tabs between the parts are written out in JSON that was serialised into a string first.
_BARE_VALUE = re.compile(r"((?:\[|\\+[nrt])*)(?:-?[0-9][0-9.eE+-]*|true|false|null)((?:\]|\\+[nrt])*)")
_ONLY_BRACKETS = re.compile(r"(?:[\[\]{]|\\+[nrt])+")
# The patterns below look again for values that stand right after something else. Text is mostly masked as JSON, where a line break
# is written as a backslash and an "n", and a letter can be "\u" and four digits: those are not part of the value after them.
# Letters outside ASCII can stand straight before and after a value, as in Korean and Japanese.
_START = r"(?:(?<=\\[bfnrt])|(?<=\\u[0-9a-fA-F]{4})|(?<![A-Za-z0-9_]))"
_END = r"(?![A-Za-z0-9_])"
_MORE_SECRET_PATTERNS = [
    re.compile(r"(?i)" + _START + r"bearer\s+[a-z0-9._~+/=-]{12,}"),
    re.compile(_START + r"(?:sk|pk|rk)[-_](?:live|test|proj|ant)?[-_]?[A-Za-z0-9_-]{16,}"),
    re.compile(_LONG_WORD + _START + r"eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}"),
    re.compile(_START + r"(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}|AKIA[0-9A-Z]{16}|xox[abposr]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|npm_[A-Za-z0-9]{36})" + _END),
]


def _hide(match: "re.Match[str]") -> str:
    """The mask, after the part of the match that stays. JSON writes a number or a list of them without quotes, so in a secret field
    the mask brings the quotes of the field name along."""
    kept = match.group(1) if match.lastindex else ""
    if match.lastindex == 2:
        name, bare = _QUOTED_NAME.search(kept), _BARE_VALUE.fullmatch(match.group(2))
        if name and _ONLY_BRACKETS.fullmatch(match.group(2)):
            return match.group(0)
        if name and bare:
            return f"{kept}{bare.group(1)}{name.group(1)}[redacted]{name.group(1)}{bare.group(2)}"
    return kept + "[redacted]"


def _redact(text: str) -> str:
    for pattern in _SECRET_PATTERNS + _MORE_SECRET_PATTERNS:
        text = pattern.sub(_hide, text)
    return text


class UncoilError(ValueError):
    """A problem the SDK ran into. `hint` says in plain words how to fix it."""

    def __init__(self, code: str, message: str, hint: str, status: Optional[int] = None):
        super().__init__(f"{message} {hint}")
        self.code = code
        self.hint = hint
        self.status = status


_PII_PATTERNS = [
    re.compile(r"(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"),
    # A plus sign and 9 to 15 digits is a phone number in any grouping. Without the plus sign it can be an order number, so
    # then only the usual groups count.
    re.compile(r"(?<![\w.+])\+(?!\d+\.\d+(?![\d.]))[1-9](?:[ .()-]{0,2}\d){8,14}(?!\w)|(?<![\w.])\+?\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]\d{3,4}[\s.-]\d{3,4}\b"),
]


_CARD_NUMBER = re.compile(r"\b(?:\d[ -]?){13,19}\b")
# These run beside the ones above and hide more. See _START.
_MORE_EMAILS = re.compile(r"[A-Za-z0-9\u00c0-\u024f._%+-]{1,64}@[A-Za-z0-9\u00c0-\u024f.-]{1,255}\.[A-Za-z]{2,}")
# A name in letters such as Cyrillic or Chinese, up to the punctuation before it. This one runs last: a phone number right before it would no longer stand alone.
_OTHER_EMAILS = re.compile(r"[^\x00-\xbf\u2000-\u206f\u3000-\u303f\uff00-\uff20]{1,64}@[A-Za-z0-9\u00c0-\u024f.-]{1,255}\.[A-Za-z]{2,}")
_MORE_PHONES = re.compile(_START + r"(?<!\.)(?:\+(?!\d+\.\d+(?![\d.]))[1-9](?:[ .()-]{0,2}\d){8,14}|\+?\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]\d{3,4}[\s.-]\d{3,4})" + _END)
_MORE_CARDS = re.compile(_START + r"(?:\d[ -]?){13,19}" + _END)
# The usual groups of a card number, so it is also found beside another number, such as its expiry date.
_CARD_GROUPS = re.compile(_START + r"(?:(?:4\d|5[1-5]|2[2-7]|6\d|3[0-9])\d\d([ -]?)\d{4}\1\d{4}\1\d{4}|3[47]\d\d([ -]?)\d{6}\2\d{5})" + _END)
_BEFORE_DECIMALS = re.compile(r"(?<![\w.])(\d{1,9})\.$")
_ESCAPED_LETTER = re.compile(r"\\+u(?:([dD][89abAB][0-9a-fA-F]{2})\\+u([dD][c-fC-F][0-9a-fA-F]{2})|(?![dD][89a-fA-F])([0-9a-fA-F]{4}))")


def _with_letters(text: str) -> str:
    """The text with letters outside ASCII written as themselves, the way they stand in a customer's own rules, and not as JSON escapes."""

    def letter(match: "re.Match[str]") -> str:
        high, low, single = match.groups()
        code = int(single, 16) if single else 0x10000 + ((int(high, 16) - 0xD800) << 10) + int(low, 16) - 0xDC00
        return chr(code) if code > 127 else match.group(0)

    return _ESCAPED_LETTER.sub(letter, text) if "\\u" in text else text


def _passes_luhn(digits: str) -> bool:
    """Card-number check, so long ids and timestamps are left alone."""
    total = 0
    for i, ch in enumerate(reversed(digits)):
        d = int(ch)
        if i % 2 == 1:
            d *= 2
            if d > 9:
                d -= 9
        total += d
    return total % 10 == 0


def _are_decimals(match: "re.Match[str]") -> bool:
    """Whether the digits are the decimals of a number such as 0.5647800668523641. After any whole number but 0, digits
    with the shape of a real card still count as a card, as in "1.4242424242424242"."""
    before = _BEFORE_DECIMALS.search(match.string[max(0, match.start() - 11):match.start()])
    if not before or not match.group(0)[:7].isdigit():
        return False
    return not before.group(1).strip("0") or not _CARD_GROUPS.match(match.group(0))


# Every email has an "@", and every phone or card number has nine digits close together. Most lines have neither.
_MAYBE_PERSONAL = re.compile(r"@|(?:\d\D{0,3}){8}\d")
# A string in JSON text, or a number outside one that is long enough for a card.
_JSON_VALUE = re.compile(r'"[^"\\]*(?:\\.[^"\\]*)*"|-?[0-9][0-9.eE+-]{12,}')
# Half of a character pair, which cannot be sent as itself.
_HALF_PAIR = re.compile("[\ud800-\udfff]")
_LINE_OR_COLUMN = re.compile(r"([\b\f\n\r\t])")


def _mask_json(text: str, mask: Callable[[str], str]) -> Optional[str]:
    """Masks the strings and numbers of a JSON text one by one, as the values they stand for, so a mask never takes a piece of an
    escape such as "\\n" or "\\u00e9" or leaves a number without quotes. Returns None for any other text."""
    if text.lstrip()[:1] not in ('"', "{", "["):
        return None
    try:
        json.loads(text, parse_int=str)
    except (ValueError, RecursionError):
        return None

    def one(match: "re.Match[str]") -> str:
        raw = match.group(0)
        value = json.loads(raw) if raw[0] == '"' else raw
        # An id or date alone is left readable, but not behind a name such as "cookie", so that name has to come along.
        named = "token:" if _after_secret_name(text[max(0, match.start() - 128):match.start() + 1]) and value[:1] not in ("{", "[", '"') else ""
        masked = mask(named + value)[len(named):] if re.search(r"[@\d]", value) else value
        if masked == value:
            return raw
        # Letters stay written as they were: an escape is six characters, and a text over the limit is cut.
        written = json.dumps(masked, ensure_ascii=text.isascii())
        return _HALF_PAIR.sub(lambda half: "\\u%04x" % ord(half.group(0)), written)

    return _JSON_VALUE.sub(one, text)


def build_redactor(pii: bool = True, patterns: Optional[List[Any]] = None, fn: Optional[Callable[[str], str]] = None, replacement: str = "[redacted]") -> Optional[Callable[[str], str]]:
    """Build the clean-up applied to prompts and answers. Emails, phone numbers and card numbers are masked unless pii=False."""
    return _redactor_for(lambda text, rule: rule(text), pii, patterns, fn, replacement)


def _redactor_for(run: Callable[[str, Callable[[str], str]], str], pii: bool = True, patterns: Optional[List[Any]] = None, fn: Optional[Callable[[str], str]] = None, replacement: str = "[redacted]") -> Optional[Callable[[str], str]]:
    compiled: List[Any] = []
    for pattern in patterns or []:
        if isinstance(pattern, str):
            if pattern:
                compiled.append(re.compile(re.escape(pattern)))
        else:
            compiled.append(pattern)
    if not compiled and not pii and fn is None:
        return None

    def _card(match: "re.Match[str]") -> str:
        text = match.group(0)
        digits = re.sub(r"\D", "", text)
        if len(digits) < 13 or not _passes_luhn(digits) or _are_decimals(match):
            return text
        # The pattern can end on a separator; keep it so the next word stays apart.
        return replacement + text[len(text.rstrip(" -")):]

    def own_rules(text: str) -> str:
        for pattern in compiled:
            text = pattern.sub(replacement, text)
        return text

    def personal(text: str) -> str:
        text = redact_numeric_parts(text, lambda part: _CARD_GROUPS.sub(_card, _CARD_NUMBER.sub(_card, part)))
        if "@" in text:  # the email rules are slow on a long word, such as an encoded file
            text = _PII_PATTERNS[0].sub(replacement, text)
        text = redact_numeric_parts(text, lambda part: _PII_PATTERNS[1].sub(replacement, part))
        if "@" in text:
            text = _MORE_EMAILS.sub(replacement, text)
        text = redact_numeric_parts(text, lambda part: _MORE_PHONES.sub(replacement, part))
        text = redact_numeric_parts(text, lambda part: _MORE_CARDS.sub(_card, part))
        return _OTHER_EMAILS.sub(replacement, text) if "@" in text else text

    def one_value(value: str) -> str:
        masked = _mask_json(value, one_value)
        if masked is not None:
            return masked
        # Line by line and column by column, so the numbers of a table do not add up to a phone number.
        return "".join(personal(line) if _MAYBE_PERSONAL.search(line) else line for line in _LINE_OR_COLUMN.split(value))

    def redact(text: str) -> str:
        if pii:
            masked = _mask_json(text, one_value)
            text = personal(text) if masked is None else masked
        return run(text, users_rules) if compiled or fn else text

    def users_rules(text: str) -> str:
        text = own_rules(text)
        letters = _with_letters(text)
        if letters == text:
            return fn(text) if fn else text
        masked = own_rules(letters)
        if fn:
            masked = fn(masked)
        if masked != letters:
            return masked
        # Nothing matched the letters. A function can also be written for the escaped form.
        return fn(text) if fn else text

    return redact


def sample_bucket(run_id: str) -> float:
    """Stable number in [0, 1) for a run id, so every span of a run gets the same sampling decision."""
    h = 2166136261
    for ch in str(run_id):
        h = ((h ^ ord(ch)) * 16777619) & 0xFFFFFFFF
    return h / 4294967296


def _as_text(value: Any) -> str:
    """Serialise an input or output and leave image data out. Images that may be sent travel as attachments."""
    if value is None:
        return ""
    if isinstance(value, str):
        value = hide_image_data(value)
    else:
        value = within_budget(value)
        try:
            value = json.dumps(without_images(value), default=str)
        except Exception as error:
            if raised_by_signal(error): raise
            value = hide_image_data(str(value))
    if not value.isascii():
        value = value.encode("utf-8", "replace").decode("utf-8")  # half of a character pair cannot be sent
    return value


def _clean_text(value: Any) -> str:
    """The text of a value without obvious secrets. Of a very long one only a part that is far longer than what is sent."""
    return clean_long(_as_text(value), MAX_PAYLOAD_CHARS, _redact)


def _payload(value: Any) -> str:
    """An input or output as it is sent: cleaned and cut to size."""
    return clean_and_cut(_as_text(value), MAX_PAYLOAD_CHARS, _redact)


def _cap_metadata(metadata: Dict[str, Any]) -> Dict[str, Any]:
    """Leave image data out of metadata and cut values longer than the payload cap so one oversized value cannot push the span past the server's body limit."""
    capped: Dict[str, Any] = {}
    for key, value in metadata.items():
        text: Optional[str] = None
        try:
            value = without_images(within_budget(value))
        except Exception as error:
            if raised_by_signal(error): raise
            try:
                value = hide_image_data(str(value))
            except Exception as problem:  # an object whose own repr fails must not break the caller's agent
                if raised_by_signal(problem): raise
                value = f"[{type(value).__name__} could not be read]"
        if isinstance(value, str):
            text = value
        elif isinstance(value, (dict, list, tuple)):
            try:
                text = json.dumps(value, default=str, separators=(",", ":"), ensure_ascii=False)
            except Exception as error:
                if raised_by_signal(error): raise
                text = None
        if text is not None and len(text) > MAX_PAYLOAD_CHARS:
            value = cut_text(text, MAX_PAYLOAD_CHARS)
        try:
            json.dumps({key: value}, allow_nan=False, ensure_ascii=False).encode("utf-8")
        except (TypeError, ValueError):  # sent as it is, the whole step would be lost
            key, value = _json_text(key), _for_json(value)
        capped[key] = value
    return capped


def _json_text(value: Any) -> str:
    try:
        return str(value).encode("utf-8", "replace").decode("utf-8")
    except Exception:  # an object whose own text fails, or a number with too many digits
        return f"[{type(value).__name__} could not be read]"


def _for_json(value: Any) -> Any:
    """The value with what JSON cannot hold written as text: NaN, infinity, a tuple as a key or half of a character pair."""
    if value is None or isinstance(value, bool):
        return value
    if isinstance(value, dict):
        return {_json_text(key): _for_json(child) for key, child in value.items()}
    if isinstance(value, (list, tuple)):
        return [_for_json(child) for child in value]
    if isinstance(value, (int, float)):
        text = _json_text(value)
        return text if text[0] == "[" or text in ("nan", "inf", "-inf") else value
    return _json_text(value)


# Functions that return the run id, step id and trace name of the framework step whose code is running, or None.
_outside_steps: List[Callable[[], Optional[Tuple[str, str, str]]]] = []


def _outside_step() -> Optional[Tuple[str, str, str]]:
    return next((step for step in (find() for find in _outside_steps) if step), None)


def current_run_id() -> str:
    own = _current_run.get() or os.environ.get("UNCOIL_CURRENT_RUN_ID")
    if own: return own
    step = _outside_step()
    return step[0] if step else "unknown"


def last_run_id() -> Optional[str]:
    """The run id of the latest `trace_agent` call in this context, to attach feedback or scores to it."""
    return _last_run.get()


def current_span_id() -> Optional[str]:
    own, step = _current_span.get(), _outside_step()
    # A framework step that started after our own step is the inner one, such as a graph node inside a traced agent.
    return step[1] if step and step[0] == current_run_id() and not (own and step[1] == _opened_in.get()) else own


def _current_trace_name() -> Optional[str]:
    own = _current_trace.get()
    if own or _current_span.get(): return own
    step = _outside_step()
    return step[2] if step and step[0] == current_run_id() else None


class LatencyBudgetExceeded(Exception):
    """Raised when a call exceeds the latency budget and is aborted."""
    pass


class CostCeilingExceeded(Exception):
    """Raised when a per-run or daily cost ceiling stops a call.

    ``ceiling`` and ``current_cost`` are in USD; ``daily`` is True for the daily and per-user daily ceilings.
    """

    def __init__(self, message: str, ceiling: Optional[float] = None, current_cost: float = 0, daily: bool = False):
        super().__init__(message)
        self.ceiling = ceiling
        self.current_cost = current_cost
        self.daily = daily


class CancellationToken:
    """
    Cooperative cancellation token passed to the user's call function.

    When the latency budget expires, the SDK sets this token as cancelled.
    The user's call function should check ``token.is_cancelled`` periodically
    and raise or return early if true.

    Example::

        def my_llm_call(model: str, token: CancellationToken) -> dict:
            # Check before making the HTTP call
            if token.is_cancelled:
                raise LatencyBudgetExceeded("Cancelled")
            response = httpx.post(..., timeout=30)
            return response.json()

    For true cancellation of in-flight HTTP requests, the user should use
    ``token`` with an httpx client::

        def my_llm_call(model: str, token: CancellationToken) -> dict:
            with httpx.Client(timeout=30) as client:
                # httpx will close the connection if the client is garbage collected
                # after the timeout fires and this function returns
                return client.post(...).json()
    """

    def __init__(self):
        self._cancelled = threading.Event()

    @property
    def is_cancelled(self) -> bool:
        return self._cancelled.is_set()

    def cancel(self):
        self._cancelled.set()

    def check(self):
        """Raise LatencyBudgetExceeded if cancelled. Call this in long-running loops."""
        if self._cancelled.is_set():
            raise LatencyBudgetExceeded("Call cancelled by latency budget")


@dataclass
class RuntimePolicy:
    enforcement_mode: str = "observe"  # "observe" | "enforce"
    max_cost_per_run: Optional[float] = None
    max_cost_per_day: Optional[float] = None
    # Counted per end user and UTC day on the server; needs end_user_id on the client or the call.
    max_cost_per_user_per_day: Optional[float] = None
    fallback_chain: List[str] = field(default_factory=list)
    max_attempts: int = 3
    backoff_ms: float = 1000
    backoff_multiplier: float = 2
    retryable_errors: List[str] = field(default_factory=lambda: ["timeout", "5xx"])
    latency_budget_ms: Optional[int] = None

    def to_dict(self) -> Dict[str, Any]:
        return {
            "enforcementMode": self.enforcement_mode,
            "maxCostPerRun": self.max_cost_per_run,
            "maxCostPerDay": self.max_cost_per_day,
            "maxCostPerUserPerDay": self.max_cost_per_user_per_day,
            "fallbackChain": self.fallback_chain,
            "retryPolicy": {
                "maxAttempts": self.max_attempts,
                "backoffMs": self.backoff_ms,
                "backoffMultiplier": self.backoff_multiplier,
                "retryableErrors": self.retryable_errors,
            },
            "latencyBudgetMs": self.latency_budget_ms,
        }


def _is_retryable_error(error: Exception, retryable_errors: List[str]) -> bool:
    if isinstance(error, LatencyBudgetExceeded):
        return False
    msg = text_of(error).lower()
    try:
        status = getattr(error, "status_code", None) or getattr(error, "status", None) or 0
    except Exception:  # an error class with a broken attribute must not replace the error itself
        status = 0

    for code in retryable_errors:
        if code == "timeout" and ("timeout" in msg or "timed out" in msg):
            return True
        if code == "5xx" and isinstance(status, int) and 500 <= status < 600:
            return True
        if code == "429" and (status == 429 or "rate limit" in msg or "too many requests" in msg):
            return True
        if code == "rate_limit" and (status == 429 or "rate limit" in msg or "throttl" in msg):
            return True
        if code == "overloaded" and ("overloaded" in msg or "capacity" in msg or "busy" in msg):
            return True
    return False


def _is_latency_abort(error: Exception) -> bool:
    return isinstance(error, LatencyBudgetExceeded)



def _within(seconds: float, request: Callable[[], Any]) -> Any:
    """Run a request and give up on it after ``seconds`` in total. The HTTP client's own timeout starts again with every
    byte that arrives and does not cover the DNS lookup, so on its own it can wait far longer. The thread is a daemon:
    a request that is still hanging never holds up the end of the program."""
    answer: List[Any] = []
    failure: List[Exception] = []

    def work() -> None:
        _own_work.set(True)
        try:
            answer.append(request())
        except Exception as error:
            failure.append(error)

    thread = threading.Thread(target=work, name="uncoil-request", daemon=True)
    try:
        thread.start()
    except RuntimeError:  # no more threads: the client's own timeout has to do
        return _not_recorded(request)
    thread.join(seconds)
    if failure:
        raise failure[0]
    if not answer:
        raise TimeoutError(f"no answer in {seconds} seconds")
    return answer[0]


def _run_with_timeout(
    func: Callable[[CancellationToken], Any],
    timeout_ms: Optional[int],
) -> Any:
    """
    Run func(token) in a thread with a cooperative timeout.

    The function receives a CancellationToken. When the timeout fires,
    the token is set to cancelled. The function is responsible for checking
    token.is_cancelled (or calling token.check()) and exiting cleanly.

    If the function does not check the token, it will continue running in
    the background after LatencyBudgetExceeded is raised. This is the same
    behavior as TS's AbortController when the user's call ignores the signal,
    but in Python the "background" thread is more visible.

    Returns the function's result, or raises LatencyBudgetExceeded on timeout.
    """
    if timeout_ms is None:
        token = CancellationToken()
        return func(token)

    token = CancellationToken()
    result: List[Any] = []
    failure: List[BaseException] = []

    def target():
        try:
            result.append(func(token))
        except BaseException as e:
            failure.append(e)

    # A thread of its own, so no call waits for another one: that wait would count toward its budget. A daemon, so a call that was
    # given up on does not hold up the end of the program. It runs in a copy of the caller's context to keep the current run and step.
    thread = threading.Thread(target=contextvars.copy_context().run, args=(target,), name="uncoil-latency", daemon=True)
    try:
        thread.start()
    except RuntimeError:  # no more threads: a call without a budget is better than none
        return func(token)
    thread.join(min(timeout_ms / 1000, threading.TIMEOUT_MAX))
    if thread.is_alive():
        token.cancel()
        # Give the function a brief window to notice the cancellation
        # and clean up (e.g., close HTTP connections).
        thread.join(0.5)
        raise LatencyBudgetExceeded(
            f"Call exceeded latency budget of {timeout_ms}ms. "
            "The underlying call may still be running in the background."
        )
    if failure:
        raise failure[0]
    return result[0]


# Every client: flushed briefly at interpreter exit so short scripts keep their last spans, and reset in a forked child.
_LIVE_CLIENTS: "weakref.WeakSet[UncoilClient]" = weakref.WeakSet()
_LIVE_CLIENTS_LOCK = threading.RLock()  # the garbage collector can make a client while this thread holds it


def _live_clients() -> "List[UncoilClient]":
    with _LIVE_CLIENTS_LOCK:
        return list(_LIVE_CLIENTS)


def flush(timeout: Optional[float] = 10) -> bool:
    """Wait until every client has sent its queued spans. Returns False if some are still waiting after ``timeout`` seconds; ``None`` waits until all are sent, but not longer than about a minute while Uncoil is unreachable."""
    deadline = time.monotonic() + (math.inf if timeout is None else timeout)
    return all([live.flush(max(0.0, deadline - time.monotonic())) for live in _live_clients()])


def _flush_at_exit(timeout: float = 2, limit: float = 5) -> None:
    """Flush only the clients that left flush_on_exit on. Gives up after ``timeout`` seconds in which Uncoil accepted
    nothing, so an unreachable server barely delays the exit, and after ``limit`` seconds in total. The total stays well under the
    10 seconds container hosts usually wait before they kill a process, so the app's own cleanup still runs."""
    clients = [live for live in _live_clients() if live.flush_on_exit]
    for live in clients:
        live._end_outage_pause()  # one more try now, instead of leaving while the next one is still to come
    waiting = clients
    last = time.monotonic() + limit
    deadline = min(time.monotonic() + timeout, last)
    accepted = sum(live._accepted for live in clients)
    while waiting and time.monotonic() < deadline:
        waiting = [live for live in waiting if not live.flush(max(0.0, min(0.1, deadline - time.monotonic())))]
        if all(live._held_until(deadline) for live in waiting):
            break  # Uncoil asked for a longer pause than the exit may take
        time.sleep(0.01)  # flush returns at once during a short pause
        total = sum(live._accepted for live in clients)
        if total != accepted:
            accepted = total
            deadline = min(time.monotonic() + timeout, last)
    for live in waiting:
        live._report_unsent()


atexit.register(_flush_at_exit, 2)
atexit.register(end_open_streams)  # runs before the flush


def _flush_when_worker_ends() -> None:
    """A multiprocessing worker that was forked ends without atexit, so the flush is added to multiprocessing's own exit work."""
    util = sys.modules.get("multiprocessing.util")
    if util is not None:
        util.Finalize(None, _end_worker, exitpriority=-1)


def _end_worker() -> None:
    end_open_streams()
    _flush_at_exit(2)


# A worker of the fork server is forked first and imports this module afterwards. While it still reads the app's own modules,
# multiprocessing does not run exit work yet, and would drop what is added.
_processes: Any = sys.modules.get("multiprocessing.process")
if _processes is not None and getattr(_processes.current_process(), "_inheriting", False):
    sys.modules["multiprocessing.util"].register_after_fork(_flush_when_worker_ends, lambda flush_at_end: flush_at_end())
elif getattr(_processes, "parent_process", lambda: None)() is not None:
    _flush_when_worker_ends()


# HTTP clients a forked child got from its parent and must neither use nor close.
_PARENT_HTTP: List[Any] = []


def _reset_clients_after_fork() -> None:
    """In a forked child, drop spans the parent already owns so they are not sent twice, and let each client start its own sender."""
    _signals.reset_after_fork()
    _forget_open_steps()
    _reset_guards()
    _reset_limits()
    util = sys.modules.get("multiprocessing.util")
    if util is not None:  # a new worker first drops the exit work of its parent, and then runs these
        util.register_after_fork(_flush_when_worker_ends, lambda flush_at_end: flush_at_end())
    global _LIVE_CLIENTS_LOCK
    _LIVE_CLIENTS_LOCK = threading.RLock()
    for live in _live_clients():
        live._queue = queue.SimpleQueue()
        live._inside = []
        live._signal_lock = threading.RLock()
        live._own_spend_lock = threading.RLock()
        live._signals = set()
        live._senders = set()
        live._sender_lock = threading.Lock()
        live._finish_lock = threading.Lock()
        live._warned_lock = threading.RLock()
        live._posting = 0
        if live._outage_tries:
            live._outage_tries, live._paused_until = 0, 0.0
        live._unsent_chars = live._dropped = 0
        live._held = collections.deque()
        live._failing_since = live._last_failed = None
        live._gate_lock = threading.RLock()
        live._gate = threading.Condition(live._gate_lock)
        live._line = collections.deque()
        live._set_aside.clear()
        live._moving.clear()
        live._aside_thread = False
        live._unsent = 0
        live._sent_lock = threading.RLock()
        live._all_sent = threading.Condition(live._sent_lock)
        if live._http is not None:
            # Open connections are shared with the parent, so an answer could reach the wrong process. The old client is
            # kept, not closed: closing it could end the parent's connections.
            _PARENT_HTTP.append(live._http)
            live._http = live._open_http()


if hasattr(os, "register_at_fork"):
    os.register_at_fork(after_in_child=_reset_clients_after_fork)


def load_uncoil_env(cwd: Optional[str] = None, only_content_off: bool = False) -> None:
    """Copies UNCOIL_* lines from .env.local, then .env, in the working folder into os.environ. Non-empty values already set win; nothing else is read.
    `only_content_off` copies just UNCOIL_CAPTURE_CONTENT, and only when it turns content off."""
    found: Dict[str, str] = {}
    for name in (".env.local", ".env"):
        try:
            path = os.path.join(cwd or os.getcwd(), name)
            # Reading a pipe can wait for ever, so one is only read when the key is expected in it.
            if only_content_off and not os.path.isfile(path): continue
            lines = re.split(r"\r\n|\r|\n", _read_env_text(path)[0].replace("\0", "").replace("\u00ef\u00bb\u00bf", "", 1))  # a byte order mark read as Latin-1
        except OSError:
            continue
        earlier = {key for key, value in found.items() if value}
        for line in lines:
            colon = re.match(r"^\s*(?:export\s+)?(UNCOIL_CAPTURE_CONTENT)\s*:\s+(.*?)\s*$", line)
            match = colon or re.match(r"^\s*(?:export\s+)?(UNCOIL_[A-Z0-9_]+)\s*=\s*(.*?)\s*$", line)
            if match and match.group(1) not in earlier:
                value = match.group(2)
                quoted = re.match(r"^([\"'])(.*?)\1(?:\s+#.*)?$", value)
                value = quoted.group(2) if quoted else re.sub(r"\s+#.*$", "", value)
                # When a file sets the same name twice, the first line counts, but a line that turns content off always does.
                # With a colon it is only read when it turns content off.
                if colon and not turns_content_off(match.group(1), value): continue
                if not found.get(match.group(1)) or turns_content_off(match.group(1), value): found[match.group(1)] = value
    for name, value in found.items():
        if not os.environ.get(name) and (not only_content_off or turns_content_off(name, value)):
            os.environ[name] = value


# What _post_span returns for a span that was refused only because too many arrived this minute.
_SEND_AGAIN = object()
# What it returns for a span that found Uncoil unreachable.
_UNREACHABLE = object()
# How many spans Uncoil has to take after a per-minute refusal before one more request may be open at once.
SPANS_TAKEN_PER_EXTRA_REQUEST = 100
# Below this many spans a minute, a few requests at a time are more than enough. Only keys with such a limit get paused.
SMALL_LIMIT_PER_MINUTE = 1_000


class _Waiting:
    """A span that waits for its turn to be sent."""
    __slots__ = ("span", "key", "ticket", "queued_at", "size", "refusals", "failures_while_up", "accepted_at_failure", "failures", "not_before")

    def __init__(self, span: Dict[str, Any], key: "_signals.Scope", ticket: "Future[bool]", size: int):
        self.span, self.key, self.ticket, self.size = span, key, ticket, size
        self.queued_at = time.monotonic()
        self.refusals = self.failures_while_up = self.failures = 0
        self.accepted_at_failure: Optional[int] = None
        self.not_before = 0.0


def _is_outage_status(status: int) -> bool:
    """Statuses of a gateway in front of Uncoil that gets no answer (502, 504, Cloudflare's 52x), and of a route whose storage is briefly unavailable (503)."""
    return 502 <= status <= 504 or 520 <= status <= 530


def _is_connection_error(error: Exception) -> bool:
    """False for a problem with the span itself, such as text that cannot be encoded, which another try does not solve."""
    if isinstance(error, _requests_fallback.exceptions.InvalidJSONError):
        return False
    return isinstance(error, OSError) or (_HAS_HTTPX and isinstance(error, httpx.TransportError))


def _is_timeout(error: Exception) -> bool:
    return isinstance(error, (TimeoutError, _requests_fallback.exceptions.Timeout)) or (_HAS_HTTPX and isinstance(error, httpx.TimeoutException))


def _text_size(value: Any) -> int:
    """About how much text a span holds."""
    if isinstance(value, str):
        return len(value)
    if isinstance(value, dict):
        return sum(_text_size(item) for item in list(value.values()))
    if isinstance(value, (list, tuple)):
        return sum(_text_size(item) for item in list(value))
    return 0


class _LimitedBody(httpx.SyncByteStream if _HAS_HTTPX else object):  # type: ignore[misc]
    """An answer that is read up to a limit. A proxy or a wrong address can answer with a body that never ends."""

    def __init__(self, stream: Any, chars: int, seconds: float):
        self._stream, self._chars, self._deadline = stream, chars, time.monotonic() + seconds

    def __iter__(self) -> Iterator[bytes]:
        for piece in self._stream:
            yield piece
            self._chars -= len(piece)
            if self._chars <= 0 or time.monotonic() > self._deadline:
                return

    def close(self) -> None:
        self._stream.close()


def _limit_body(response: Any) -> None:
    """What is left out of a longer answer makes it unreadable as JSON, which counts as no answer. A prompt can be long."""
    chars = MAX_ANSWER_BYTES if response.request.method == "POST" else MAX_PROMPT_BYTES
    response.stream = _LimitedBody(response.stream, chars, INGEST_TIMEOUT_SECONDS)


def _is_json(response: Any) -> bool:
    """Whether an answer says it is JSON, as every answer of Uncoil does. One without any headers comes from a test."""
    headers = getattr(response, "headers", None)
    return headers is None or "json" in str(headers.get("content-type") or "").lower()


def _has_small_limit(response: Any) -> bool:
    try:
        return int(response.headers.get("X-RateLimit-Limit")) < SMALL_LIMIT_PER_MINUTE
    except Exception:  # a server or proxy that does not say
        return False


def _retry_after_seconds(response: Any, cap: float = 5.0) -> float:
    """Seconds to wait before retrying, from the Retry-After header (a number or an HTTP date): default 1, at most ``cap``."""
    raw = (getattr(response, "headers", None) or {}).get("Retry-After", 1)
    try:
        value = float(raw)
    except (TypeError, ValueError):
        try:
            value = parsedate_to_datetime(str(raw)).timestamp() - time.time()
        except (TypeError, ValueError, IndexError):
            value = 1.0
    return min(max(value, 0.0), cap) if value == value else 1.0


class UncoilClient:
    # Spans waiting to be sent; when full, new spans are dropped instead of slowing the app.
    MAX_QUEUED_SPANS = 5000
    # Room on top of that, and of the characters below, for the spans that end a run: without them a run that did end stays open.
    MAX_EXTRA_RUN_ENDS = 1000
    MAX_EXTRA_RUN_END_CHARS = 4 * 1024 * 1024
    SENDER_IDLE_SECONDS = 5
    # One thread sends until this many spans wait for each thread; then another one helps, so a short script is not held up by the
    # round trip of every span. More than this many at once slows Uncoil down when they all belong to one run.
    MAX_SENDERS = 8
    SPANS_PER_SENDER = 10
    # How often one span is offered again after "too many requests". After that it is dropped, or stays on disk for the next start with ``spool`` on.
    MAX_RATE_LIMIT_RETRIES = 10
    # While Uncoil is unreachable: the first pause between tries, which doubles up to the longest.
    FIRST_OUTAGE_PAUSE_SECONDS = 2.0
    MAX_OUTAGE_PAUSE_SECONDS = 30.0
    # How long a span is kept for another try.
    MAX_OUTAGE_WAIT_SECONDS = 600.0
    # After this much outage a flush no longer waits for the next try, whatever its timeout.
    OUTAGE_FLUSH_WAIT_SECONDS = 60.0
    # How much text may wait to be sent in an outage, or once this many spans wait, so that neither fills the app's memory.
    MAX_WAITING_CHARS = 32 * 1024 * 1024
    MIN_LIMITED_SPANS = 1000
    # A span that keeps failing while Uncoil takes others is given up on after this many times, so it cannot hold the rest back.
    MAX_FAILURES_WHILE_UP = 5
    REGION_HOSTS = {
        "eu": "https://eu.cloud.uncoil.dev",
        "us": "https://us.cloud.uncoil.dev",
    }

    def __init__(self, api_key: Optional[str] = None, host: Optional[str] = None, project_id: Optional[str] = None, region: Optional[str] = None, release: Optional[str] = None, environment: Optional[str] = None, deployment_id: Optional[str] = None, session_id: Optional[str] = None, end_user_id: Optional[str] = None, tags: Optional[List[str]] = None, sample_rate: float = 1.0, keep_errors: bool = True, redact: Optional[Dict[str, Any]] = None, on_error: Optional[Callable[["UncoilError"], None]] = None, failure_links: Optional[bool] = None, capture_content: Optional[bool] = None, capture_images: Optional[bool] = None, enabled: Optional[bool] = None, metadata: Optional[Dict[str, Any]] = None, flush_on_exit: bool = True, debug: Optional[bool] = None, spool: Union[bool, str, None] = None, capture_all_text: Optional[bool] = None):
        self.on_error = on_error
        self._accepted = 0  # spans Uncoil has accepted; the flush at exit goes on while this grows
        # When False, spans still queued at interpreter exit are left for the caller's own flush().
        self.flush_on_exit = flush_on_exit
        # Before the first setting is read: the switches below can be saved in an env file. With a key from elsewhere, the project
        # and address in the file may belong to another key, so only UNCOIL_CAPTURE_CONTENT=false is taken from it.
        has_key = bool(api_key or os.environ.get("UNCOIL_API_KEY"))
        load_uncoil_env(only_content_off=has_key)
        self._capture_content = resolve_capture_content(capture_content)
        self.capture_images = resolve_capture_images(capture_images)
        # Send all text. That adds what SDKs before 0.9.0 did not send: the arguments of a function wrapped as an agent and the
        # text it streams, prompts, tool inputs, error causes, session and user of the OpenAI Agents SDK, and the text of model
        # calls that were not recorded before. Off unless turned on.
        self._capture_all_text = resolve_capture_all_text(capture_all_text)
        self._warned: set = set()
        self._warned_lock = threading.RLock()
        enabled = resolve_enabled(enabled)
        self.enabled = enabled
        # A disabled client behaves like one without a key: every send path already returns early.
        self.api_key = (api_key or os.environ.get("UNCOIL_API_KEY") or "").strip() if enabled else ""
        if enabled and not self.api_key:
            # Without a key the client records nothing, so tracing never stops the app from running.
            self._report(UncoilError("missing_key", "No Uncoil API key was found, so nothing will be recorded.", "Pass api_key=... to UncoilClient, set the UNCOIL_API_KEY environment variable, or add it to .env or .env.local. You can create a key on the API keys page of your dashboard." + _where_env_was_looked_for() + _key_under_another_name()))
        elif enabled and not re.match(r"^uncoil_sk_", self.api_key):
            stray = ' The value starts with a quote or "Bearer "; paste only the key itself.' if re.match(r"""^(["'`]|Bearer\s)""", self.api_key, re.I) else ""
            self._report(UncoilError("odd_key", "That API key does not look like an Uncoil key (they start with uncoil_sk_).", _ODD_KEY_FIX + stray))
        if not isinstance(sample_rate, (int, float)) or isinstance(sample_rate, bool) or not 0 <= sample_rate <= 1:
            raise UncoilError("bad_sample_rate", f"sample_rate must be a number from 0 to 1, but got {sample_rate!r}.", "Use 1 to record every run, 0.1 to record about one in ten.")
        self.sample_rate = float(sample_rate)
        self.keep_errors = keep_errors
        self._own_rules = bool(redact and (redact.get("patterns") or redact.get("fn")))
        if redact and callable(redact.get("fn")):
            users_fn = redact["fn"]
            redact = {**redact, "fn": lambda text: _not_recorded(lambda: users_fn(text))}
        self._redactor = _redactor_for(lambda text, rule: with_rule(text, MAX_PAYLOAD_CHARS, rule), **(redact or {}))
        key_region = self._api_key_region(self.api_key)
        # With no region set, the key's own region picks the host, so a US key works without extra config.
        # A wrong address, region or key region is reported like a wrong key: the client records nothing and the app runs on.
        problem: Optional[UncoilError] = None
        if key_region and _is_masked_key(self.api_key):
            problem = UncoilError("masked_key", "That is a shortened copy of an Uncoil API key, so nothing will be recorded.", _MASKED_KEY_FIX)
        selected_region = (region or os.environ.get("UNCOIL_REGION") or key_region or "eu").strip().lower()
        if selected_region not in self.REGION_HOSTS:
            problem = problem or UncoilError("bad_region", f"The region {selected_region!r} is not one Uncoil offers, so nothing will be recorded.", "Use region='eu' or region='us' (or set UNCOIL_REGION to one of them).")
            selected_region = key_region or "eu"
        configured_host = (host or "").strip() or (os.environ.get("UNCOIL_HOST") or "").strip()
        self.host = ((host or "").strip() or (os.environ.get("UNCOIL_HOST") or "").strip() or self.REGION_HOSTS[selected_region]).rstrip("/")
        try:
            host_name = urlsplit(self.host).hostname if self.host.startswith(("http://", "https://")) else None
        except ValueError:
            host_name = None
        if not host_name:
            problem = problem or UncoilError("bad_host", f"The host {configured_host!r} is not a valid web address, so nothing will be recorded.", "Use a full address such as 'https://eu.cloud.uncoil.dev', or drop the host option and use region='eu' or 'us'.")
            self.host = self.REGION_HOSTS[selected_region]
        parsed_host = urlsplit(self.host)
        if enabled and parsed_host.scheme == "http" and (parsed_host.hostname or "") not in ("localhost", "127.0.0.1", "::1"):
            # Leave out any user:password part so the warning never prints credentials.
            shown_host = f"http://{parsed_host.netloc.rpartition('@')[2]}"
            self._report(UncoilError("insecure_host", f"The host {shown_host!r} uses http, so your API key is sent unencrypted.", "Use an https:// address. Plain http is only safe for local development on localhost."))
        host_region = region_of_host(self.host, self.REGION_HOSTS)
        if key_region and host_region and key_region != host_region:
            problem = problem or UncoilError("region_mismatch", f"Uncoil API key region mismatch: this key belongs to {key_region.upper()}, but the client is configured for {host_region.upper()}, so nothing will be recorded.", f"Set region='{key_region}' (or UNCOIL_REGION={key_region}), or create a key in the {host_region.upper()} region.")
        self._setup_error = problem if enabled else None
        if self._setup_error:
            self.api_key = ""
            self._report(self._setup_error)
        self.project_id = project_id or (os.environ.get("UNCOIL_PROJECT_ID") or "").strip() or None
        self.release = resolve_release(release)
        self.environment = environment
        self.deployment_id = deployment_id
        self.session_id = session_id
        self.end_user_id = end_user_id
        self.tags = _normalize_tags(tags)
        # Added to every span; metadata set on a span wins for the same key.
        self.metadata: Dict[str, Any] = dict(metadata or {})
        # One line with a run link when a traced run fails; off by default in production.
        env = (environment or os.environ.get("UNCOIL_ENVIRONMENT") or "").strip().lower()
        self.failure_links = failure_links if failure_links is not None else env != "production"
        # One stderr line per span sent, dropped or rejected; never prints span content or the API key.
        self.debug = debug if debug is not None else (os.environ.get("UNCOIL_DEBUG") or "").strip().lower() in ("1", "true", "yes", "on")
        self.ingest_url = f"{self.host}/api/ingest"
        self.check_cost_url = f"{self.host}/api/orchestration/check-cost"
        self._http = self._open_http()
        self._last_fail_open = False
        self._own_spend: Dict[str, float] = {}
        self._own_spend_lock = threading.RLock()  # the garbage collector can end a step while this thread holds it
        self._prompt_cache: Dict[str, Any] = {}
        # The app's own thread goes through the locks and the queue below, and a signal handler of the app can stop it there at any
        # moment. Entering a `Condition` or a `queue.Queue` is Python code: an exception raised by such a handler can leave it locked
        # for good. Entering a plain lock or a `SimpleQueue` is not. So a condition is only entered through its own lock.
        self._queue: "queue.SimpleQueue[_Waiting]" = queue.SimpleQueue()
        # The threads that are putting a span in the queue. A signal handler that records a step there cannot wait for its own thread.
        self._inside: List[int] = []
        self._senders: "set[threading.Thread]" = set()
        self._paused_until = 0.0  # monotonic time before which the senders hold back after a 429, or while Uncoil is unreachable
        self._outage_tries = 0  # tries in a row that found Uncoil unreachable; 0 while it answers
        self._too_old_before = 0.0  # spans queued before this monotonic time were given up on in an outage
        self._unsent_chars = 0
        self._dropped = 0  # spans that found the queue full
        self._told_dropped = False
        # When Uncoil was first unreachable since it last answered, and the id of the span that found out last.
        self._failing_since: Optional[float] = None
        self._last_failed: Optional[int] = None
        self._held: "collections.deque[_Waiting]" = collections.deque()  # spans that found Uncoil unreachable, for another try
        self._held_turn = False
        # Requests open at once. A 429 for a small per-minute limit brings it down to one, and it grows again while spans are
        # taken, so several busy programs with one key get few refusals. A Free key with many refusals is paused.
        self._gate_lock = threading.RLock()
        self._gate = threading.Condition(self._gate_lock)
        self._line: "collections.deque[object]" = collections.deque()  # senders waiting for a request to finish, in the order they came
        self._max_open = self.MAX_SENDERS
        self._taken_since_growth = 0
        self._plan_used_up_until = 0.0  # monotonic time before which nothing is sent, because Uncoil said the plan is used up
        self._posting = 0  # requests under way
        self._sender_lock = threading.Lock()
        self._set_aside: "collections.deque[Dict[str, Any]]" = collections.deque(maxlen=self.MAX_QUEUED_SPANS)
        self._moving: "collections.deque[None]" = collections.deque()  # one entry for each that is on its way to the queue
        self._aside_thread = False  # whether a thread is on its way to send them
        self._queued = 0  # spans handed to the sender so far
        self._finish_lock = threading.Lock()
        # Counted here because the queue that gevent puts in place of Python's has no such count to wait for.
        self._unsent = 0
        self._sent_lock = threading.RLock()
        self._all_sent = threading.Condition(self._sent_lock)
        self._signal_lock = threading.RLock()
        self._signals: "set[Future[None]]" = set()
        with _LIVE_CLIENTS_LOCK:
            _LIVE_CLIENTS.add(self)
        # With ``spool`` on, spans wait in a file on disk until Uncoil answers, and the next start sends what a crash left behind.
        self._spool = Spool.create(self.api_key, spool) if self.api_key else None
        self._can_turn_on_spool = self._spool is None and spool is None and not (os.environ.get("UNCOIL_SPOOL") or "").strip()
        self._notes_runs = bool(self.api_key) and not notes_are_off(spool)
        if self._notes_runs:
            note_start()
        if self._spool:
            try:
                saved, release_claimed = self._spool.take_abandoned()
                if saved:
                    self._log(f"sending {len(saved)} spans left on disk by an earlier run")
                for item in saved:
                    self._send_span(self._allowed(item, saved=True))
                release_claimed()  # _send_span wrote each one to this client's spool first
            except Exception:
                pass  # replay is best effort and must never break the app

    @staticmethod
    def _api_key_region(api_key: str) -> Optional[str]:
        if re.match(r"^uncoil_sk_live_eu_", api_key):
            return "eu"
        if re.match(r"^uncoil_sk_live_us_", api_key):
            return "us"
        if re.match(r"^uncoil_sk_live_", api_key):
            return "eu"
        return None

    def _limit_tags(self, tags: Any) -> Any:
        """Ingest rejects a span with more than 20 tags or a tag over 64 characters, so trim them here and say so once."""
        if not isinstance(tags, (list, tuple)) or (len(tags) <= MAX_TAGS and all(not isinstance(t, str) or len(t) <= MAX_TAG_LENGTH for t in tags)):
            return tags
        self._report(UncoilError("bad_tags", f"Some tags were over Uncoil's limits ({MAX_TAGS} tags of up to {MAX_TAG_LENGTH} characters), so only the first {MAX_TAGS} are sent and longer ones are cut.", "Use fewer, shorter tags; put longer values in metadata instead."))
        return [t[:MAX_TAG_LENGTH] if isinstance(t, str) else t for t in list(tags)[:MAX_TAGS]]

    def _report(self, error: "UncoilError", force: bool = False):
        """Tell the app about a problem once per kind: through on_error if given, otherwise as a warning on stderr."""
        with self._warned_lock:  # several senders can run into the same problem at once
            if not force and error.code in self._warned:
                return
            self._warned.add(error.code)
        if self.on_error:
            token = _own_work.set(False)  # the handler is the app's code, so its steps are recorded also on a thread of ours
            try:
                self.on_error(error)
            except Exception as problem:  # a faulty handler must never break the app
                if raised_by_signal(problem): raise
            finally:
                restore(_own_work, token, False)
        else:
            say(f"Uncoil Warning: {error}")

    def _open_http(self) -> Any:
        """The HTTP client, or None when nothing is sent. httpx refuses proxy settings it cannot use, and needs a free file handle
        for the certificates. Neither may end the app, so the client then records nothing."""
        if not self.api_key or not _HAS_HTTPX:
            return None
        try:
            return httpx.Client(timeout=INGEST_TIMEOUT_SECONDS, verify=trusted(), event_hooks={"response": [_limit_body]})
        except Exception as error:
            if raised_by_signal(error): raise
            self.api_key = ""
            self._setup_error = UncoilError("connection_failed", f"The connection to Uncoil could not be set up ({type(error).__name__}), so nothing will be recorded.", "Check the proxy settings (HTTPS_PROXY, HTTP_PROXY, ALL_PROXY, NO_PROXY) and the limit on open files. Your app keeps running.")
            self._report(self._setup_error)
            return None

    def _report_plan_limit(self, response: Any) -> bool:
        """A 429 with a plan or daily limit code means the project ran out of spans, which a lower sample_rate does not fix."""
        try:
            body = response.json()
        except Exception:
            return False
        code = body.get("code") if isinstance(body, dict) else None
        if code not in ("plan_limit_reached", "daily_limit_reached"):
            return False
        period = "daily" if code == "daily_limit_reached" else "monthly"
        limit = body.get("limit")
        limit_text = f" of {limit:,} spans" if isinstance(limit, int) and not isinstance(limit, bool) else ""
        retry_after = body.get("retryAfterSeconds")
        if isinstance(retry_after, (int, float)) and not isinstance(retry_after, bool):
            resets = "from " + datetime.fromtimestamp(time.time() + retry_after, timezone.utc).strftime("%Y-%m-%d %H:%M") + " UTC"
        else:
            resets = "when the " + ("day" if period == "daily" else "month") + " resets"
        upgrade_url = body.get("upgradeUrl") or "https://www.uncoil.dev/pricing"
        self._report(UncoilError(code, f"This project reached its {period} plan limit{limit_text}, so new spans are not saved (429).", f"Data is saved again {resets}. To keep recording now, upgrade the plan: {upgrade_url}", 429))
        return True

    @staticmethod
    def _response_body(response: Any, status: int) -> Dict[str, Any]:
        """The JSON body of a 4xx response, or an empty dict when there is none."""
        if response is None or not 400 <= status < 500:
            return {}
        try:
            body = response.json()
        except Exception:
            return {}
        return body if isinstance(body, dict) else {}

    def _check_response(self, status: int, response: Any = None):
        if status < 400:
            return
        body = self._response_body(response, status)
        reason = f": {body['error']}" if isinstance(body.get("error"), str) and body["error"] else ""
        if status == 403 and body.get("code") == "key_paused":
            self._report(UncoilError("key_paused", "This API key was paused after repeated rate-limit errors (403).", "Turn it back on, or make a new key, on the API keys page of your dashboard.", status))
        elif status == 401:
            self._report(UncoilError("bad_key", "Uncoil rejected the API key (401).", "The key is wrong, was revoked, or belongs to another region. Check UNCOIL_API_KEY and UNCOIL_REGION.", status))
        elif status == 402:
            self._report(UncoilError("plan_limit", "Your Uncoil plan's limit has been reached, so new spans are not being recorded (402).", "Check usage on the billing page and upgrade your plan, or wait for the limit to reset.", status))
        elif status == 403:
            self._report(UncoilError("forbidden", f"This API key is not allowed to send data (403{reason}).", "Check that the key belongs to the project you expect and has not been disabled.", status))
        elif status == 429:
            self._report(UncoilError("rate_limited", "This project reached its spans per minute limit (429), so Uncoil is getting the rest more slowly.", "Waiting spans are sent again when the minute is over. To stay under the limit, lower the volume with sample_rate (for example 0.2) or upgrade your plan.", status))
        elif status == 413:
            self._report(UncoilError("payload_too_large", "A span was over the size limit and was not accepted (413).", "Shorten large inputs or outputs, or set capture_content=False to send spans without their content.", status))
        elif status == 404 and not _is_json(response):
            self._report(UncoilError("network", f"{urlsplit(self.host).hostname} answered with a 404 page that is not from Uncoil.", f"Check the host setting. Your app keeps running. {self._outage_fate()}", status))
        elif status >= 500:
            self._report(UncoilError("server_error", f"Uncoil had a problem on its side ({status}).", f"Your app keeps running. {self._outage_fate()}" if _is_outage_status(status) else "Your app is not affected; data from this moment may be missing. Check the status page if it keeps happening.", status))
        else:
            self._report(UncoilError("rejected", f"Uncoil did not accept a span ({status}{reason}).", "Update the SDK to the latest version; if it still happens, contact support.", status))

    def _announce_failed_run(self, run_id: str, step_name: str):
        """Print where a run failed, with a link to it when the project is known. Called by root steps."""
        if not self.failure_links or in_collection():  # the collector may have interrupted a print
            return
        project = (self.project_id or os.environ.get("UNCOIL_PROJECT_ID") or "").strip()
        where = f" -> {self.host}/dashboard/{quote(project, safe='')}/tracing/{quote(run_id, safe='')}" if project else f" (run {run_id})"
        say(f'Uncoil: run failed at step "{step_name}"{where}')

    def _announce_finished_run(self, run_id: str):
        """Print the link to a finished run in an interactive terminal. Off in production, without a project id, and when UNCOIL_RUN_LINKS is 0, false, no or off."""
        project = (self.project_id or os.environ.get("UNCOIL_PROJECT_ID") or "").strip()
        if in_collection() or not self.failure_links or not project or not (sys.stderr and sys.stderr.isatty()):
            return
        if (os.environ.get("UNCOIL_RUN_LINKS") or "").strip().lower() in ("0", "false", "no", "off"):
            return
        say(f"Uncoil: run done -> {self.host}/dashboard/{quote(project, safe='')}/tracing/{quote(run_id, safe='')}")

    def _sampled_out(self, span: Dict[str, Any]) -> bool:
        if self.sample_rate >= 1:
            return False
        # A failed try of orchestrate() is not kept on its own: the call may still succeed, and nothing would say so.
        recoverable = span.get("spanType") == "llm_call" and bool((span.get("metadata") or {}).get("orchestrationError"))
        if self.keep_errors and (span.get("errorType") or span.get("errorMessage")) and not recoverable:
            return False
        return sample_bucket(span.get("runId") or "") >= self.sample_rate

    def _run_fields(self) -> Dict[str, Any]:
        fields = {"sessionId": self.session_id, "endUserId": self.end_user_id, "environment": self.environment, "release": self.release, "deploymentId": self.deployment_id, "tags": self.tags}
        return {key: value for key, value in fields.items() if value}

    def _sends_with(self, other: "UncoilClient") -> bool:
        """Whether both clients send to the same project. A client that sends nothing never matches."""
        return bool(self.api_key) and (self.api_key, self.host) == (other.api_key, other.host) and (not self.project_id or not other.project_id or self.project_id == other.project_id)

    def _log(self, message: str):
        if self.debug: say(f"Uncoil debug: {message}")

    def _send_span(self, span: Dict[str, Any]):
        """Hand the span to the background sender so tracing never waits on the network."""
        if sys.is_finalizing():
            return  # Python is shutting down and starts no more threads
        if in_collection() or get_ident() in self._inside:
            # The garbage collector or a signal handler may have interrupted this very thread while it held one of the locks below, so
            # another thread takes over. This is the plain start, because `Thread.start()` waits for a lock too.
            self._set_aside.append(span)
            # With gevent put in after this import, a thread started here could not start a sender that runs.
            if not self._aside_thread and _thread.start_new_thread is start_new_thread:
                self._aside_thread = True
                try:
                    start_new_thread(self._send_set_aside, ())
                except Exception:
                    self._aside_thread = False  # it goes out with the next span, at a flush or at the end of the program
            return
        self._queue_span(span)
        if self._set_aside: self._send_set_aside()

    def _send_set_aside(self) -> None:
        me = get_ident()
        if me in self._inside:
            return  # a signal handler; the code it stopped goes on with this
        self._aside_thread = False
        while self._set_aside:
            problem = None
            self._inside.append(me)
            try:
                self._moving.append(None)
                problem = self._put_in_queue(self._set_aside.popleft())
            except IndexError:
                pass  # another thread took it
            finally:
                self._moving.pop()
                self._inside.remove(me)
                with self._sent_lock:
                    self._all_sent.notify_all()
            if problem: self._report(problem)

    def _queue_span(self, span: Dict[str, Any]) -> None:
        problem = self._put_in_queue(span)
        if problem: self._report(problem)

    def _spool_hint(self) -> str:
        """How to keep unsent spans, unless the app has decided about that itself."""
        return " To keep unsent spans on this machine and send them at the next start, set UNCOIL_SPOOL=on. The files can hold prompts and answers." if self._can_turn_on_spool else ""

    def _unsent_fate(self, which: str) -> str:
        """What happens to spans that could not be sent."""
        if self._spool and self._spool.keeps_spans:
            return f"{which} are kept on disk and sent at the next start."
        return f"{which} are dropped.{self._spool_hint()}"

    def _outage_fate(self) -> str:
        return f"Uncoil is tried again for up to {self.MAX_OUTAGE_WAIT_SECONDS / 60:g} minutes; {self._unsent_fate('spans not sent by then, or before the program ends,')}"

    def _put_in_queue(self, span: Dict[str, Any]) -> "Optional[UncoilError]":
        """Returns what went wrong, for the caller to report: `on_error` is the app's own code, which may flush or wait."""
        me = get_ident()
        self._inside.append(me)
        try:
            return self._put(span)
        finally:
            self._inside.remove(me)

    def _put(self, span: Dict[str, Any]) -> "Optional[UncoilError]":
        if self._spool and isinstance(span.get("spanId"), str):
            try:
                self._spool.write(span["spanId"], json.dumps(span, default=str))
            except Exception as error:
                if raised_by_signal(error): raise
        key = _signals.scope(self.host, self.project_id, self.api_key, span.get("runId"))
        ends_run = not span.get("parentSpanId") and span.get("spanType") in ("run_end", "error")
        ticket = _signals.register(key, span.get("spanId"), ends_run)
        startup_failed = counted = queued = False
        size = _text_size(span)
        try:
            with self._sender_lock:
                self._senders = {sender for sender in self._senders if sender.is_alive()}
                busy = len(self._senders)
                if busy == 0 or (busy < self.MAX_SENDERS and self._queue.qsize() >= busy * self.SPANS_PER_SENDER):
                    try:
                        sender = threading.Thread(target=self._send_queued, name="uncoil-sender", daemon=True)
                        sender.start()
                    except Exception as error:
                        if raised_by_signal(error): raise
                        startup_failed = busy == 0
                    else:
                        self._senders.add(sender)
                if not startup_failed:
                    with self._sent_lock:
                        waiting = self._queue.qsize() + len(self._held)
                        # A few large steps, such as parallel ones with images, are gone in a moment when Uncoil answers.
                        too_much = (waiting >= self.MIN_LIMITED_SPANS or self._failing_since is not None) and self._unsent_chars + size > self.MAX_WAITING_CHARS + (self.MAX_EXTRA_RUN_END_CHARS if ends_run else 0)
                        if too_much or waiting >= self.MAX_QUEUED_SPANS + (self.MAX_EXTRA_RUN_ENDS if ends_run else 0):
                            self._dropped += 1
                        else:
                            self._unsent += 1
                            self._unsent_chars += size
                            counted = True
                    if counted:
                        item = _Waiting(span, key, ticket, size)
                        queued = True  # set first: once the call below is made, the span is in the queue, also when a signal handler raises there
                        self._queue.put(item)
                        self._queued += 1
                        return None
        finally:
            if not queued:  # also when a signal handler of the app raised in the middle of this
                if counted: self._span_done(size)
                _signals.settle(key, ticket, False)
        if startup_failed:
            return UncoilError("sender_failed", "Could not start the Uncoil sender.", "Check the process thread limits. This span was not sent.")
        self._log(f"dropped span {span.get('toolName') or span.get('spanType')!r}: {waiting} spans already waiting")
        return UncoilError("queue_full", f"{waiting} spans are still waiting to be sent to Uncoil.", f"Uncoil is slow or unreachable, or your app recorded very many steps in a short time. Your app keeps running. For now, {self._unsent_fate('new spans')}")

    def _take_held(self) -> Optional[_Waiting]:
        with self._sent_lock:
            now = time.monotonic()
            for item in self._held:
                if item.not_before <= now:
                    self._held.remove(item)
                    return item
        return None

    def _next_waiting(self) -> _Waiting:
        """New spans and those for another try take turns, so a few that always fail do not take every try. Raises queue.Empty after a while."""
        self._held_turn = not self._held_turn
        item = self._take_held() if self._held_turn else None
        if item is None:
            try:
                item = self._queue.get_nowait()
            except queue.Empty:
                item = self._take_held()
        # A held span can come due while this waits, so with some of them the wait is short.
        return item or self._queue.get(timeout=0.25 if self._held else self.SENDER_IDLE_SECONDS)

    def _send_queued(self):
        _own_work.set(True)
        # A sender stops after a few idle seconds, so clients that are no longer used do not keep a thread.
        while True:
            try:
                item = self._next_waiting()
            except queue.Empty:
                self._send_set_aside()
                with self._sender_lock:
                    if self._queue.empty() and not self._held:
                        self._senders.discard(threading.current_thread())
                        return
                continue
            accepted = False
            try:
                answer = self._send_until_answered(item)
                if answer is _UNREACHABLE:
                    with self._sent_lock:
                        self._held.append(item)
                        self._all_sent.notify_all()  # a flush may not want to wait for the next try
                    continue
                accepted = answer is True
            except BaseException:
                pass  # a failure while reporting (for example a closed stdout) or an exit request must not stop the sender and strand queued spans
            _signals.settle(item.key, item.ticket, accepted)
            # One at a time, so exactly one sender sees that it finished the last span.
            with self._finish_lock:
                self._accepted += accepted
                try:
                    if self._spool and self._unsent <= 1:
                        self._spool.compact()
                finally:
                    tell_dropped = self._dropped > 0 and self._unsent <= 1
                    if not tell_dropped: self._span_done(item.size)
            if tell_dropped:
                try:
                    self._report_dropped()
                finally:
                    self._span_done(item.size)

    def _send_until_answered(self, item: _Waiting) -> Any:
        """Send a span, again while Uncoil gets spans too fast. ``_UNREACHABLE`` when it is kept for a later try, False when it was refused or given up on."""
        if item.queued_at < self._too_old_before:
            return False
        answer = self._post_span(item.span)  # waits out a pause first
        while answer is _SEND_AGAIN:
            item.refusals += 1
            if item.refusals > self.MAX_RATE_LIMIT_RETRIES:
                return False
            answer = self._post_span(item.span)
        if answer is not _UNREACHABLE:
            return answer
        now, accepted = time.monotonic(), self._accepted
        if item.accepted_at_failure is not None and accepted > item.accepted_at_failure:
            item.failures_while_up += 1
        item.accepted_at_failure = accepted
        if not self._outage_tries:  # others get through, so only this span is held back
            item.not_before = now + min(self.FIRST_OUTAGE_PAUSE_SECONDS * 2 ** min(item.failures, 10), self.MAX_OUTAGE_PAUSE_SECONDS)
            item.failures += 1
        oldest = now - self.MAX_OUTAGE_WAIT_SECONDS
        if item.queued_at < oldest:
            self._too_old_before = oldest
            self._report(UncoilError("outage", f"Uncoil could not be reached for {self.MAX_OUTAGE_WAIT_SECONDS / 60:g} minutes.", f"Your app keeps running, and new spans are still tried. {self._unsent_fate('Older ones')}"))
            return False
        return _UNREACHABLE if item.failures_while_up < self.MAX_FAILURES_WHILE_UP else False

    def _pause_for_outage(self, span: Dict[str, Any], accepted_at_start: int, may_be_the_span: bool, retry_after: float = 0.0) -> None:
        """Uncoil could not be reached: hold all sends back for a while, longer each time. Requests that failed together count once."""
        with self._gate_lock:
            now = time.monotonic()
            if self._failing_since is None:
                self._failing_since = now
            another = self._last_failed not in (None, id(span))
            self._last_failed = id(span)
            # When others got through meanwhile, or none but this one failed yet, it may be about this span, so only that one is held back.
            if now < self._paused_until or self._accepted > accepted_at_start or (may_be_the_span and not another and not self._outage_tries):
                return
            pause = min(self.FIRST_OUTAGE_PAUSE_SECONDS * 2 ** min(self._outage_tries, 10), self.MAX_OUTAGE_PAUSE_SECONDS)
            self._outage_tries += 1
            # The random part keeps many apps from coming back at the same moment.
            self._paused_until = now + max(pause * (1 + random.random() / 4), retry_after)

    def _end_outage_pause(self, answered: bool = False) -> None:
        if not answered:
            with self._sent_lock:
                for item in self._held:
                    item.not_before = 0.0
        with self._gate_lock:
            if self._outage_tries:
                self._paused_until = 0.0
                if answered:
                    self._outage_tries = 0
                self._gate.notify_all()

    def _span_done(self, size: int) -> None:
        with self._sent_lock:
            self._unsent -= 1
            self._unsent_chars -= size
            if self._unsent <= 0:
                self._all_sent.notify_all()

    def _report_dropped(self) -> None:
        """The warning about a full queue comes at the first span that is dropped. How many it were is known once the queue is empty.
        Said once."""
        dropped, self._dropped = self._dropped, 0
        if self._told_dropped: return
        self._told_dropped = True
        self._warned.discard("queue_full")
        kept = self._spool is not None and self._spool.keeps_spans
        self._report(UncoilError("queue_full", f"{dropped} {'span was' if dropped == 1 else 'spans were'} not sent, because too many were waiting.", "They are kept on disk and sent at the next start." if kept else "To record fewer runs, lower sample_rate."))

    def _report_unsent(self) -> None:
        """Say how many spans were still waiting when the program ended."""
        unsent = self._unsent
        if not unsent:
            return
        kept = self._spool is not None and self._spool.keeps_spans
        fate = "They are saved on this machine and are sent the next time a program here uses the same API key." if kept else f"They are lost.{self._spool_hint()}"
        error = UncoilError("unsent_at_exit", f"The program ended before {unsent} {'span was' if unsent == 1 else 'spans were'} sent.", f"{fate} Call uncoil.flush(timeout=None) at the end of the script to wait for all of them.")
        self._warned.discard(error.code)
        self._report(error)

    def sent_marker(self) -> Callable[[], bool]:
        """Return a check that tells whether every span waiting right now has been sent, or given up on."""
        waiting = self._queued
        return lambda: self._queued - self._unsent >= waiting

    def _held_until(self, moment: float, waits_for_next_try: bool = True) -> bool:
        """True when nothing can be sent before ``moment``: Uncoil asked for a pause or is unreachable, and no request is under way.
        While it is unreachable also for a caller that does not want to wait for the next try, and after a minute for everyone,
        so ``flush(timeout=None)`` does not hang on a blocked network."""
        now = time.monotonic()
        if self._posting:
            return False
        if self._paused_until > now and not self._outage_tries:
            return self._paused_until > moment
        next_try = self._paused_until
        if next_try <= now:
            if not self._held or len(self._held) < self._unsent:
                return False  # some are on their way
            next_try = min((item.not_before for item in list(self._held)), default=0.0)
            if next_try <= now:
                return False
        if not waits_for_next_try or now - (self._failing_since or now) > self.OUTAGE_FLUSH_WAIT_SECONDS:
            return True
        return next_try > moment

    def flush(self, timeout: Optional[float] = 10) -> bool:
        """Wait for send attempts and spool cleanup. Returns False on timeout, or at once when Uncoil asked for a pause that is
        longer than ``timeout``; ``None`` waits until every span was sent or given up on. While Uncoil is unreachable, only a timeout over
        10 seconds waits for the next try, for up to a minute."""
        note_flush(self)
        if in_collection():
            return False  # the interrupted code may hold a lock that sending needs, so the spans go out right after
        deadline = time.monotonic() + (math.inf if timeout is None else timeout)
        # In an outage a flush of up to the usual 10 seconds waits for the tries under way, not for the next one, so a web request that flushes stays quick.
        waits_for_next_try = timeout is None or timeout > 10
        inside = get_ident() in self._inside
        if inside:  # a signal handler stopped this thread while it held what sending needs, so there is not much to wait for
            deadline = min(deadline, time.monotonic() + 2)
        self._send_set_aside()
        with self._sent_lock:
            while self._unsent > 0 or self._moving:
                remaining = deadline - time.monotonic()
                if remaining <= 0 or self._held_until(deadline, waits_for_next_try):
                    return False
                self._all_sent.wait(min(remaining, 0.25))
        with self._signal_lock:
            signals = list(self._signals)
        for signal in signals:
            try:
                signal.result(timeout=min(max(0.0, deadline - time.monotonic()), threading.TIMEOUT_MAX))
            except FuturesTimeout:
                return False
        return not (inside and self._set_aside)

    def _post_span(self, span: Dict[str, Any]) -> Any:
        """Send one span from a background sender; a 502, 503 or 504 is retried once after Retry-After (default 1s, at most 5s).
        Returns whether Uncoil took it, ``_SEND_AGAIN`` when Uncoil is getting spans too fast, or ``_UNREACHABLE``."""
        while True:
            wait = self._paused_until - time.monotonic()
            if wait > 0 and self._outage_tries:
                with self._gate_lock:
                    self._gate.wait(wait)  # ends early when Uncoil answers again or the program ends
                continue
            if wait > 0:
                time.sleep(wait)  # runs on a sender thread, so the app is never held up
            if time.monotonic() < self._plan_used_up_until:
                return False  # Uncoil refuses every span until the plan resets; with ``spool`` on this one stays on disk for a later start
            if self._start_request():
                break
        accepted_at_start = self._accepted
        try:
            headers = {
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": "application/json"
            }
            for attempt in range(2):
                response: Any
                if self._http:
                    response = self._http.post(self.ingest_url, headers=headers, json=span)
                else:
                    response = _requests_fallback.post(self.ingest_url, headers=headers, json=span, timeout=INGEST_TIMEOUT_SECONDS)
                status = getattr(response, "status_code", 200)
                self._log(f"ingest responded with status {status}")
                # Uncoil answers in JSON. A 404 page comes from a proxy, a hosting platform or a wrong address, so it says nothing about the span.
                outage = _is_outage_status(status) or status == 404 and not _is_json(response)
                if outage and attempt == 0 and not self._outage_tries:
                    time.sleep(_retry_after_seconds(response))
                    continue
                break
            # An answer other than an outage, a 5xx, 408 or 429 is final, so the span leaves the disk copy; those are tried again on the next start.
            if self._spool and not outage and status < 500 and status not in (408, 429):
                self._spool.done(span.get("spanId", ""))
            if outage:
                self._pause_for_outage(span, accepted_at_start, True, _retry_after_seconds(response))
                self._check_response(status, response)
                return _UNREACHABLE
            if self._outage_tries:
                self._end_outage_pause(answered=True)
            self._failing_since = self._last_failed = None
            if status == 429:
                if self._report_plan_limit(response):
                    self._plan_used_up_until = time.monotonic() + _retry_after_seconds(response, 3600.0)
                    return False
                # Repeated 429s pause the key, so every sender holds back until Retry-After has passed. The limit is per minute.
                with self._gate_lock:
                    # With no wait at all, every try of a span can be over before Uncoil takes spans again.
                    self._paused_until = time.monotonic() + max(1.0, _retry_after_seconds(response, 60.0))
                    if _has_small_limit(response):
                        self._max_open, self._taken_since_growth = 1, 0
            elif self._max_open < self.MAX_SENDERS and 200 <= status < 300:
                with self._gate_lock:
                    self._taken_since_growth += 1
                    if self._taken_since_growth >= SPANS_TAKEN_PER_EXTRA_REQUEST:
                        self._max_open, self._taken_since_growth = self._max_open + 1, 0
            self._check_response(status, response)
            return _SEND_AGAIN if status == 429 else 200 <= status < 300
        except Exception as e:
            unreachable = _is_connection_error(e)
            if unreachable:
                self._pause_for_outage(span, accepted_at_start, _is_timeout(e))
            fate = self._outage_fate() if unreachable else self._unsent_fate("These spans")
            self._report(UncoilError("network", f"Could not reach Uncoil ({e}).", f"Check your internet connection and the host setting. Your app keeps running. {fate}"))
            return _UNREACHABLE if unreachable else False
        finally:
            with self._gate_lock:
                self._posting -= 1
                self._gate.notify_all()

    def _start_request(self) -> bool:
        """Wait in line until one more request may be open, and count it. False when Uncoil asked for a pause meanwhile."""
        me = object()
        with self._gate_lock:
            self._line.append(me)
            try:
                waited = False
                while self._line[0] is not me or self._posting >= self._max_open:
                    waited = True
                    self._gate.wait()
                if waited and time.monotonic() < max(self._paused_until, self._plan_used_up_until):
                    return False
                self._posting += 1
                return True
            finally:
                self._line.remove(me)
                self._gate.notify_all()

    def _clean_numbers(self, span: Dict[str, Any]):
        """Clamp a negative or non-finite latencyMs to 0 and drop other negative or non-finite numbers (costUsd, token counts, timings), which the server would reject."""
        def bad(value: Any) -> bool:
            return isinstance(value, (int, float)) and not isinstance(value, bool) and not (math.isfinite(value) and value >= 0)
        found = False
        if bad(span.get("latencyMs")):
            span["latencyMs"] = 0
            found = True
        if bad(span.get("costUsd")):
            del span["costUsd"]
            # Ingest shows such a step as "cost unknown" instead of $0.
            span["metadata"] = {**(span.get("metadata") or {}), "costUnknown": True}
            found = True
        for key in ("inputTokens", "outputTokens", "ttftMs", "retryCount", "streamSequence", "timeoutMs"):
            if bad(span.get(key)):
                del span[key]
                found = True
        if found:
            self._report(UncoilError("bad_number", "A span had a negative or non-finite number in latencyMs, costUsd, a token count or a timing field.", "latencyMs was set to 0 and the other bad values were omitted. Check the clock and cost calculation that produced the value."))

    def _mask(self, value: Any, cleaned: bool = False, limit: int = MAX_PAYLOAD_CHARS) -> str:
        """Text cleaned of secrets, passed through the caller's own redaction and then cut to size, so no half of a secret is left at
        a cut. ``cleaned`` text only gets the redaction."""
        saved = cleaned and isinstance(value, str)

        def clean(text: str) -> str:
            text = text if saved else _redact(text)
            masked: Any = self._redactor(text) if self._redactor and text else text
            if not isinstance(masked, str):
                raise TypeError("redact did not return a string")
            return masked

        if saved: return clean(value)
        # The rules of the user get the whole text, because nobody knows what a cut would take from them.
        return cut_text(clean(_as_text(value)), limit) if self._own_rules else clean_and_cut(_as_text(value), limit, clean)

    def _report_redact_failed(self, error: Exception, what: str):
        self._report(UncoilError("redact_failed", f"The redact function raised {error.__class__.__name__}, so this {what} was sent without its content.", "Fix the function passed as redact={'fn': ...}; it must accept a string and return a string."))

    # Read at every step and not once, so that init(capture_content=False) also reaches the clients that exist already.
    @property
    def capture_content(self) -> bool:
        return self._capture_content and not content_off_for_app()

    @capture_content.setter
    def capture_content(self, value: bool) -> None:
        self._capture_content = value

    @property
    def capture_all_text(self) -> bool:
        return self.capture_content and self._capture_all_text

    @capture_all_text.setter
    def capture_all_text(self, value: bool) -> None:
        self._capture_all_text = value

    def _allowed(self, span: Dict[str, Any], saved: bool = False) -> Dict[str, Any]:
        """The step as the settings in force allow it to be sent. New steps go through here, and so do ``saved`` ones, which an
        earlier run left on disk: that run may have had other settings. Their text was cleaned and cut to size then."""
        if not self.capture_content:
            return strip_span_content(span)

        def mask(value: Any) -> str:
            return self._mask(value, saved)

        allowed = dict(span)
        try:
            if allowed.get("attachments") and not self.capture_images:
                allowed["attachments"] = without_image_data(allowed["attachments"])
            if "input" in allowed:
                allowed["input"], images = extract_images(within_budget(allowed["input"]), keep=self.capture_images)
                if images:
                    allowed["attachments"] = [*(allowed.get("attachments") or []), *images]
            calls = (allowed.get("metadata") or {}).get("toolCalls")
            if calls:
                # The arguments of a tool call are model-written content, like the output. A long list was saved as one text.
                allowed["metadata"] = {**allowed["metadata"], "toolCalls": [{**call, "arguments": mask(call["arguments"])} if isinstance(call, dict) and call.get("arguments") else call for call in calls] if isinstance(calls, (list, tuple)) else mask(calls)}
            for key in ("input", "output", "errorMessage", "stackTrace"):
                if key in allowed and not (key == "stackTrace" and allowed[key] is None):
                    allowed[key] = mask(allowed[key]) if key != "stackTrace" else self._mask(allowed[key], saved, sys.maxsize)
            if allowed.get("stackTrace"):
                # Cut after redaction, so a secret at the edge is not split into something no rule matches.
                allowed["stackTrace"] = allowed["stackTrace"][:MAX_STACK_TRACE_CHARS]
            return allowed
        except Exception as error:
            if raised_by_signal(error): raise
            # A failing redaction hook must not break the caller's agent or let unredacted text through.
            self._report_redact_failed(error, "span")
            return strip_span_content(span)

    def _ingest_alone(self, span: Dict[str, Any]):
        # The pieces of one stream share their step id, so that id keeps them in one run. The final piece closes it.
        stream_id = span.get("spanId") if span.get("isStreamChunk") else None
        run_id = stream_id or str(uuid.uuid4())
        # This step ends its run itself.
        if not stream_id and not span.get("parentSpanId") and span.get("spanType") in ("run_end", "error"):
            return self.ingest(**{**span, "runId": run_id})
        root_id = span.get("parentSpanId") or (f"root-{stream_id}"[:200] if stream_id else str(uuid.uuid4()))
        name = span.get("traceName") or span.get("toolName") or span.get("modelId") or span.get("spanType")
        own = {**span, "runId": run_id, "traceName": name}
        self.ingest(**{**own, "parentSpanId": root_id})
        if stream_id and not span.get("streamFinal"):
            return
        self._end_alone(own, root_id)

    def _end_alone(self, span: Dict[str, Any], root_id: str):
        """Send the root that ends the run of a step recorded outside any run."""
        own = {key: value for key, value in span.items() if key not in ("parentSpanId", "promptVersionId", "isStreamChunk", "streamSequence", "streamFinal")}
        failed = span.get("errorType") or span.get("errorMessage")
        self.ingest(**{**own, "spanId": root_id, "spanType": "error" if failed else "run_end", "toolName": span["traceName"], "costUsd": 0, "inputTokens": 0, "outputTokens": 0, "metadata": {"implicitRoot": True}})

    def ingest(self, **kwargs):
        """Send one step. Outside any run, and without a ``runId``, it becomes a run of its own that is closed right away,
        like a wrapped provider call. Otherwise all such steps would pile up in one run that never ends."""
        if not self.api_key or _is_own_work():
            return
        try:
            self._ingest(kwargs)
        except Exception as error:
            if raised_by_signal(error): raise
            self._report(UncoilError("span_failed", f"A span could not be recorded ({type(error).__name__}).", "Your app is not affected. Check the values given to this step: reading one of them failed."))

    def _ingest(self, kwargs: Dict[str, Any]) -> None:
        if not kwargs.get("runId") and current_run_id() == "unknown":
            return self._ingest_alone(kwargs)
        span = {
            "spanId": str(uuid.uuid4()),
            "createdAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "metadata": {},
            **kwargs
        }
        # Only an object can be metadata; the server refuses anything else.
        given = span.get("metadata")
        span["metadata"] = {**(self.metadata or {}), **(given if isinstance(given, collections.abc.Mapping) else {})}
        self._clean_numbers(span)
        if not span.get("runId"):
            span["runId"] = current_run_id()
        span.setdefault("traceName", _current_trace_name())
        parent = current_span_id()
        if "parentSpanId" not in span and parent and parent != span["spanId"]:
            span["parentSpanId"] = parent
        span = self._allowed(span)
        span["metadata"] = _cap_metadata(span["metadata"])
        for key, value in _trace_fields.get().items():
            span.setdefault(key, value)
        span.setdefault("release", self.release or os.environ.get("UNCOIL_RELEASE"))
        span.setdefault("environment", self.environment or os.environ.get("UNCOIL_ENVIRONMENT"))
        span.setdefault("deploymentId", self.deployment_id)
        span.setdefault("sessionId", self.session_id)
        span.setdefault("endUserId", self.end_user_id)
        span.setdefault("tags", self.tags)
        span["tags"] = self._limit_tags(span["tags"])
        # Optional unset fields must be omitted: ingestion rejects JSON null for strings.
        span = {key: value for key, value in span.items() if value is not None}
        # Inside a nested agent the run was started by another client, whose sampling holds for the whole run.
        agent = _current_agent.get()
        sampler = agent.client if agent and agent.nested and span["runId"] == current_run_id() and isinstance(agent.client, UncoilClient) else self
        if not rerun_running() and sampler._sampled_out(span):
            self._log(f"dropped span {span.get('toolName') or span.get('spanType')!r}: run not kept by sampling (sample_rate {self.sample_rate})")
            return
        self._log(f"sending span {span.get('toolName') or span.get('spanType')!r} to {self.ingest_url}")
        if self._notes_runs and isinstance(span.get("runId"), str):
            remember_run(span["runId"])
        note_for_rerun(span)
        self._send_span(span)

    def guard_halt(self, run_id: str, agent: Optional[str] = None) -> Dict[str, Any]:
        """Whether the Spend Guard kill switch is on for this run, looked up run, then agent, then project.
        Raises when the answer cannot be read, so a guarded run stops rather than running unchecked."""
        if not self.enabled:
            return {"halted": False}
        if self._setup_error:
            raise self._setup_error
        if not self.api_key:
            raise UncoilError("missing_key", "The kill switch needs an Uncoil API key.", "Set UNCOIL_API_KEY, or turn remote_kill_switch off.")
        params = {"runId": run_id, **({"agent": agent} if agent else {})}
        response: Any = _within(HALT_CHECK_TIMEOUT_SECONDS, lambda: (self._http or _requests_fallback).get(f"{self.host}/api/guard/halts", headers={"Authorization": f"Bearer {self.api_key}"}, params=params, timeout=HALT_CHECK_TIMEOUT_SECONDS))
        status = response.status_code
        if status >= 400:
            raise UncoilError("kill_switch_failed", f"The kill switch check failed ({status}).", "Check the API key and host.", status)
        body = response.json()
        if not isinstance(body, dict) or not isinstance(body.get("halted"), bool):
            raise UncoilError("kill_switch_failed", "The kill switch answer was not readable.", "Check the host setting.")
        cap = body.get("maxCostUsd")
        return {"halted": body["halted"], "scope": body.get("scope"), "reason": body["reason"] if isinstance(body.get("reason"), str) else None,
                "max_cost_usd": cap if isinstance(cap, (int, float)) and not isinstance(cap, bool) else None}

    def get_prompt(self, name: str, environment: str = "production", cache_ttl_seconds: float = 60, fallback: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        """Resolve a deployed prompt, using a short-lived cache and stale/fallback recovery."""
        key = f"{name}:{environment}"
        now = time.time()
        cached = self._prompt_cache.get(key)
        if cached and cached["expires_at"] > now:
            return cached["value"]
        try:
            if self._setup_error:
                raise self._setup_error
            if not self.api_key:
                raise UncoilError("missing_key", "Prompts are read from Uncoil, which needs an API key.", "Set UNCOIL_API_KEY, or pass a fallback.")
            response: Any = _within(PROMPT_TIMEOUT_SECONDS, lambda: (self._http or _requests_fallback).get(f"{self.host}/api/prompts/{quote(name, safe='')}", headers={"Authorization": f"Bearer {self.api_key}"}, params={"environment": environment}, timeout=PROMPT_TIMEOUT_SECONDS))
            if response.status_code >= 400:
                status = response.status_code
                where = f"{name!r} with the label {environment!r}"
                if status == 404:
                    raise UncoilError("prompt_not_found", f"Prompt {name!r} has no version deployed to {environment!r} (404).", f"Check that a prompt named {name!r} with the label {environment!r} exists on the Prompts page.", status)
                raise UncoilError("prompt_failed", f"Prompt resolution failed ({status}): {response.text[:300]}.", f"Try again shortly; if it keeps happening, check that a prompt named {where} exists and check the status page.", status)
            value = response.json()
            version = value.get("version") if isinstance(value, dict) else None
            if not isinstance(version, dict) or not isinstance(version.get("content"), str):
                raise UncoilError("prompt_failed", f"The answer for prompt {name!r} holds no prompt.", "Check the host setting, or try again in a moment.", response.status_code)
            self._prompt_cache[key] = {"value": value, "expires_at": now + cache_ttl_seconds}
            return value
        except Exception:
            if cached:
                return cached["value"]
            if fallback is not None:
                return fallback
            raise

    def _allowed_feedback(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """The feedback or score as the settings in force allow it to be sent."""
        if not self.capture_content:
            return strip_feedback_content(payload)
        try:
            return mask_feedback_content(payload, self._mask)
        except Exception as error:
            self._report_redact_failed(error, "feedback")
            return strip_feedback_content(payload)

    def _send_feedback(self, payload: Dict[str, Any]):
        if not self.api_key or _is_own_work():
            return
        if not self.project_id:
            say("Uncoil Warning: project_id is required for feedback and score helpers. Pass project_id= to UncoilClient; the id is in the dashboard URL and in project settings.")
            return
        value = payload.get("value")
        if isinstance(value, float) and not math.isfinite(value):
            self._report(UncoilError("bad_score_value", f"The value {value!r} is not a valid number, so this feedback or score was not sent.", "Pass a finite number, a boolean or a string."))
            return
        payload = self._allowed_feedback(payload)
        signal = "score" if "name" in payload else "feedback"
        body = {k: v for k, v in payload.items() if v is not None}
        key = _signals.scope(self.host, self.project_id, self.api_key, payload.get("traceId"))
        deps = _signals.dependencies(key, payload.get("spanId"))
        def send(accepted):
            if accepted:
                self._post_feedback(signal, body)
            else:
                self._report(UncoilError(f"{signal}_failed", f"Could not record {signal} because its trace or span was not accepted.", "Check the ingest errors for this run."), force=True)
        if not deps and signal != "score":
            send(True)
            return
        score_key = (key, payload.get("spanId"), payload.get("name")) if signal == "score" else None
        with self._signal_lock:
            # Reserve work before exposing it to flush.
            reservation: "Future[None]" = Future()
            self._signals.add(reservation)
        def finished(failed):
            with self._signal_lock:
                self._signals.discard(reservation)
                reservation.set_result(None)
            if failed:
                self._report(UncoilError(f"{signal}_failed", f"Could not record {signal}.", "Check the evaluation signal queue and connection."), force=True)

        try:
            work = _signals.submit(score_key, deps, send)
        except Exception:
            finished(True)
            return

        def completed(work):
            try:
                failed = work.exception() is not None
            except Exception:
                failed = True
            finished(failed)
        work.add_done_callback(completed)

    def _post_feedback(self, signal, body):
        try:
            headers = {"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"}
            transport = self._http or _requests_fallback
            response = _not_recorded(lambda: transport.post(f"{self.host}/api/feedback", headers=headers, json={"projectId": self.project_id, **body}, timeout=5))
        except Exception as exc:
            self._report(UncoilError(f"{signal}_failed", f"Failed to record evaluation signal: {type(exc).__name__}.", "Check your connection and host."))
            return
        status = getattr(response, "status_code", None)
        if isinstance(status, int) and not 200 <= status < 300:
            self._report(UncoilError(f"{signal}_failed", f"Uncoil rejected the {signal} (HTTP {status}).", "Check the key, project and submitted fields.", status))

    def feedback(self, trace_id: str, value: Union[bool, float, int, str], kind: Optional[str] = None, span_id: Optional[str] = None, reason: Optional[str] = None, comment: Optional[str] = None, end_user_id: Optional[str] = None, dedupe_key: Optional[str] = None):
        inferred_kind = kind or ("star" if isinstance(value, (int, float)) and not isinstance(value, bool) else "thumb" if isinstance(value, bool) else "text")
        self._send_feedback({"traceId": trace_id, "spanId": span_id, "kind": inferred_kind, "value": value, "reason": reason, "comment": comment, "endUserId": end_user_id, "dedupeKey": dedupe_key})

    def score(self, trace_id: str, name: str, value: Union[bool, float, int, str], data_type: Optional[str] = None, span_id: Optional[str] = None, comment: Optional[str] = None):
        if data_type is None:
            data_type = "boolean" if isinstance(value, bool) else "numeric" if isinstance(value, (int, float)) else "text"
        self._send_feedback({"traceId": trace_id, "spanId": span_id, "kind": "text", "name": name, "value": value, "dataType": data_type, "comment": comment})

    @staticmethod
    def _cost_periods(run_id: str, end_user_id: Optional[str]) -> Dict[str, str]:
        """The shared cost counters one call belongs to. Same keys as the server, checked in the same order."""
        today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        user = {"maxCostPerUserPerDay": f"user:{end_user_id}:day:{today}"} if end_user_id else {}
        return {**user, "maxCostPerRun": f"run:{run_id}", "maxCostPerDay": f"day:{today}"}

    def _check_caps(self, limits: Dict[str, float], run_id: str, end_user_id: Optional[str]) -> Dict[str, Any]:
        """Ask whether a cap is already reached, and add nothing. What this client itself has spent is checked first
        against the caps in the policy, so they still stop it when Uncoil cannot be reached or an answer is lost."""
        for reason, period in self._cost_periods(run_id, end_user_id).items():
            with self._own_spend_lock:
                spent = self._own_spend.get(period, 0.0)
            if reason in limits and spent >= limits[reason] - ROUNDING_USD:
                return {"allowed": False, "reason": reason, "currentCost": spent, "ceiling": limits[reason]}
        # Current servers read the counters and ignore the amount. Older ones add it and only refuse what goes past the cap,
        # so a zero would still pass there once the cap is reached.
        return self._post_cost("check", run_id, ROUNDING_USD, end_user_id, limits)

    def _record_cost(self, run_id: str, cost_usd: float, end_user_id: Optional[str]) -> None:
        """Add what a finished call cost to this client's own totals and to the counters every server shares."""
        with self._own_spend_lock:
            for period in self._cost_periods(run_id, end_user_id).values():
                # Re-adding keeps the periods in use at the end, away from the eviction below.
                self._own_spend[period] = self._own_spend.pop(period, 0.0) + cost_usd
                if len(self._own_spend) > MAX_OWN_SPEND_PERIODS:
                    del self._own_spend[next(iter(self._own_spend))]
        decision = self._post_cost("record", run_id, cost_usd, end_user_id)
        if decision.get("allowed") is False:
            # Only older servers refuse a record: they leave out the call that goes past the project's cap. Filling the
            # counter up to that cap makes the next check stop, on every server that shares it.
            # They add to the user, run and day counters in that order and stop at the first refusal, so the ones before it
            # already have the full cost and are left out here.
            left = float(decision.get("ceiling") or 0) - float(decision.get("currentCost") or 0) - ROUNDING_USD / 2
            reason = decision.get("reason")
            if left > 0:
                self._post_cost("record", str(uuid.uuid4()) if reason == "maxCostPerDay" else run_id, left, end_user_id if reason == "maxCostPerUserPerDay" else None)

    def _post_cost(self, phase: str, run_id: str, increment_usd: float, end_user_id: Optional[str], limits: Optional[Dict[str, float]] = None) -> Dict[str, Any]:
        self._last_fail_open = False
        # Without a key nothing is recorded, so there is no server to ask and no request is made.
        if not self.api_key:
            return {"allowed": True, "reason": "no_api_key"}
        body: Dict[str, Any] = {"phase": phase, "runId": run_id, "incrementUsd": increment_usd, **(limits or {})}
        if end_user_id:
            body["endUserId"] = end_user_id
        try:
            resp: Any = _within(COST_CHECK_TIMEOUT_SECONDS, lambda: (self._http or _requests_fallback).post(
                self.check_cost_url,
                headers={"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"},
                json=body,
                timeout=COST_CHECK_TIMEOUT_SECONDS,
            ))
            if resp.status_code == 200:
                return resp.json()
            failure = f"HTTP {resp.status_code}"
        except Exception as error:
            failure = str(error) or type(error).__name__
        self._last_fail_open = True
        # Two codes, because each is reported once: an early failed check must not hide a cost that is lost later.
        if phase == "record":
            self._report(UncoilError("cost_record_failed", f"Uncoil could not count what a model call cost ({failure}), so the spend your servers share may be too low.", "This process still counts it toward the caps in your policy, but other servers can go past a cap by the missing amount. This is said once, even if more costs are lost."))
        else:
            self._report(UncoilError("cost_check_failed", f"Uncoil could not check spend ({failure}), so model calls go ahead.", "Until it answers again, only what this process has spent counts toward the caps in your policy."))
        return {"allowed": True, "reason": "check_failed"}

    def _cost_cap_stop(self, policy: RuntimePolicy, run_id: str, end_user_id: Optional[str], span_id: str, attempt: int, current_model: str, model: str, input_data: Any, ends_run: bool) -> Optional[CostCeilingExceeded]:
        """Ask the server whether a cost cap is already reached. Records and returns the stop, if any."""
        caps = [
            (policy.max_cost_per_run, "maxCostPerRun", "cost_ceiling", False, "Cost ceiling"),
            (policy.max_cost_per_day, "maxCostPerDay", "daily_cost_ceiling", True, "Daily cost ceiling"),
            (policy.max_cost_per_user_per_day if end_user_id else None, "maxCostPerUserPerDay", "user_cap", True, "Per-user daily cost ceiling"),
        ]
        limits = {name: limit for limit, name, *_ in caps if limit is not None and math.isfinite(limit) and limit >= 0}
        if not limits:
            return None
        # One server check covers every cap. It adds nothing: the real cost is recorded after the call.
        check = self._check_caps(limits, run_id, end_user_id)
        for _, server_reason, reason, daily, label in caps:
            if check.get("allowed") or check.get("reason") != server_reason:
                continue
            stop = CostCeilingExceeded(f"{label} reached: ${check.get('currentCost', 0):.4f} >= ${check.get('ceiling')}", check.get("ceiling"), check.get("currentCost", 0), daily)
            self.ingest(
                spanId=span_id,
                runId=run_id,
                spanType="error" if ends_run else "llm_call",
                **({"errorType": stop.__class__.__name__, "errorMessage": str(stop)} if ends_run else {}),
                input=input_data if input_data is not None else "",
                output=json.dumps({"blocked": True, "reason": reason}),
                modelId=current_model,
                costUsd=0,
                latencyMs=0,
                metadata={
                    "orchestrationBlocked": True,
                    "orchestrationReason": reason,
                    "orchestrationAttempt": attempt,
                    "orchestrationModel": current_model,
                    "orchestrationOriginalModel": model,
                    "orchestrationServerCost": check.get("currentCost"),
                    "orchestrationCeiling": check.get("ceiling"),
                    "orchestrationFailOpen": self._last_fail_open,
                    "orchestrationPolicy": json.dumps(policy.to_dict()),
                },
            )
            return stop
        return None

    def orchestrate(
        self,
        policy: RuntimePolicy,
        call: Callable[[str, CancellationToken], Any],
        model: str,
        input_data: Any = None,
        calculate_cost: Optional[Callable[[Any, str], float]] = None,
        run_id: Optional[str] = None,
        end_user_id: Optional[str] = None,
    ) -> Any:
        run_id = run_id or _current_run.get() or os.environ.get("UNCOIL_CURRENT_RUN_ID")
        if run_id:
            return self._call_models(policy, call, model, input_data, calculate_cost, run_id, end_user_id)
        # Outside a run this call is the whole run, so it gets a root step that ends it as completed or failed.
        with span("orchestrate", input=input_data, client=self, run_id=str(uuid.uuid4()), root=True) as step:
            result = self._call_models(policy, call, model, input_data, calculate_cost, current_run_id(), end_user_id)
            step.set_output(result)
            return result

    def _call_models(
        self,
        policy: RuntimePolicy,
        call: Callable[[str, CancellationToken], Any],
        model: str,
        input_data: Any,
        calculate_cost: Optional[Callable[[Any, str], float]],
        run_id: str,
        end_user_id: Optional[str],
    ) -> Any:
        end_user_id = end_user_id or _trace_fields.get().get("endUserId") or self.end_user_id
        # Only a root step has a trace name. Its end says how the run went, so a failed try inside it is an ordinary failed step.
        root_ends_run = _current_run.get() == run_id and _current_trace.get() is not None
        a_try_failed = False
        all_models = [model] + [m for m in policy.fallback_chain if m != model]
        last_error: Optional[Exception] = None

        for model_index, current_model in enumerate(all_models):
            is_fallback = model_index > 0
            fallback_reason = None
            if is_fallback:
                if last_error and _is_latency_abort(last_error):
                    fallback_reason = "latency_budget"
                elif last_error:
                    fallback_reason = "provider_error"
                else:
                    fallback_reason = "cost_ceiling"

            max_attempts = 1 if is_fallback else (policy.max_attempts + 1)

            for attempt in range(1, max_attempts + 1):
                span_id = str(uuid.uuid4())
                start_time = Moment.now()
                # The server adds the latency to find when a step ended, so it needs the start, not the moment of recording.
                created_at = datetime.fromtimestamp(start_time, timezone.utc).isoformat().replace("+00:00", "Z")

                # Server-side cost ceiling enforcement
                if policy.enforcement_mode == "enforce":
                    if calculate_cost is None and (policy.max_cost_per_run is not None or policy.max_cost_per_day is not None or policy.max_cost_per_user_per_day is not None):
                        self._report(UncoilError("no_cost_function", "This policy has a cost cap, but orchestrate() got no calculate_cost, so every call counts as $0 and the cap never stops anything.", "Pass calculate_cost=lambda result, model: dollars."))
                    # The cap ends a run whose earlier tries failed and that nothing else will end.
                    ends_run = a_try_failed and not root_ends_run and model_index == len(all_models) - 1
                    stop = self._cost_cap_stop(policy, run_id, end_user_id, span_id, attempt, current_model, model, input_data, ends_run)
                    if stop is not None:
                        if model_index < len(all_models) - 1:
                            last_error = stop
                            break
                        raise stop

                # Latency budget enforcement via cooperative cancellation
                try:
                    timeout = policy.latency_budget_ms if policy.enforcement_mode == "enforce" else None
                    def attempt_call(token: CancellationToken, m: str = current_model) -> Any:
                        return call(m, token)

                    result = _run_with_timeout(attempt_call, timeout)
                    latency_ms = int(passed(start_time) * 1000)
                    # None when the function gave no usable number (NaN, infinite, None) or raised: the cost is unknown, not $0.
                    cost_usd: Optional[Union[int, float]] = 0
                    if calculate_cost:
                        # The model already answered, so an error here must not look like a failed call and run it again.
                        try:
                            cost_usd = _finite_number(calculate_cost(result, current_model), False, self)
                        except Exception as cost_error:
                            cost_usd = None
                            self._report(UncoilError("bad_number", f"calculate_cost raised {type(cost_error).__name__} ({cost_error}) for {current_model}, so the step was sent with its cost marked unknown and does not count toward a cost cap.", "Fix the cost function. A model with no price in your table is a common cause."))

                    # Report actual cost to server
                    if policy.enforcement_mode == "enforce" and cost_usd and cost_usd > 0:
                        self._record_cost(run_id, cost_usd, end_user_id)

                    self.ingest(
                        spanId=span_id,
                        runId=run_id,
                        spanType="llm_call",
                        input=input_data if input_data is not None else "",
                        output=result if result is not None else "null",
                        modelId=current_model,
                        costUsd=cost_usd,
                        latencyMs=latency_ms,
                        createdAt=created_at,
                        metadata={
                            "orchestrationAttempt": attempt,
                            "orchestrationModel": current_model,
                            "orchestrationOriginalModel": model,
                            "orchestrationIsFallback": is_fallback,
                            "orchestrationFallbackReason": fallback_reason,
                            "orchestrationFinal": True,
                            **({"costUnknown": True} if cost_usd is None else {}),
                            "orchestrationFailOpen": self._last_fail_open,
                            "orchestrationPolicy": json.dumps(policy.to_dict()),
                        },
                    )
                    return result

                except Exception as error:
                    latency_ms = int(passed(start_time) * 1000)
                    last_error = error
                    a_try_failed = True

                    retryable = _is_retryable_error(error, policy.retryable_errors)
                    is_last_attempt = attempt == max_attempts
                    was_latency_abort = _is_latency_abort(error)
                    will_retry = retryable and not is_last_attempt
                    is_last_try = not will_retry and model_index == len(all_models) - 1

                    self.ingest(
                        spanId=span_id,
                        runId=run_id,
                        # An `error` step ends the run as failed, so it is only right when no model is left to try.
                        spanType="error" if is_last_try and not root_ends_run else "llm_call",
                        errorType=error.__class__.__name__,
                        errorMessage=_clean_text(text_of(error)),
                        stackTrace=stack_trace(error, self.capture_all_text),
                        input=input_data if input_data is not None else "",
                        output=text_of(error),
                        modelId=current_model,
                        costUsd=0,
                        latencyMs=latency_ms,
                        createdAt=created_at,
                        metadata=with_error_code({
                            "orchestrationAttempt": attempt,
                            "orchestrationModel": current_model,
                            "orchestrationOriginalModel": model,
                            "orchestrationIsFallback": is_fallback,
                            "orchestrationFallbackReason": fallback_reason,
                            "orchestrationError": True,
                            "orchestrationLatencyAbort": was_latency_abort,
                            "orchestrationRetryable": retryable,
                            "orchestrationWillRetry": will_retry,
                            "orchestrationFailOpen": self._last_fail_open,
                            "orchestrationPolicy": json.dumps(policy.to_dict()),
                        }, error),
                    )

                    if will_retry:
                        delay = policy.backoff_ms * (policy.backoff_multiplier ** (attempt - 1))
                        time.sleep(delay / 1000)
                        continue

                    break

        if last_error is not None:
            raise last_error
        raise UncoilError(
            "fallbacks_exhausted",
            f"All fallback models failed after trying {len(all_models)} model{'' if len(all_models) == 1 else 's'} ({', '.join(all_models)}).",
            "Check the model list in your fallback chain and the retry policy.",
        )


_default_client: Optional[UncoilClient] = None


def _client(client: Optional[UncoilClient]) -> UncoilClient:
    global _default_client
    if client is not None:
        return client
    current = _current_client.get()
    if current is not None:
        return current
    if _default_client is None:
        _default_client = UncoilClient()
    return _default_client


def _finite_number(value: Any, as_int: bool, client: Optional["UncoilClient"] = None) -> Optional[Union[int, float]]:
    """Convert to a finite, non-negative int or float; otherwise return None and report `bad_number` once."""
    try:
        number = float(value)
        if number == number and 0 <= number < float("inf"):
            return int(number) if as_int else number
    except (TypeError, ValueError, OverflowError):
        pass
    target = client or _current_client.get() or _default_client
    if target is not None:
        target._report(UncoilError("bad_number", f"A token count or cost was not a finite non-negative number ({value!r}), so that field was left out.", "Pass a plain number such as 12 or 0.003, or leave the field out when the provider gives no usage."))
    return None


class Span:
    """A step in progress. Set its output and any measured fields before it ends."""

    def __init__(self, name: str, span_type: str, input_data: Any = None, metadata: Optional[Dict[str, Any]] = None):
        self.id = str(uuid.uuid4())
        self.name = name
        self.span_type = span_type
        self.input = input_data
        self.output: Any = None
        self.metadata: Dict[str, Any] = dict(metadata or {})
        self.fields: Dict[str, Any] = {}
        # The client that sends this step, if no other step is open around it.
        self.sender: Optional[UncoilClient] = None
        self.hides_error = False  # set for streams whose errors versions before 0.9.0 missed: only the error's type is sent
        self.failure: Optional[BaseException] = None  # why the step failed although its code returned, as told by `failed_when`
        self.all_text = False  # the `capture_all_text` of the client that records this step

    def set_output(self, output: Any) -> "Span":
        self.output = output
        return self

    def set(self, model: Optional[str] = None, input_tokens: Optional[int] = None, output_tokens: Optional[int] = None,
            cost_usd: Optional[float] = None, ttft_ms: Optional[int] = None, **metadata: Any) -> "Span":
        """Record what the step measured (model, tokens, cost, time to first token in ms); anything else goes into metadata, and so do the fields of a ``metadata`` dict."""
        if model is not None: self.fields["modelId"] = model
        for key, value, as_int in (("inputTokens", input_tokens, True), ("outputTokens", output_tokens, True), ("costUsd", cost_usd, False), ("ttftMs", ttft_ms, True)):
            if value is not None:
                number = _finite_number(value, as_int)
                if number is not None: self.fields[key] = number
                if key == "costUsd":
                    # Ingest shows such a step as "cost unknown" instead of $0.
                    if number is not None: self.metadata.pop("costUnknown", None)
                    elif key not in self.fields: self.metadata["costUnknown"] = True
        given = metadata.pop("metadata", None)
        if given is not None:
            self.metadata.update(given if isinstance(given, collections.abc.Mapping) else {"metadata": given})
        self.metadata.update(metadata)
        return self


_FAILED_STEP = "_uncoil_failed_step"


def _mark_failed_step(error: BaseException, name: str) -> None:
    """The innermost step that raised tags the error, so the run's root can say where it failed."""
    try:
        if not hasattr(error, _FAILED_STEP): setattr(error, _FAILED_STEP, name)
    except Exception as problem:
        if raised_by_signal(problem): raise


def _failed_step(error: BaseException, name: str) -> str:
    try:
        return getattr(error, _FAILED_STEP, None) or name
    except Exception as problem:
        if raised_by_signal(problem): raise
        return name


def _start_guard(policy: GuardPolicy, run_id: str, agent: str, span_id: str, client: UncoilClient, scope: _AgentScope, outer: Optional[SpendGuard]) -> SpendGuard:
    """Start an agent's guard; when it trips, a `guard_stop` step with the receipt is added to the trace."""
    remote = policy.remote_kill_switch
    if remote:
        options = remote if isinstance(remote, dict) else {}
        policy = dataclasses.replace(policy, remote=RemoteKillSwitch(check=lambda: client.guard_halt(run_id, agent), **options))
    original_on_stop = policy.on_stop
    trace_name = _current_trace.get() if scope.nested else agent
    context = contextvars.copy_context()

    def on_stop(receipt: Dict[str, Any]) -> None:
        # Saved state and error text are content, so they go in the output, which follows capture_content and redaction.
        errors = [entry["error"] for entry in receipt["trail"] if entry.get("error")]
        # The message can quote error text, so it stays out of metadata, which capture_content does not strip.
        structured = {key: value for key, value in receipt.items() if key not in ("message", "checkpoint")}
        structured["trail"] = [{key: value for key, value in entry.items() if key != "error"} for entry in receipt["trail"]]
        # A stop can come from a timer or a kill switch call in another thread, where this run is not the current one.
        # Only a stop of the whole run ends the run; the agent around a nested one can go on without it.
        context.copy().run(
            client.ingest,
            spanId=str(uuid.uuid4()), runId=run_id, parentSpanId=span_id, traceName=trace_name, spanType="tool" if receipt.get("dryRun") or scope.nested else "error", toolName="guard_stop",
            output={"message": receipt["message"], "checkpoint": receipt.get("checkpoint"), "errors": errors},
            latencyMs=0, costUsd=0, createdAt=receipt["stoppedAt"],
            metadata={"reason": "guard_stop", **({} if scope.nested else {"primitive": receipt["primitive"]}), **({"dry_run": True} if receipt.get("dryRun") else {}), "guardReceipt": structured},
            **({} if receipt.get("dryRun") else {"errorType": "GuardStopError", "errorMessage": receipt["message"]}),
        )
        if receipt.get("dryRun"):
            say(f'Uncoil Spend Guard dry run: would have stopped "{agent}" ({receipt["reason"]}). {describe_stop(receipt)}')
        if original_on_stop: original_on_stop(receipt)

    return SpendGuard(dataclasses.replace(policy, on_stop=on_stop), run_id, agent, scope.fields.get("endUserId"), scope.fields.get("sessionId"), outer, scope)


@contextlib.contextmanager
def span(name: str, type: str = "span", input: Any = None, metadata: Optional[Dict[str, Any]] = None,
         client: Optional[UncoilClient] = None, run_id: Optional[str] = None, root: bool = False, max_steps: Optional[int] = None, guard: Union[None, str, GuardPolicy] = None, nested: bool = False, **fields: Any) -> Iterator[Any]:
    """
    Record one step of the agent. Steps opened inside it become its children, so the trace shows which step
    called which. `type` is what the step is: "agent", "llm", "tool", "retrieval" or "span".

        with uncoil.span("search-docs", type="tool", input=query) as step:
            step.set_output(search(query))

    With `root`, `max_steps` caps how many steps the run may start (nested steps count), and `guard` (a GuardPolicy)
    adds the Spend Guard (`guard="safe"` uses the default limits): cost cap, loop stop and kill switch checked before every step of the run.
    `nested` marks an agent called inside another one, which can have limits of its own (used by `trace_agent`).
    """
    if _is_own_work():
        yield Span(name, type)
        return
    is_agent = root or nested
    guard = resolve_guard(guard) if is_agent else None
    if not root:
        try:
            count_step(_current_agent.get())
        except StepLimitError as limit_error:
            # Record why the run stopped before the error unwinds, so the trace shows the cause.
            _client(client).ingest(
                spanId=str(uuid.uuid4()), spanType="tool" if limit_error.nested else "error", toolName="loop_aborted", output=str(limit_error),
                latencyMs=0, costUsd=0, createdAt=datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
                metadata={"reason": "loop_aborted", "maxSteps": limit_error.max_steps, "attemptedStep": name},
                errorType="StepLimitError", errorMessage=str(limit_error),
            )
            raise
    current = Span(name, type, input, metadata)
    if fields: current.set(**fields)
    alone = not run_id and current_run_id() == "unknown"
    if alone:
        run_id = str(uuid.uuid4())
    # Set for every step: the step around this one may end first, when the garbage collector closes an abandoned generator.
    step_run = run_id or current_run_id()
    run_token = _current_run.set(step_run)
    # `guard_state` checks this step: a root has nothing around it. `own_guard` is the one this agent brings for the steps inside it.
    guard_state = None if root else _current_guard.get()
    guard_step = GuardStep(name, current.span_type, input, nested_agent=nested)
    reserved = 0.0
    if guard_state:
        # The guard checks before the step runs; a stop raises here, so the step's own code never starts.
        try:
            reserved = guard_state.before_step(guard_step)
        except GuardStopError as stop:
            restore(_current_run, run_token, step_run)
            _mark_failed_step(stop, name)
            raise
    outer_agent = None if root else _current_agent.get()
    agent = outer_agent
    if is_agent:
        run_fields = {**_run_fields_of(_client(client)), **_trace_fields.get()}
        # An agent's own tags stay on its own steps; the agents it calls get those of the run.
        if outer_agent and outer_agent.fields.get("tags"): run_fields["tags"] = outer_agent.fields["tags"]
        agent = _AgentScope(outer_agent.client if outer_agent else _client(client), run_fields, nested)
    agent_token = _current_agent.set(agent)
    own_guard = _start_guard(guard, current_run_id(), name, current.id, _client(client), agent, guard_state) if agent and is_agent and guard else None
    inner_guard = own_guard or guard_state
    guard_token = _current_guard.set(inner_guard) if is_agent else None
    deadline = None
    if own_guard and guard and not isinstance(guard, str) and guard.max_duration_ms is not None:
        deadline = threading.Timer(guard.max_duration_ms / 1000, own_guard.enforce_deadline)
        deadline.daemon = True
        try:
            deadline.start()
        except RuntimeError:  # no more threads: the limit is also checked before every step
            deadline = None
    step_client = _client(client)
    current.all_text = getattr(step_client, "capture_all_text", False)
    if _current_span.get() is None: current.sender = step_client
    client_token = _current_client.set(step_client)
    trace_name = name if root or alone else _current_trace_name()
    trace_token = _current_trace.set(trace_name)
    outside = _outside_step()
    opened_in = outside[1] if outside else None
    parent_id = None if root else current_span_id()
    step_opened(current.id, step_client, parent_id, lambda: {"runId": step_run, "parentSpanId": parent_id, "traceName": trace_name, "toolName": current.name, "spanType": current.span_type})
    opened_token = _opened_in.set(opened_in)
    span_token = _current_span.set(current.id)
    outer_limit = _current_limit.get()
    limit_token = open_limit(max_steps, nested, agent) if is_agent else None
    limit = _current_limit.get()
    values: "List[Any]" = [(_current_span, span_token), (_opened_in, opened_token), (_current_client, client_token), (_current_trace, trace_token), (_current_run, run_token), (_current_agent, agent_token)]
    if is_agent: values += [(_current_guard, guard_token), (_current_limit, limit_token)]
    place = Place(lambda: _current_span.get() == current.id, values)
    ended_after: Optional[int] = None
    started = Moment.now()
    started_at = next_moment()
    error: Optional[BaseException] = None

    def finish(error: Optional[BaseException]) -> None:
        """End the step. Whatever fails while it is described or sent stays here: the app gets its own result or error."""
        step_closed(current.id)
        restore(_current_span, span_token, current.id)
        restore(_opened_in, opened_token, opened_in)
        if agent and is_agent:
            # Agents still running inside from here on are no longer held to this one's limits.
            agent.open = False
            if limit is not None and limit is not outer_limit: limit.ended = True
            if own_guard: own_guard.close()
        try:
            record(error)
        except Exception as problem:
            if raised_by_signal(problem): raise
            if isinstance(step_client, UncoilClient): step_client._log(f"step {name!r} was not recorded: {problem.__class__.__name__}")
        finally:
            if deadline is not None:
                deadline.cancel()
            if guard_token is not None:
                restore(_current_guard, guard_token, inner_guard)
            if limit_token is not None:
                restore(_current_limit, limit_token, limit)
            restore(_current_agent, agent_token, agent)
            restore(_current_run, run_token, step_run)
            restore(_current_client, client_token, step_client)
            restore(_current_trace, trace_token, trace_name)

    def record(error: Optional[BaseException]) -> None:
        # Outside any run nothing else ends this step's run. An agent or plain step is the run itself. A model or tool step
        # keeps its type and what it used, so it gets a root of its own.
        closes_run = root or alone and current.span_type in ("agent", "span") and not current.fields
        root_id = str(uuid.uuid4()) if alone and not closes_run else None
        hidden = current.hides_error and not current.all_text and not isinstance(error, (GuardStopError, StepLimitError))
        message = "" if error is None else hidden and error.__class__.__name__ or text_of(error) or error.__class__.__name__
        payload: Dict[str, Any] = {
            "spanId": current.id, "spanType": current.span_type, "toolName": current.name,
            "input": current.input,
            # An agent that returned still has an answer to show next to the reason it failed.
            "output": current.output if error is None or error is current.failure else message,
            "latencyMs": elapsed_ms(started) if ended_after is None else ended_after, "costUsd": 0,
            "createdAt": datetime.fromtimestamp(started, timezone.utc).isoformat().replace("+00:00", "Z"), "metadata": current.metadata,
            **current.fields,
        }
        if root_id: payload["parentSpanId"] = root_id
        if closes_run:
            # The root closes the run: run_end or error is what marks a run completed or failed.
            payload["spanType"] = "error" if error is not None else "run_end"
            payload["parentSpanId"] = None  # also when it was called inside another run
            payload["metadata"] = {**current.metadata, "stepType": current.span_type}
        if error is not None:
            payload["errorType"] = error.__class__.__name__
            payload["errorMessage"] = _clean_text(message)
            payload["stackTrace"] = stack_trace(error, current.all_text)
            payload["metadata"] = with_error_code(payload["metadata"], error)
            cause_id = cause_step_id(error, current.id, started_at)
            if cause_id: payload["metadata"]["causeStepId"] = cause_id
            if root:
                _client(client)._announce_failed_run(current_run_id(), _failed_step(error, name))
            else:
                _mark_failed_step(error, name)
        # A client of one's own may only have ingest().
        elif root and hasattr(step_client, "_announce_finished_run"):
            step_client._announce_finished_run(current_run_id())
        _client(client).ingest(**payload)
        if root_id and hasattr(step_client, "_end_alone"): step_client._end_alone({**payload, "traceName": trace_name}, root_id)

    reported = False  # the guard hears of this step once, also when a stop turns its good end into an error
    try:
        # A run whose agent was killed earlier refuses to start until someone resumes that agent.
        if own_guard:
            own_guard.start()
            if own_guard.stopped: raise GuardStopError(own_guard.stopped)
        yield current
        if guard_state:
            reported = True
            guard_state.after_step(guard_step, {"cost_usd": current.fields.get("costUsd"), "input_tokens": current.fields.get("inputTokens"), "output_tokens": current.fields.get("outputTokens"), **({"error": current.failure} if current.failure else {"output": current.output})}, reserved)
        # A run stopped during its last step, or in a step that ignored the stop, still ends as stopped. The exception
        # is a framework that never saw the stop and finished the run: its answer is not thrown away.
        if own_guard and own_guard.stopped and not own_guard.ran_past_stop: raise GuardStopError(own_guard.stopped)
        error = current.failure
    except BaseException as exc:
        # A Ctrl-C or an early-closed generator ends the step; it is not a failure of the code inside it.
        if not isinstance(exc, (GeneratorExit, KeyboardInterrupt)):
            error = exc
        # Read before `Place.run`, whose context does not know when a stream was left.
        ended_after = elapsed_ms(started)
        if guard_state and not reported:
            result = {"cost_usd": current.fields.get("costUsd"), "input_tokens": current.fields.get("inputTokens"), "output_tokens": current.fields.get("outputTokens"), "error": exc,
                      "shown_error": exc.__class__.__name__ if current.hides_error and not current.all_text else None}
            place.run(functools.partial(guard_state.after_step, guard_step, result, reserved))
        # A failure caused by the guard surfaces as GuardStopError, so callers always get the receipt.
        if own_guard and own_guard.stopped and not own_guard.ran_past_stop and not isinstance(exc, (GuardStopError, GeneratorExit, KeyboardInterrupt)):
            error = GuardStopError(own_guard.stopped)
            error.__cause__ = exc
            raise error
        raise
    finally:
        place.leave(lambda: finish(error))


def _is_coroutine_function(func: Callable[..., Any]) -> bool:
    """`asyncio.iscoroutinefunction`, which Python 3.14 warns about, and which also knows the mark older code puts on other functions."""
    mark = getattr(asyncio.coroutines, "_is_coroutine", None)
    return inspect.iscoroutinefunction(func) or mark is not None and getattr(func, "_is_coroutine", None) is mark


# What a stream puts in place while its own code runs; see _streams.py.
_STREAM_VARIABLES = (_current_run, _last_run, _current_span, _opened_in, _current_client, _current_trace, _trace_fields, _current_agent, _current_guard, _current_limit)


def in_current_run(func: _F) -> _F:
    """
    Keep work done in another thread inside the run that starts it. Python does not tell a thread pool's threads which
    run is current, so without this their steps end up in runs of their own.

        with ThreadPoolExecutor() as pool:
            results = list(pool.map(uncoil.in_current_run(search_docs), queries))

    Call it inside the agent, where the work is handed over: the run and step open at that moment are the ones used. Each
    thread gets its own values back when the call ends, so runs can share a pool. Outside a run it returns `func` as it is.
    """
    if current_span_id() is None:
        return func
    here: Dict[Any, Any] = {_current_run: current_run_id(), _current_span: current_span_id(), _current_trace: _current_trace_name()}
    captured = [(var, here.get(var, var.get())) for var in _STREAM_VARIABLES]

    @contextlib.contextmanager
    def joined() -> Iterator[None]:
        tokens = [(var, cast(Any, var).set(value)) for var, value in captured]
        try:
            yield
        finally:
            for var, token in tokens:
                cast(Any, var).reset(token)

    if _is_coroutine_function(func):
        @functools.wraps(func)
        async def async_wrapper(*args, **kwargs):
            with joined():
                return await func(*args, **kwargs)
        return cast(_F, async_wrapper)

    @functools.wraps(func)
    def sync_wrapper(*args, **kwargs):
        with joined():
            return func(*args, **kwargs)
    return cast(_F, sync_wrapper)


def _describer(func: Callable[..., Any], capture_input: bool = True) -> Callable[[tuple, Dict[str, Any]], Any]:
    """Return a function that turns a call's arguments into the input recorded on its step."""
    # A method's self or cls is the object the call is made on, not an argument, and its repr is noise.
    try:
        first = next(iter(inspect.signature(func).parameters), None)
    except (TypeError, ValueError):
        first = None
    skip_bound = 1 if first in ("self", "cls") else 0

    def describe(args, kwargs):
        if not capture_input: return None
        args = args[skip_bound:]
        return {"args": list(args), "kwargs": kwargs} if kwargs else list(args)
    return describe


def observe(name: Optional[str] = None, type: str = "span", capture_input: bool = True, capture_output: bool = True,
            client: Optional[UncoilClient] = None) -> Callable[[_F], _F]:
    """
    Decorator form of `span`: records each call of the function as a step, with its arguments and result.

        @uncoil.observe(type="tool")
        def search_docs(query): ...
    """
    def decorator(func: _F) -> _F:
        step_name = name or func.__name__

        describe = _describer(func, capture_input)

        # A generator function returns at once, so the step must stay open until the stream is consumed.
        if is_stream_function(func):
            def open_stream(args, kwargs):
                return StreamStep(span(step_name, type=type, input=describe(args, kwargs), client=client), _STREAM_VARIABLES, {}, MAX_PAYLOAD_CHARS, capture_output, sent_before=True)
            return cast(_F, wrap_generator(func, open_stream))

        if _is_coroutine_function(func):
            @functools.wraps(func)
            async def async_wrapper(*args, **kwargs):
                with OpenStep(span(step_name, type=type, input=describe(args, kwargs), client=client), _STREAM_VARIABLES, MAX_PAYLOAD_CHARS, capture_output) as step:
                    return step.result(await func(*args, **kwargs))
            return cast(_F, async_wrapper)

        @functools.wraps(func)
        def sync_wrapper(*args, **kwargs):
            with OpenStep(span(step_name, type=type, input=describe(args, kwargs), client=client), _STREAM_VARIABLES, MAX_PAYLOAD_CHARS, capture_output) as step:
                return step.result(func(*args, **kwargs))
        return cast(_F, sync_wrapper)
    return decorator


def _normalize_tags(tags: Any) -> List[str]:
    """Return tags as a list of strings; a single string becomes a one-item list."""
    if tags is None:
        return []
    if isinstance(tags, str):
        return [tags]
    if isinstance(tags, (list, tuple)) and all(isinstance(t, str) for t in tags):
        return list(tags)
    raise UncoilError("bad_tags", f"tags must be a list of strings, but got {tags!r}.", 'Use tags=["prod", "support-bot"].')


class AgentFailed(Exception):
    """Recorded when `failed_when` says that an agent's result is a failure. It is never raised."""


def _warn(client: UncoilClient, problem: UncoilError) -> None:
    if hasattr(client, "_report"): client._report(problem)  # a client of one's own may only have ingest()


def _reported_failure(failed_when: Callable[[Any], Any], result: Any, client: UncoilClient) -> Optional[BaseException]:
    """What `failed_when` says about a result: the error to record, or None for a good result. A faulty check never breaks the agent."""
    try:
        answer = failed_when(result)
        if inspect.isawaitable(answer):
            if inspect.iscoroutine(answer): answer.close()
            problem = "returned an awaitable"
        elif isinstance(answer, BaseException):
            return answer
        else:
            return AgentFailed(answer if isinstance(answer, str) else "The agent reported that it failed.") if answer else None
    except Exception as error:
        problem = f"raised {error.__class__.__name__}"
    _warn(client, UncoilError("bad_failed_when", f"failed_when {problem}, so the run was recorded as completed.", "Pass a function that is not async and returns True, a reason or an exception for a failed result."))
    return None


def trace_agent(client: Optional[UncoilClient] = None, environment: Optional[str] = None, release: Optional[str] = None, deployment_id: Optional[str] = None, session_id: Optional[str] = None, end_user_id: Optional[str] = None, tags: Optional[List[str]] = None, name: Optional[str] = None, max_steps: Optional[int] = None, guard: Union[None, str, GuardPolicy] = None, separate_run: bool = False, failed_when: Optional[Callable[[Any], Union[None, bool, str, BaseException]]] = None) -> Callable[[_F], _F]:
    """
    Decorator to wrap an agent's main entry point. Each call is one trace: a new run id, and a root step that
    every step recorded inside it hangs from. The root is sent as run_end (or error) when the call returns.

    Called while another traced agent of the same project is running, it is a step of that agent's run instead, unless it
    names a session or user that is not the run's. With `separate_run` it always gets a run of its own, for batch scripts
    and background jobs.

    `failed_when` is for an agent that returns its failures instead of raising them. It gets the result; return True, a
    reason or an exception to record the run as failed. The caller still gets the result. Streamed answers are not checked.
    """
    tags = _normalize_tags(tags)

    def decorator(func: _F) -> _F:
        step_name = name or func.__name__
        describe_call = _describer(func)

        trace_fields = _overrides(session_id, end_user_id, environment, release, tags or None, None)
        if deployment_id is not None: trace_fields["deploymentId"] = deployment_id

        def make_client():
            nonlocal client
            if client is None:
                client = UncoilClient(environment=environment, release=release, deployment_id=deployment_id, session_id=session_id, end_user_id=end_user_id, tags=tags)
            return client

        def describe(args, kwargs):
            return describe_call(args, kwargs) if getattr(make_client(), "capture_all_text", False) else None

        def open_place():
            """Where a call is recorded: as a step in the run of the agent that calls it, or as a run of its own."""
            own = make_client()
            caller = None if separate_run else _current_agent.get()
            named = {**(_run_fields_of(own) if caller and own is not caller.client else {}), **trace_fields}
            # One run belongs to one session and one user, so an agent that names another one gets its own run.
            someone_else = caller and any(named.get(key) and named[key] != caller.fields.get(key) for key in ("sessionId", "endUserId"))
            if caller is None or not caller.open or someone_else or not _same_project(caller.client, own):
                run_id = str(uuid.uuid4())
                return run_id, trace_fields, {"run_id": run_id, "root": True}
            # The run's values come first; this agent's own fill in what the run leaves out, and its tags go on its own steps.
            own_fields = {**_run_fields_of(own), **trace_fields}
            return current_run_id(), {**own_fields, **caller.fields, **({"tags": own_fields["tags"]} if "tags" in own_fields else {})}, {"nested": True}

        def stream_not_checked():
            _warn(make_client(), UncoilError("failed_when_stream", f'failed_when does not check streamed answers, so it was skipped for "{step_name}".', "Raise an error in the stream to record the run as failed."))

        def finished(step, value):
            returned = step.result(value)
            if failed_when is not None:
                if step.handed_over: stream_not_checked()
                else: step.opened.failure = _reported_failure(failed_when, value, make_client())
            return returned

        # A generator function returns at once, so the trace must stay open until the stream is consumed.
        if is_stream_function(func):
            @contextlib.contextmanager
            def open_run(args, kwargs):
                run_id, fields, place = open_place()
                _keep_last_run(run_id)
                if failed_when is not None: stream_not_checked()
                root = span(step_name, type="agent", input=describe(args, kwargs), client=make_client(), max_steps=max_steps, guard=guard, **place)
                try:
                    with StreamStep(root, _STREAM_VARIABLES, {_trace_fields: fields}, MAX_PAYLOAD_CHARS, sent_before=inspect.isasyncgenfunction(func)) as stream:
                        yield stream
                finally:
                    _keep_last_run(run_id)
            return cast(_F, wrap_generator(func, open_run))

        if _is_coroutine_function(func):
            @functools.wraps(func)
            async def async_wrapper(*args, **kwargs):
                run_id, fields, place = open_place()
                _keep_last_run(run_id)
                fields_token = _trace_fields.set(fields)
                try:
                    root = span(step_name, type="agent", input=describe(args, kwargs), client=make_client(), max_steps=max_steps, guard=guard, **place)
                    with OpenStep(root, _STREAM_VARIABLES, MAX_PAYLOAD_CHARS) as step:
                        return finished(step, await func(*args, **kwargs))
                finally:
                    _trace_fields.reset(fields_token)
                    # An agent with a separate run called from inside this one set its own id; the outermost call has the last word.
                    _keep_last_run(run_id)
            return cast(_F, async_wrapper)

        @functools.wraps(func)
        def sync_wrapper(*args, **kwargs):
            run_id, fields, place = open_place()
            _keep_last_run(run_id)
            fields_token = _trace_fields.set(fields)
            try:
                root = span(step_name, type="agent", input=describe(args, kwargs), client=make_client(), max_steps=max_steps, guard=guard, **place)
                with OpenStep(root, _STREAM_VARIABLES, MAX_PAYLOAD_CHARS) as step:
                    return finished(step, func(*args, **kwargs))
            finally:
                _trace_fields.reset(fields_token)
                # An agent with a separate run called from inside this one set its own id; the outermost call has the last word.
                _keep_last_run(run_id)
        return cast(_F, sync_wrapper)

    def marked(func: _F) -> _F:
        agent = decorator(func)
        setattr(agent, "__uncoil_agent__", True)  # `uncoil rerun` traces a function without this mark itself
        return agent
    return marked


def _overrides(session_id: Optional[str], end_user_id: Optional[str], environment: Optional[str], release: Optional[str], tags: Optional[List[str]], trace_name: Optional[str]) -> Dict[str, Any]:
    """Fields passed to a helper call. Unset ones are left out so the client's values and the current trace name apply."""
    fields = {"sessionId": session_id, "endUserId": end_user_id, "environment": environment, "release": release, "tags": tags, "traceName": trace_name}
    return {key: value for key, value in fields.items() if value is not None}


def llm_call(input_data: Any, output_data: Any, model_id: str, cost_usd: float, latency_ms: int, client: Optional[UncoilClient] = None, session_id: Optional[str] = None, end_user_id: Optional[str] = None, environment: Optional[str] = None, release: Optional[str] = None, tags: Optional[List[str]] = None, trace_name: Optional[str] = None, input_tokens: Optional[int] = None, output_tokens: Optional[int] = None, name: Optional[str] = None, metadata: Optional[Dict[str, Any]] = None) -> None:
    """Record a finished model call. It is attached to the step it was made in, or is a run of its own outside a run."""
    extra: Dict[str, Any] = {}
    resolved = _client(client)
    for key, value in (("inputTokens", input_tokens), ("outputTokens", output_tokens)):
        if value is not None:
            number = _finite_number(value, True, resolved)
            if number is not None: extra[key] = number
    cost = _finite_number(cost_usd, False, resolved)
    if name: extra["toolName"] = name
    resolved.ingest(
        spanType="llm_call",
        input=input_data,
        output=output_data,
        modelId=model_id,
        costUsd=cost if cost is not None else 0,
        latencyMs=latency_ms,
        **_overrides(session_id, end_user_id, environment, release, tags, trace_name),
        metadata={**(metadata if isinstance(metadata, dict) else {}), **({"costUnknown": True} if cost is None else {})},
        **extra,
    )


def tool_call(tool_name: str, input_data: Any, output_data: Any, latency_ms: int, client: Optional[UncoilClient] = None, session_id: Optional[str] = None, end_user_id: Optional[str] = None, environment: Optional[str] = None, release: Optional[str] = None, tags: Optional[List[str]] = None, trace_name: Optional[str] = None, metadata: Optional[Dict[str, Any]] = None) -> None:
    """Record a finished tool call. It is attached to the step it was made in, or is a run of its own outside a run."""
    _client(client).ingest(
        spanType="tool_call",
        toolName=tool_name,
        input=input_data,
        output=output_data,
        latencyMs=latency_ms,
        costUsd=0,
        **_overrides(session_id, end_user_id, environment, release, tags, trace_name),
        metadata=metadata or {},
    )

from .integrations import wrap_openai as wrap_openai, wrap_anthropic as wrap_anthropic
from .google_genai import wrap_google_genai as wrap_google_genai
from .tools import trace_tools as trace_tools

def langgraph_callback(**options: Any) -> Any:
    """Create a LangGraph callback; install uncoil-sdk[langgraph] first."""
    from .langgraph import UncoilCallbackHandler
    return UncoilCallbackHandler(**options)
def llamaindex_instrument(**options: Any) -> Any:
    """Trace LlamaIndex queries, retrievals, LLM and tool calls; install uncoil-sdk[llamaindex] first."""
    from .llamaindex import instrument
    return instrument(**options)
def smolagents_callback(**options: Any) -> Any:
    """Create a smolagents step callback; install uncoil-sdk[smolagents] first."""
    from .smolagents import UncoilStepCallback
    return UncoilStepCallback(**options)

def claude_agent_tracer(**options: Any) -> Any:
    """Create a Claude Agent SDK tracer; install uncoil-sdk[claude-agent] first."""
    from .claude_agent import UncoilClaudeAgent
    return UncoilClaudeAgent(**options)
def openai_agents_processor(**options: Any) -> Any:
    """Create an OpenAI Agents SDK tracing processor; install uncoil-sdk[openai-agents] first."""
    from .openai_agents import UncoilTracingProcessor
    return UncoilTracingProcessor(**options)
from .auto import init as init, uninit as uninit
from .evals import Eval as Eval, exact_match as exact_match, includes as includes, format_eval as format_eval
