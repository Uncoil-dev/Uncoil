"""`uncoil cost <run_id>`: shows what each step of one run cost and how much repeated identical calls wasted."""

import argparse
import json
import os
from typing import Any, Dict, List, Optional
from urllib.parse import quote

from .doctor import REGION_HOSTS, _key_region
from .topics import _get


def fetch_cost(run_id: str, api_key: Optional[str] = None, region: Optional[str] = None, host: Optional[str] = None, timeout: float = 15.0) -> Dict[str, Any]:
    """Reads the run's cost breakdown. Raises RuntimeError with a plain message on failure."""
    if not api_key:
        from . import load_uncoil_env
        load_uncoil_env()
    key = (api_key or os.environ.get("UNCOIL_API_KEY") or os.environ.get("TRACIFY_API_KEY") or "").strip()
    if not key:
        raise RuntimeError("No API key was found. Set UNCOIL_API_KEY, run `uncoil login`, or pass --key.")
    env_region = (os.environ.get("UNCOIL_REGION") or os.environ.get("TRACIFY_REGION") or "").strip().lower()
    wanted = region or (env_region if env_region in REGION_HOSTS else "") or _key_region(key) or "eu"
    target = (host or os.environ.get("UNCOIL_HOST") or os.environ.get("TRACIFY_HOST") or REGION_HOSTS[wanted]).rstrip("/")
    try:
        status, text = _get(f"{target}/api/v1/runs/{quote(run_id, safe='')}/cost", key, timeout)
    except Exception:
        raise RuntimeError(f"Could not reach {target}. Check your connection, region and UNCOIL_HOST.")
    try:
        body = json.loads(text)
    except ValueError:
        body = {}
    if not 200 <= status < 300:
        if status == 404:
            raise RuntimeError(f"Run {run_id} was not found in this project.")
        message = body.get("error") if isinstance(body, dict) else None
        raise RuntimeError(message or f"Cost request failed (HTTP {status}).")
    return body


def _usd(value: float) -> str:
    return f"${value:.4f}" if 0 < value < 0.01 else f"${value:.2f}"


def format_cost(result: Dict[str, Any]) -> str:
    """Prints the costliest steps (up to 10) and how much repeated identical calls cost."""
    steps: List[Dict[str, Any]] = result.get("steps") or []
    run_id = result.get("runId")
    if not steps:
        return f"Run {run_id} has no cost recorded."
    top = sorted(steps, key=lambda s: s["costUsd"], reverse=True)[:10]
    lines = [f"Run {run_id} cost {_usd(result['totalUsd'])}", "", "  Cost      Share  Step"]
    for step in top:
        share = f"{round(step['share'] * 100)}%"
        lines.append(f"  {_usd(step['costUsd']).ljust(8)}  {share.rjust(4)}  {step['name']}{' (repeat)' if step.get('repeated') else ''}")
    if len(steps) > len(top):
        lines.append(f"  …and {len(steps) - len(top)} cheaper steps")
    wasted = result.get("wastedUsd") or 0
    lines.append("")
    lines.append(f"Wasted on repeated identical calls: {_usd(wasted)} ({round((result.get('wastedShare') or 0) * 100)}% of the run)" if wasted > 0 else "No repeated identical calls.")
    return "\n".join(lines)


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="uncoil cost", description="Shows what each step of one run cost and how much repeated identical calls wasted.")
    parser.add_argument("run_id", help="The run to look at")
    parser.add_argument("--key", help="API key (default: UNCOIL_API_KEY)")
    parser.add_argument("--region", choices=["eu", "us"], help="Data region (default: UNCOIL_REGION, else from the key)")
    parser.add_argument("--host", help="Custom host (default: UNCOIL_HOST)")
    parser.add_argument("--json", action="store_true", help="Print the result as JSON")
    args = parser.parse_args(argv)
    try:
        result = fetch_cost(args.run_id, args.key, args.region, args.host)
    except RuntimeError as error:
        print(error)
        return 1
    print(json.dumps(result, indent=2) if args.json else format_cost(result))
    return 0
