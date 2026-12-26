"""`uncoil tail`: prints recent runs, then each new run as it arrives."""

import json
import os
import re
import time
from typing import Any, Dict, List, Optional

from ._cli import Parser, fail, with_error
from .doctor import REGION_HOSTS, _key_region
from .topics import _get


def format_run(run: Dict[str, Any]) -> str:
    """One line per run: start time (UTC), status, name, duration, cost and run id. A failed run adds its first error below."""
    match = re.search(r"T(\d\d:\d\d:\d\d)", run["startedAt"])
    started = match.group(1) if match else run["startedAt"]
    millis = run["durationMs"]
    duration = f"{round(millis)}ms" if millis < 1000 else f"{millis / 1000:.1f}s"
    failed = run["status"] == "failed"
    line = f"{started}  {('FAILED' if failed else 'ok').ljust(6)}  {run['name']}  {duration}  ${run['totalCostUsd']:.4f}  {run['runId']}"
    return f"{line}\n          {run['firstError']}" if failed and run.get("firstError") else line


def run_tail(api_key: Optional[str] = None, region: Optional[str] = None, host: Optional[str] = None,
             interval: float = 3.0, as_json: bool = False, out=print) -> None:
    """Prints the newest runs, then polls and prints each new run once until interrupted. Raises RuntimeError with a plain message when the request is rejected."""
    if not api_key:
        from . import load_uncoil_env
        load_uncoil_env()
    key = (api_key or os.environ.get("UNCOIL_API_KEY") or os.environ.get("TRACIFY_API_KEY") or "").strip()
    if not key:
        raise RuntimeError("No API key was found. Set UNCOIL_API_KEY, run `uncoil login`, or pass --key.")
    env_region = (os.environ.get("UNCOIL_REGION") or os.environ.get("TRACIFY_REGION") or "").strip().lower()
    wanted = region or (env_region if env_region in REGION_HOSTS else "") or _key_region(key) or "eu"
    target = (host or os.environ.get("UNCOIL_HOST") or os.environ.get("TRACIFY_HOST") or REGION_HOSTS[wanted]).rstrip("/")
    seen = set()
    while True:
        try:
            status, text = _get(f"{target}/api/v1/runs?limit=20&sinceMinutes=60", key, 15.0)
        except Exception:
            status, text = 0, ""  # A dropped connection should not end a long-running tail; try again on the next poll.
        if status in (400, 401, 403):
            try:
                body = json.loads(text)
            except ValueError:
                body = {}
            raise RuntimeError((body.get("error") if isinstance(body, dict) else None) or f"Runs request failed (HTTP {status}).")
        if 200 <= status < 300:
            try:
                runs: List[Dict[str, Any]] = json.loads(text).get("runs") or []
            except (ValueError, AttributeError):
                runs = []
            # The API returns newest first; print oldest first so the newest run ends up at the bottom.
            for run in reversed(runs):
                if run["runId"] in seen:
                    continue
                seen.add(run["runId"])
                out(json.dumps(run) if as_json else format_run(run))
        time.sleep(interval)


def main(argv: Optional[List[str]] = None) -> int:
    parser = Parser(argv=argv, prog="uncoil tail", description="Prints runs from the last hour, then each new run as it arrives. Ctrl+C stops.")
    parser.add_argument("--key", help="API key (default: UNCOIL_API_KEY)")
    parser.add_argument("--region", choices=["eu", "us"], help="Data region (default: UNCOIL_REGION, else from the key)")
    parser.add_argument("--host", help="Custom host (default: UNCOIL_HOST)")
    parser.add_argument("--json", action="store_true", help="Print one JSON object per run")
    args = parser.parse_args(argv)
    try:
        run_tail(args.key, args.region, args.host, as_json=args.json, out=lambda line: print(line, flush=True))
    except KeyboardInterrupt:
        return 0
    except RuntimeError as error:
        return fail(args.json, "tail_failed", str(error))
    return 0
