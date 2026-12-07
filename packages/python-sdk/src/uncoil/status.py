"""`uncoil status`: shows the project, key prefix and host in use, and whether the host accepts the key."""

import json
import os
import re
from typing import Any, Dict, List, Optional

from ._cli import Parser, fail, with_error
from .doctor import REGION_HOSTS, _key_region
from .topics import _get


def mask_key(key: str) -> str:
    """Shows enough of a key to tell two keys apart without revealing it."""
    parts = re.match(r"^((?:uncoil|tracify)_sk_live_(?:us_|eu_)?)(.*)$", key)
    head, rest = (parts.group(1), parts.group(2)) if parts else ("", key)
    return f"{head}{rest[:4]}…"


def run_status(api_key: Optional[str] = None, region: Optional[str] = None, host: Optional[str] = None, timeout: float = 10.0) -> Dict[str, Any]:
    """Reports the local configuration and checks the host with the key. Never raises."""
    if not api_key:
        from . import load_uncoil_env
        load_uncoil_env()
    key = (api_key or os.environ.get("UNCOIL_API_KEY") or os.environ.get("TRACIFY_API_KEY") or "").strip()
    env_region = (os.environ.get("UNCOIL_REGION") or os.environ.get("TRACIFY_REGION") or "").strip().lower()
    wanted = region or (env_region if env_region in REGION_HOSTS else "") or _key_region(key) or "eu"
    target = (host or os.environ.get("UNCOIL_HOST") or os.environ.get("TRACIFY_HOST") or REGION_HOSTS[wanted]).rstrip("/")
    base: Dict[str, Any] = {
        "projectId": (os.environ.get("UNCOIL_PROJECT_ID") or "").strip() or None,
        "keyPrefix": mask_key(key) if key else None,
        "region": wanted,
        "host": target,
    }
    unreachable = {**base, "ok": False, "reachable": False, "keyAccepted": None, "runsLast24h": None,
                   "message": f"Could not reach {target}. Check your connection, region and UNCOIL_HOST."}
    if not key:
        try:
            status, _ = _get(f"{target}/api/health/region", "", timeout)
        except Exception:
            return unreachable
        return {**base, "ok": False, "reachable": 200 <= status < 300, "keyAccepted": None, "runsLast24h": None,
                "message": "No API key was found. Set UNCOIL_API_KEY, run `uncoil login`, or pass --key."}
    try:
        status, text = _get(f"{target}/api/v1/runs?limit=1&sinceMinutes=1440", key, timeout)
    except Exception:
        return unreachable
    if status in (401, 403):
        return {**base, "ok": False, "reachable": True, "keyAccepted": False, "runsLast24h": None,
                "message": "The host rejected this API key. Check the key and region."}
    if not 200 <= status < 300:
        return {**base, "ok": False, "reachable": True, "keyAccepted": None, "runsLast24h": None,
                "message": f"Status check failed (HTTP {status})."}
    try:
        runs = json.loads(text).get("runs")
    except (ValueError, AttributeError):
        runs = None
    return {**base, "ok": True, "reachable": True, "keyAccepted": True,
            "runsLast24h": len(runs) if isinstance(runs, list) else None, "message": "Connected."}


def format_status(report: Dict[str, Any]) -> str:
    lines: List[str] = [
        f"Project   {report['projectId'] or 'not set (UNCOIL_PROJECT_ID)'}",
        f"API key   {report['keyPrefix'] or 'none'}",
        f"Host      {report['host']} ({report['region']})",
        f"Reachable {'yes' if report['reachable'] else 'no'}",
    ]
    if report["keyAccepted"] is not None:
        lines.append(f"Key       {'accepted' if report['keyAccepted'] else 'rejected'}")
    if report["runsLast24h"] is not None:
        lines.append("Runs      " + ("traces arrived in the last 24 hours" if report["runsLast24h"] > 0 else "no traces in the last 24 hours"))
    lines.append(report["message"])
    return "\n".join(lines)


def main(argv: Optional[List[str]] = None) -> int:
    parser = Parser(argv=argv, prog="uncoil status", description="Shows the project, key prefix and host in use, and whether the host accepts the key.")
    parser.add_argument("--key", help="API key (default: UNCOIL_API_KEY)")
    parser.add_argument("--region", choices=["eu", "us"], help="Data region (default: UNCOIL_REGION, else from the key)")
    parser.add_argument("--host", help="Custom host (default: UNCOIL_HOST)")
    parser.add_argument("--json", action="store_true", help="Print the result as JSON")
    args = parser.parse_args(argv)
    report = run_status(args.key, args.region, args.host)
    print(json.dumps(with_error(report, "status_failed"), indent=2) if args.json else format_status(report))
    return 0 if report["ok"] else 1
