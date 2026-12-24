"""`uncoil guard simulate`: replays recent runs against a cost cap and/or step limit. Read-only."""

import argparse
import json
import os
import sys
from typing import Any, Dict, List, Optional
from urllib.error import URLError
from urllib.parse import quote

from .doctor import REGION_HOSTS, _key_region
from .topics import _get


def simulate_guard(runs: List[Dict[str, Any]], max_cost_usd: Optional[float] = None, max_steps: Optional[int] = None) -> Dict[str, Any]:
    """Stops each run at whichever limit it would have reached first. Run summaries carry totals only, so spend is assumed to grow evenly across steps and the avoided spend is the cost after that point."""
    stops: List[Dict[str, Any]] = []
    for run in runs:
        cost = run["totalCostUsd"]
        steps = run["spanCount"]
        cost_share = max_cost_usd / cost if max_cost_usd is not None and cost > max_cost_usd else 1.0
        step_share = max_steps / steps if max_steps is not None and steps > max_steps else 1.0
        share = min(cost_share, step_share)
        if share >= 1:
            continue
        stops.append({"runId": run["runId"], "name": run["name"], "costUsd": cost, "steps": steps, "avoidedUsd": cost * (1 - share),
                      "reason": "cost cap" if cost_share <= step_share else "step limit"})
    stops.sort(key=lambda stop: stop["avoidedUsd"], reverse=True)
    return {"runs": len(runs), "stopped": len(stops), "avoidedUsd": sum(stop["avoidedUsd"] for stop in stops), "costliest": stops[:3]}


def format_simulation(result: Dict[str, Any]) -> str:
    lines = [f"Would have stopped {result['stopped']} of {result['runs']} runs, estimated spend avoided ${result['avoidedUsd']:.2f}."]
    if result["costliest"]:
        lines += ["", "Costliest stops:"]
        for stop in result["costliest"]:
            lines.append(f"  ${stop['avoidedUsd']:.2f} avoided  {stop['name']}  {stop['steps']} steps, ${stop['costUsd']:.2f} total  ({stop['reason']})  {stop['runId']}")
    return "\n".join(lines)


def run_guard_simulate(max_cost_usd: Optional[float] = None, max_steps: Optional[int] = None, last: int = 100,
                       api_key: Optional[str] = None, region: Optional[str] = None, host: Optional[str] = None) -> Dict[str, Any]:
    """Fetches the newest runs through the read-only runs API and simulates the rules over them. Raises RuntimeError with a plain message on failure."""
    if max_cost_usd is None and max_steps is None:
        raise RuntimeError("Give at least one rule: --max-cost <usd> or --max-steps <n>.")
    if not api_key:
        from . import load_uncoil_env
        load_uncoil_env()
    key = (api_key or os.environ.get("UNCOIL_API_KEY") or "").strip()
    if not key:
        raise RuntimeError("No API key was found. Set UNCOIL_API_KEY, run `npx @uncoil.dev/sdk login`, or pass --key.")
    env_region = (os.environ.get("UNCOIL_REGION") or "").strip().lower()
    wanted = region or (env_region if env_region in REGION_HOSTS else "") or _key_region(key) or "eu"
    target = (host or os.environ.get("UNCOIL_HOST") or REGION_HOSTS[wanted]).rstrip("/")
    want = min(max(last, 1), 500)
    runs: List[Dict[str, Any]] = []
    cursor = None
    while len(runs) < want:
        query = "limit=20&sinceMinutes=10080" + (f"&cursor={quote(cursor, safe='')}" if cursor else "")
        try:
            status, text = _get(f"{target}/api/v1/runs?{query}", key, 15.0)
        except (URLError, OSError):
            raise RuntimeError(f"Could not reach {target}. Check your connection or UNCOIL_HOST.") from None
        try:
            body = json.loads(text)
        except ValueError:
            body = {}
        if not 200 <= status < 300:
            raise RuntimeError((body.get("error") if isinstance(body, dict) else None) or f"Runs request failed (HTTP {status}).")
        page = body.get("runs") or []
        runs.extend(page)
        cursor = body.get("next_cursor")
        if not cursor or not page:
            break
    return simulate_guard(runs[:want], max_cost_usd, max_steps)


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="uncoil guard simulate", description="Replays your recent runs against a cost cap and/or step limit. Read-only.")
    parser.add_argument("--max-cost", type=float, help="Stop a run once it has spent this many US dollars")
    parser.add_argument("--max-steps", type=int, help="Stop a run once it has taken this many steps")
    parser.add_argument("--last", type=int, default=100, help="How many recent runs to replay (default 100, max 500)")
    parser.add_argument("--key", help="API key (default: UNCOIL_API_KEY)")
    parser.add_argument("--region", choices=["eu", "us"], help="Data region (default: UNCOIL_REGION, else from the key)")
    parser.add_argument("--host", help="Custom host (default: UNCOIL_HOST)")
    parser.add_argument("--json", action="store_true", help="Print the result as JSON")
    args = parser.parse_args(argv)
    if args.max_cost is not None and args.max_cost < 0:
        print("--max-cost must be a number of dollars, 0 or more.", file=sys.stderr)
        return 2
    if args.max_steps is not None and args.max_steps < 1:
        print("--max-steps must be a whole number, 1 or more.", file=sys.stderr)
        return 2
    if not 1 <= args.last <= 500:
        print("--last must be a whole number from 1 to 500.", file=sys.stderr)
        return 2
    try:
        result = run_guard_simulate(args.max_cost, args.max_steps, args.last, args.key, args.region, args.host)
    except RuntimeError as error:
        print(str(error), file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2) if args.json else format_simulation(result))
    return 0
