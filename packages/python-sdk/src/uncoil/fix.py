"""`uncoil fix`: saves a note on what fixed a failed run."""

import argparse
import json
import os
import sys
from typing import Any, Dict, List, Optional

from ._tls import trusted
from .doctor import REGION_HOSTS, _key_region

FIX_NOTE_LIMIT = 500


def _post(url: str, key: str, payload: Dict[str, Any], timeout: float):
    """Returns (status, body text); raises on network trouble. Uses httpx or requests, whichever is installed."""
    headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    try:
        import httpx
        sent = httpx.post(url, headers=headers, json=payload, timeout=timeout, follow_redirects=False, verify=trusted())
        return sent.status_code, sent.text
    except ImportError:
        import requests
        fallback = requests.post(url, headers=headers, json=payload, timeout=timeout, allow_redirects=False)
        return fallback.status_code, fallback.text


def run_fix(run_id: str, note: str, api_key: Optional[str] = None, region: Optional[str] = None, host: Optional[str] = None, timeout: float = 10.0) -> Dict[str, Any]:
    """Saves the note. The server finds the failure's fingerprint from the run's first failing step.

    Raises RuntimeError with a readable message on failure.
    """
    if not api_key:
        from . import load_uncoil_env
        load_uncoil_env()
    key = (api_key or os.environ.get("UNCOIL_API_KEY") or "").strip()
    if not key:
        raise RuntimeError("No API key was found. Set UNCOIL_API_KEY, run `uncoil login`, or pass --key.")
    trimmed = note.strip()
    if not trimmed:
        raise RuntimeError('The fix note is empty. Usage: uncoil fix <runId> "what fixed it"')
    if len(trimmed) > FIX_NOTE_LIMIT:
        raise RuntimeError(f"The fix note is {len(trimmed)} characters; the limit is {FIX_NOTE_LIMIT}.")
    env_region = (os.environ.get("UNCOIL_REGION") or "").strip().lower()
    wanted = region or (env_region if env_region in REGION_HOSTS else "") or _key_region(key) or "eu"
    target = (host or os.environ.get("UNCOIL_HOST") or REGION_HOSTS[wanted]).rstrip("/")
    try:
        status, text = _post(f"{target}/api/v1/fixes", key, {"runId": run_id, "note": trimmed}, timeout)
    except Exception:
        raise RuntimeError(f"Could not reach {target}. Check your connection, region and UNCOIL_HOST.")
    try:
        body = json.loads(text)
    except ValueError:
        body = {}
    if not isinstance(body, dict):
        body = {}
    if status in (401, 403):
        raise RuntimeError("The host rejected this API key. Check the key and region.")
    if status == 404:
        raise RuntimeError(body.get("error") or f"Run {run_id} was not found in this project.")
    if not 200 <= status < 300:
        raise RuntimeError(body.get("error") or f"Saving the fix failed (HTTP {status}).")
    return {"runId": run_id, "fingerprint": body.get("fingerprint"), "note": trimmed}


def format_fix(result: Dict[str, Any]) -> str:
    suffix = f" (failure {result['fingerprint']})" if result.get("fingerprint") else ""
    return f"Saved. The next run that fails the same way will show this note.{suffix}"


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="uncoil fix", description="Saves a note on what fixed a failed run; later runs that fail the same way show it.")
    parser.add_argument("run_id", help="The failed run's id")
    parser.add_argument("note", help="What fixed it (up to 500 characters; put it in quotes)")
    parser.add_argument("--key", help="API key (default: UNCOIL_API_KEY)")
    parser.add_argument("--region", choices=["eu", "us"], help="Data region (default: UNCOIL_REGION, else from the key)")
    parser.add_argument("--host", help="Custom host (default: UNCOIL_HOST)")
    parser.add_argument("--json", action="store_true", help="Print the result as JSON")
    args = parser.parse_args(argv)
    try:
        result = run_fix(args.run_id, args.note, args.key, args.region, args.host)
    except RuntimeError as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(result) if args.json else format_fix(result))
    return 0
