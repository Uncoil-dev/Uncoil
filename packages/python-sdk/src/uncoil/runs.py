"""`uncoil runs`: lists recent runs, newest first, or only the failed ones."""

import argparse
import json
import os
import re
import sys
from typing import Any, Dict, List, Optional

from .doctor import REGION_HOSTS, _key_region
from .topics import _get

_UNITS = {"m": 1, "h": 60, "d": 1440}


def parse_since(value: str) -> Optional[int]:
    """Turns "30m", "24h" or "7d" into minutes, or None when it is not a window the API accepts (1 minute to 7 days)."""
    match = re.fullmatch(r"(\d+)([mhd])", value.strip().lower())
    if not match:
        return None
    minutes = int(match.group(1)) * _UNITS[match.group(2)]
    return minutes if 1 <= minutes <= 10080 else None


def _trim(text: str, limit: int = 100) -> str:
    return text if len(text) <= limit else f"{text[:limit - 1]}…"


def format_runs(runs: List[Dict[str, Any]]) -> str:
    """One line per run: date and time (UTC), status, duration, cost, run id and name, with the first error of a failed run trimmed below."""
    if not runs:
        return "No runs in this window."
    lines = []
    for run in runs:
        when = run["startedAt"][:16].replace("T", " ")
        millis = run["durationMs"]
        duration = f"{round(millis)}ms" if millis < 1000 else f"{millis / 1000:.1f}s"
        failed = run["status"] == "failed"
        line = f"{when}  {('FAILED' if failed else 'ok').ljust(6)}  {duration.rjust(7)}  ${run['totalCostUsd']:.4f}  {run['runId']}  {run['name']}"
        if failed and run.get("firstError"):
            line += f"\n  {_trim(' '.join(run['firstError'].split()))}"
        lines.append(line)
    return "\n".join(lines)


def fetch_runs(api_key: Optional[str] = None, region: Optional[str] = None, host: Optional[str] = None,
               failed: bool = False, since: str = "24h", limit: int = 20, timeout: float = 15.0) -> List[Dict[str, Any]]:
    """Reads recent runs, newest first. Raises RuntimeError with a plain message when the request is rejected."""
    if not api_key:
        from . import load_uncoil_env
        load_uncoil_env()
    key = (api_key or os.environ.get("UNCOIL_API_KEY") or os.environ.get("TRACIFY_API_KEY") or "").strip()
    if not key:
        raise RuntimeError("No API key was found. Set UNCOIL_API_KEY, run `uncoil login`, or pass --key.")
    minutes = parse_since(since)
    if minutes is None:
        raise RuntimeError("--since must look like 30m, 24h or 7d (1 minute to 7 days).")
    if not 1 <= limit <= 20:
        raise RuntimeError("--limit must be a whole number from 1 to 20.")
    env_region = (os.environ.get("UNCOIL_REGION") or os.environ.get("TRACIFY_REGION") or "").strip().lower()
    wanted = region or (env_region if env_region in REGION_HOSTS else "") or _key_region(key) or "eu"
    target = (host or os.environ.get("UNCOIL_HOST") or os.environ.get("TRACIFY_HOST") or REGION_HOSTS[wanted]).rstrip("/")
    query = f"limit={limit}&sinceMinutes={minutes}&status={'failed' if failed else 'any'}"
    try:
        status, text = _get(f"{target}/api/v1/runs?{query}", key, timeout)
    except Exception:
        raise RuntimeError(f"Could not reach {target}. Check your connection and try again.")
    if not 200 <= status < 300:
        try:
            body = json.loads(text)
        except ValueError:
            body = {}
        raise RuntimeError((body.get("error") if isinstance(body, dict) else None) or f"Runs request failed (HTTP {status}).")
    return json.loads(text).get("runs") or []


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="uncoil runs", description="Lists recent runs, or only failed ones, with cost, duration and the first error.")
    parser.add_argument("--failed", action="store_true", help="Only failed runs")
    parser.add_argument("--since", default="24h", help="Look-back window: 30m, 24h or 7d (default 24h)")
    parser.add_argument("--limit", type=int, default=20, help="Number of runs, 1 to 20 (default 20)")
    parser.add_argument("--key", help="API key (default: UNCOIL_API_KEY)")
    parser.add_argument("--region", choices=["eu", "us"], help="Data region (default: UNCOIL_REGION, else from the key)")
    parser.add_argument("--host", help="Custom host (default: UNCOIL_HOST)")
    parser.add_argument("--json", action="store_true", help="Print the runs as a JSON array")
    args = parser.parse_args(argv)
    try:
        runs = fetch_runs(args.key, args.region, args.host, args.failed, args.since, args.limit)
    except RuntimeError as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(runs, indent=2) if args.json else format_runs(runs))
    return 0
