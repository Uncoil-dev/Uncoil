"""`uncoil check`: passes or fails a release's runs against limits so a CI job can stop a bad release."""

import argparse
import json
import math
import os
import re
import sys
from typing import Any, Dict, List, Optional
from urllib.parse import urlencode

from .doctor import REGION_HOSTS, _key_region
from .topics import _get

# 50 pages of 20 runs: enough for a release check, and it bounds the requests a CI job can make.
MAX_PAGES = 50


def percentile(values: List[float], p: float) -> Optional[float]:
    """Nearest-rank percentile (p in 0..100); None when the list is empty."""
    if not values:
        return None
    ordered = sorted(values)
    rank = max(1, math.ceil(p / 100 * len(ordered)))
    return ordered[min(rank, len(ordered)) - 1]


def _num(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def evaluate_check(runs: List[Dict[str, Any]], max_fail_rate: Optional[float] = None, max_p95: Optional[float] = None,
                   max_avg_cost: Optional[float] = None, max_cost_per_run: Optional[float] = None,
                   pass_when_no_runs: bool = False, allow_missing: bool = False) -> Dict[str, Any]:
    """Each run is a dict with `status`, `durationMs` and `totalCostUsd`. Returns {"pass", "runs", "failures"}; failures hold plain-language reasons."""
    failures: List[Dict[str, Any]] = []
    if not runs:
        if not pass_when_no_runs:
            failures.append({"metric": "runs", "actual": 0, "limit": 1, "reason": "no runs found to check"})
        return {"pass": not failures, "runs": 0, "failures": failures}

    fail_rate = sum(1 for r in runs if r.get("status") in ("error", "failed")) / len(runs)
    if max_fail_rate is not None and fail_rate > max_fail_rate:
        failures.append({"metric": "failRate", "actual": fail_rate, "limit": max_fail_rate, "reason": f"fail rate {fail_rate * 100:.1f}% is above {max_fail_rate * 100:.1f}%"})

    def no_data(metric: str, limit: float, what: str) -> None:
        if not allow_missing:
            failures.append({"metric": metric, "actual": None, "limit": limit, "noData": True, "reason": f"no data: no run reported {what}, so {metric} could not be checked"})

    p95 = percentile([r["durationMs"] for r in runs if _num(r.get("durationMs"))], 95)
    if max_p95 is not None and p95 is None:
        no_data("p95Latency", max_p95, "a duration")
    elif max_p95 is not None and p95 is not None and p95 > max_p95:
        failures.append({"metric": "p95Latency", "actual": p95, "limit": max_p95, "reason": f"p95 latency {p95:g}ms is above {max_p95:g}ms"})

    costs = [r["totalCostUsd"] for r in runs if _num(r.get("totalCostUsd"))]
    if not costs:
        if max_avg_cost is not None:
            no_data("avgCost", max_avg_cost, "a cost")
        if max_cost_per_run is not None:
            no_data("costPerRun", max_cost_per_run, "a cost")
    else:
        avg = sum(costs) / len(costs)
        if max_avg_cost is not None and avg > max_avg_cost:
            failures.append({"metric": "avgCost", "actual": avg, "limit": max_avg_cost, "reason": f"average cost ${avg:.4f} is above ${max_avg_cost:g}"})
        top = max(costs)
        if max_cost_per_run is not None and top > max_cost_per_run:
            failures.append({"metric": "costPerRun", "actual": top, "limit": max_cost_per_run, "reason": f"most expensive run ${top:.4f} is above ${max_cost_per_run:g}"})
    return {"pass": not failures, "runs": len(runs), "failures": failures}


def format_check(result: Dict[str, Any]) -> str:
    """A PASS or FAIL line with the run count, then one line per broken limit."""
    count = result["runs"]
    head = f"{'PASS' if result['pass'] else 'FAIL'}  {count} run{'' if count == 1 else 's'} checked"
    return "\n".join([head] + [f"  - {f['reason']}" for f in result["failures"]])


def run_check(api_key: Optional[str] = None, region: Optional[str] = None, host: Optional[str] = None,
              release: Optional[str] = None, since_minutes: int = 1440, **limits: Any) -> Dict[str, Any]:
    """Fetches the runs from the v1 runs API and evaluates them. Raises RuntimeError with a plain message when a request is rejected."""
    if not api_key:
        from . import load_uncoil_env
        load_uncoil_env()
    key = (api_key or os.environ.get("UNCOIL_API_KEY") or "").strip()
    if not key:
        raise RuntimeError("No API key was found. Set UNCOIL_API_KEY, run `uncoil login`, or pass --key.")
    env_region = (os.environ.get("UNCOIL_REGION") or "").strip().lower()
    wanted = region or (env_region if env_region in REGION_HOSTS else "") or _key_region(key) or "eu"
    target = (host or os.environ.get("UNCOIL_HOST") or REGION_HOSTS[wanted]).rstrip("/")
    runs: List[Dict[str, Any]] = []
    cursor = None
    for _ in range(MAX_PAGES):
        query = {"limit": "20", "sinceMinutes": str(since_minutes)}
        if release:
            query["release"] = release
        if cursor:
            query["cursor"] = cursor
        try:
            status, text = _get(f"{target}/api/v1/runs?{urlencode(query)}", key, 15.0)
        except Exception:
            raise RuntimeError(f"Could not reach {target}. Check your network and try again.")
        try:
            body = json.loads(text)
        except ValueError:
            body = {}
        if not 200 <= status < 300:
            raise RuntimeError((body.get("error") if isinstance(body, dict) else None) or f"Runs request failed (HTTP {status}).")
        runs.extend(body.get("runs") or [])
        cursor = body.get("next_cursor")
        if not cursor:
            break
    return evaluate_check(runs, **limits)


def _since(value: str) -> int:
    match = re.fullmatch(r"(\d+)([mhd])", value)
    minutes = int(match.group(1)) * {"m": 1, "h": 60, "d": 1440}[match.group(2)] if match else 0
    if not minutes or minutes > 10080:
        raise argparse.ArgumentTypeError("must look like 30m, 2h or 7d, and be at most 7d")
    return minutes


def _limit(top: float):
    def parse(value: str) -> float:
        try:
            n = float(value)
        except ValueError:
            n = -1.0
        if not math.isfinite(n) or n < 0 or n > top:
            raise argparse.ArgumentTypeError("must be a number from 0 to 1" if top == 1 else "must be a number of 0 or more")
        return n
    return parse


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="uncoil check", description="Pass or fail a release against limits on fail rate, p95 latency and cost. Exit code 0 pass, 1 fail, 2 bad usage or a rejected key.")
    parser.add_argument("--release", help="Only runs tagged with this release")
    parser.add_argument("--since", type=_since, help="Look back this long, like 30m, 2h or 7d (default 24h, at most 7d)")
    parser.add_argument("--max-fail-rate", type=_limit(1), help="Highest allowed share of failed runs, 0 to 1")
    parser.add_argument("--max-p95", type=_limit(math.inf), help="Highest allowed p95 duration in milliseconds")
    parser.add_argument("--max-avg-cost", type=_limit(math.inf), help="Highest allowed average cost per run in USD")
    parser.add_argument("--max-cost-per-run", type=_limit(math.inf), help="Highest allowed cost of any single run in USD")
    parser.add_argument("--allow-empty", action="store_true", help="Pass when no runs are found")
    parser.add_argument("--allow-missing", action="store_true", help="Pass a limit when no run reported that value (by default it fails as \"no data\")")
    parser.add_argument("--key", help="API key (default: UNCOIL_API_KEY)")
    parser.add_argument("--region", choices=["eu", "us"], help="Data region (default: UNCOIL_REGION, else from the key)")
    parser.add_argument("--host", help="Custom host (default: UNCOIL_HOST)")
    parser.add_argument("--json", action="store_true", help="Print the result as JSON")
    args = parser.parse_args(argv)  # a usage error exits with code 2
    if not args.release and args.since is None:
        parser.error("Pass --release <tag> or --since <window>.")
    try:
        result = run_check(args.key, args.region, args.host, args.release, args.since or 1440, max_fail_rate=args.max_fail_rate,
                           max_p95=args.max_p95, max_avg_cost=args.max_avg_cost, max_cost_per_run=args.max_cost_per_run,
                           pass_when_no_runs=args.allow_empty, allow_missing=args.allow_missing)
    except RuntimeError as error:
        print(str(error), file=sys.stderr)
        return 2
    print(json.dumps(result, indent=2) if args.json else format_check(result))
    return 0 if result["pass"] else 1
