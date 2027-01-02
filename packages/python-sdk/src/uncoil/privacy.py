"""Switch that keeps message content out of everything the SDK sends.

With content capture off, spans keep names, timings, token counts, cost, status, the error type and a safe error code;
prompts, answers, tool inputs and outputs, error messages, stack traces and feedback text are left out. Metadata you attach yourself is still sent.
"""
import errno
import os
import re
from typing import Any, Callable, Dict, Optional

from ._safe import raised_by_signal

_FALSE_VALUES = {"false", "0", "no", "off"}
_TRUE_VALUES = {"true", "1", "yes", "on"}


def resolve_capture_content(option: Optional[bool] = None) -> bool:
    """An explicit option wins; otherwise UNCOIL_CAPTURE_CONTENT decides. Unset or unknown values capture.

    A string option such as "false" is read like the environment variable instead of counting as truthy.
    """
    if isinstance(option, str):
        return option.strip().lower() not in _FALSE_VALUES
    if option is not None:
        return bool(option)
    return (os.environ.get("UNCOIL_CAPTURE_CONTENT") or "").strip().lower() not in _FALSE_VALUES


_off_for_app = False


def set_content_off_for_app(off: bool) -> None:
    """Keep message text out of everything this process sends, whatever client records it. `init(capture_content=False)` turns
    it on, and it stays on until `init(capture_content=True)`, so a later `init()` or `uninit()` does not send text again."""
    global _off_for_app
    _off_for_app = off


def content_off_for_app() -> bool:
    return _off_for_app


def resolve_capture_images(option: Optional[bool] = None) -> bool:
    """An explicit option wins; otherwise UNCOIL_CAPTURE_IMAGES decides. Unset or unknown values send no images."""
    if option is not None and not isinstance(option, str):
        return bool(option)
    return (option or os.environ.get("UNCOIL_CAPTURE_IMAGES") or "").strip().lower() in _TRUE_VALUES


def resolve_capture_all_text(option: Optional[bool] = None) -> bool:
    """An explicit option wins; otherwise UNCOIL_CAPTURE_ALL_TEXT decides. Unset or unknown values leave it off."""
    if option is not None and not isinstance(option, str):
        return bool(option)
    return (option or os.environ.get("UNCOIL_CAPTURE_ALL_TEXT") or "").strip().lower() in _TRUE_VALUES


def resolve_enabled(option: Optional[bool] = None) -> bool:
    """An explicit option wins; otherwise UNCOIL_DISABLED decides. Unset or unknown values leave the SDK on."""
    if isinstance(option, str):
        return option.strip().lower() not in _FALSE_VALUES
    if option is not None:
        return bool(option)
    return (os.environ.get("UNCOIL_DISABLED") or "").strip().lower() not in _TRUE_VALUES


def turns_content_off(name: str, value: str) -> bool:
    """Whether this setting keeps message content from being sent."""
    return name == "UNCOIL_CAPTURE_CONTENT" and value.strip().lower() in _FALSE_VALUES


_CODE = re.compile(r"^[A-Z][A-Z0-9_]{1,40}$")


def error_code(error: BaseException) -> Optional[Any]:
    """A content-free code for a failure: an HTTP status (100-599) or a short uppercase code such as ECONNRESET.

    Only numbers and fixed-shape names are returned, never message text, so the code is safe to send with capture off.
    """
    response = getattr(error, "response", None)
    for status in (getattr(error, "status_code", None), getattr(error, "status", None), getattr(response, "status_code", None)):
        if isinstance(status, int) and not isinstance(status, bool) and 100 <= status <= 599:
            return status
    number = getattr(error, "errno", None)
    for code in (errno.errorcode.get(number) if isinstance(number, int) else None, getattr(error, "code", None)):
        if isinstance(code, str) and _CODE.match(code):
            return code
    return None


def with_error_code(metadata: Optional[Dict[str, Any]], error: BaseException) -> Dict[str, Any]:
    """Metadata with errorCode added when the error has one; metadata is kept when content capture is off."""
    try:
        code = error_code(error)
    except Exception as problem:  # an error class with a broken attribute must not replace the error being recorded
        if raised_by_signal(problem): raise
        code = None
    return {**(metadata or {}), "errorCode": code} if code is not None else dict(metadata or {})


def _without_arguments(metadata: Dict[str, Any]) -> Dict[str, Any]:
    """Of a tool call only the id, name and type are kept: the rest is model-written content, under whatever key a provider puts it.
    Anything but a list of calls may hold that content too, so it goes whole."""
    calls = metadata.get("toolCalls")
    if not isinstance(calls, (list, tuple)): return {key: value for key, value in metadata.items() if key != "toolCalls"}
    return {**metadata, "toolCalls": [{key: call[key] for key in ("id", "name", "type") if isinstance(call.get(key), str)} for call in calls if isinstance(call, dict)]}


# The shape of a class name. An error can carry any text as its name.
_ERROR_NAME = re.compile(r"[^\W\d][\w.:$-]{0,99}")


def strip_span_content(span: Dict[str, Any]) -> Dict[str, Any]:
    """Return the span without message text. Ingestion needs input or output present, so both stay as empty strings."""
    stripped = {key: value for key, value in span.items() if key not in ("errorMessage", "stackTrace", "attachments")}
    stripped["input"] = ""
    stripped["output"] = ""
    if "errorType" in stripped and not _ERROR_NAME.fullmatch(str(stripped["errorType"])):
        stripped["errorType"] = "Error"
    stripped["metadata"] = _without_arguments({**(span.get("metadata") or {}), "contentRecorded": False})
    return stripped


ALL_PARTS = frozenset(("input", "output", "error"))


def hold_back(span: Dict[str, Any], parts: Any) -> Dict[str, Any]:
    """Return the span without the parts that are only sent with `capture_all_text` on."""
    if ALL_PARTS <= set(parts): return strip_span_content(span)
    held = dict(span)
    if "input" in parts: held["input"] = ""
    if "output" in parts:
        held["output"] = ""
        held["metadata"] = _without_arguments(held.get("metadata") or {})
    if "error" in parts:
        held.pop("errorMessage", None)
        held.pop("stackTrace", None)
    return held


_FEEDBACK_KEYS = ("projectId", "traceId", "spanId", "kind", "name", "value", "dataType", "endUserId", "dedupeKey")
_NOT_RECORDED = "[not recorded]"


def mask_feedback_content(payload: Dict[str, Any], mask: Callable[[str], str]) -> Dict[str, Any]:
    """The feedback with ``mask`` applied to its text. A category is a name the caller picked, so it stays as it is."""
    masked = dict(payload)
    for key in ("value", "reason", "comment"):
        text = masked.get(key)
        if not isinstance(text, str) or (key == "value" and masked.get("dataType") == "categorical"):
            continue
        masked[key] = mask(text)
        # The server refuses an empty value, which would lose the feedback.
        if key == "value" and text and not masked[key]:
            masked[key] = _NOT_RECORDED
    return masked


def strip_feedback_content(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Keep only the known content-free feedback fields, so any text field added later is left out by default.

    A value that is not a number or a yes or no is replaced unless the score is categorical, because only categories are content-free.
    """
    stripped = {key: payload[key] for key in _FEEDBACK_KEYS if key in payload}
    value = stripped.get("value")
    if value is not None and not isinstance(value, (bool, int, float)) and not (isinstance(value, str) and stripped.get("dataType") == "categorical"):
        stripped["value"] = _NOT_RECORDED
    return stripped
