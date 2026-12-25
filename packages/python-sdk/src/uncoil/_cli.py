"""Shared output rules for commands with --json: stdout holds only JSON, failures use one error shape, exit codes are 0 ok, 1 failure, 2 usage."""
import argparse
import json
import sys
from typing import Any, Dict, List, Optional


def can_print(text: str) -> bool:
    """Whether stdout has every character of the text."""
    try:
        text.encode(getattr(sys.stdout, "encoding", None) or "utf-8")
        return True
    except UnicodeEncodeError:
        return False


def print_any_text() -> None:
    """Prints "?" for a character stdout does not have, such as an emoji in a Windows pipe, instead of ending the command with an error."""
    reconfigure = getattr(sys.stdout, "reconfigure", None)
    if reconfigure:
        reconfigure(errors="replace")


def fail(as_json: bool, code: str, message: str, exit_code: int = 1) -> int:
    """Reports a failure: one {"ok": false, "error": {"code", "message"}} line on stdout with --json, else the message on stderr."""
    if as_json:
        print(json.dumps({"ok": False, "error": {"code": code, "message": message}}))
    else:
        print(message, file=sys.stderr)
    return exit_code


def with_error(result: Dict[str, Any], code: str, message: Optional[str] = None) -> Dict[str, Any]:
    """Adds the shared error object to a failed check result."""
    if result.get("ok"):
        return result
    return {**result, "error": {"code": code, "message": message or result.get("message") or "Check failed."}}


class Parser(argparse.ArgumentParser):
    """An argparse parser whose usage errors follow the --json rules."""

    def __init__(self, *args: Any, argv: Optional[List[str]] = None, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self._as_json = "--json" in (argv if argv is not None else sys.argv[1:])

    def error(self, message: str) -> Any:  # type: ignore[override]
        if self._as_json:
            sys.exit(fail(True, "usage", message, 2))
        super().error(message)
