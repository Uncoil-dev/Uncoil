"""`uncoil topics`: lists the project's topics with its API key."""

import json
import os
from typing import Any, Dict, List, Optional

from ._cli import Parser, fail, with_error
from .doctor import REGION_HOSTS, _key_region


def _get(url: str, key: str, timeout: float):
    """Returns (status, body text); raises on network trouble. Uses httpx or requests, whichever is installed."""
    headers = {"Authorization": f"Bearer {key}"} if key else {}
    response: Any
    try:
        import httpx
        response = httpx.get(url, headers=headers, timeout=timeout, follow_redirects=False)
    except ImportError:
        import requests
        response = requests.get(url, headers=headers, timeout=timeout, allow_redirects=False)
    return response.status_code, response.text


def fetch_topics(api_key: Optional[str] = None, region: Optional[str] = None, host: Optional[str] = None, timeout: float = 15.0) -> Dict[str, Any]:
    """Reads the topics endpoint. Raises RuntimeError with the server's message on failure."""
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
        status, text = _get(f"{target}/api/sdk/topics", key, timeout)
    except Exception as error:
        raise RuntimeError(f"Could not reach {target}: {error}")
    try:
        body = json.loads(text)
    except ValueError:
        body = {}
    if not 200 <= status < 300:
        message = body.get("error") if isinstance(body, dict) else None
        raise RuntimeError(message or f"Topics request failed (HTTP {status}).")
    return body


def format_topics(result: Dict[str, Any]) -> str:
    topics: List[Dict[str, Any]] = result.get("topics") or []
    if not topics:
        return "No topics yet. Send some traces first."
    width = max(len("TOPIC"), *(len(str(t["name"])) for t in topics))
    lines = [f"{'TOPIC'.ljust(width)}  {'COUNT':>5}  ERROR RATE"]
    for t in topics:
        lines.append(f"{str(t['name']).ljust(width)}  {t['count']:>5}  {round(t['errorRate'] * 100)}%")
    if result.get("sampled"):
        lines.append("Only the newest traces were grouped.")
    return "\n".join(lines)


def main(argv: Optional[List[str]] = None) -> int:
    parser = Parser(argv=argv, prog="uncoil topics", description="Lists your project's topics.")
    parser.add_argument("--key", help="API key (default: UNCOIL_API_KEY)")
    parser.add_argument("--region", choices=["eu", "us"], help="Data region (default: UNCOIL_REGION, else from the key)")
    parser.add_argument("--host", help="Custom host (default: UNCOIL_HOST)")
    parser.add_argument("--json", action="store_true", help="Print the result as JSON")
    args = parser.parse_args(argv)
    try:
        result = fetch_topics(args.key, args.region, args.host)
    except RuntimeError as error:
        return fail(args.json, "topics_failed", str(error))
    print(json.dumps(result, indent=2) if args.json else format_topics(result))
    return 0
