"""`uncoil report <run_id>`: prints a Markdown postmortem of one run to paste into an issue or PR."""

import argparse
import json
import os
import re
import sys
from typing import Any, Dict, List, Optional
from urllib.parse import quote

from .doctor import REGION_HOSTS, _key_region
from .open_command import dashboard_url
from .topics import _get

_ERROR_LIMIT = 500
_IO_LIMIT = 2048


def _trim(text: str, limit: int) -> str:
    return text if len(text) <= limit else f"{text[:limit]}… (trimmed)"


def _fence(text: str) -> str:
    longest = max([2] + [len(m) for m in re.findall(r"`+", text)])
    ticks = "`" * (longest + 1)
    return f"{ticks}\n{text}\n{ticks}"


def _duration(ms: float) -> str:
    return f"{round(ms)}ms" if ms < 1000 else f"{ms / 1000:.1f}s"


def format_report(run: Dict[str, Any], failure: Optional[Dict[str, Any]], link: str, io: Optional[Dict[str, str]] = None) -> str:
    """Turns one run (and its first failing step, when there is one) into a Markdown postmortem."""
    lines = [f"# Postmortem: {run['name']}", ""]
    lines.append(f"- **Run:** [{run['runId']}]({link})")
    lines.append(f"- **Status:** {run['status']}")
    lines.append(f"- **Duration:** {_duration(run['durationMs'])}")
    lines.append(f"- **Cost:** ${run['totalCostUsd']:.4f}")
    lines.append(f"- **Steps:** {run['spanCount']}")
    if run["status"] != "failed":
        return "\n".join(lines) + "\n\nThis run did not fail.\n"
    lines += ["", "## What failed", ""]
    if failure:
        path = " › ".join([*(failure.get("parentChain") or []), failure["stepName"]])
        lines.append(f"Step {failure['stepIndex'] + 1} ({failure['stepType']}): `{path}`")
    else:
        lines.append("The run recorded an error; the failing step was not reported by this host.")
    message = (failure or {}).get("errorMessage") or run.get("firstError")
    error_type = (failure or {}).get("errorType")
    lines += ["", "## Error", ""]
    if message or error_type:
        heading = f"{error_type}\n" if error_type else ""
        lines.append(_fence(_trim(f"{heading}{message or ''}".strip(), _ERROR_LIMIT)))
    else:
        lines.append("No error message was recorded.")
    fix = (failure or {}).get("knownFix") or (failure or {}).get("known_fix")
    if fix:
        lines += ["", "## Known fix", "", fix]
    if io:
        lines += ["", "## Failing step input", "", _fence(_trim(io["input"], _IO_LIMIT)),
                  "", "## Failing step output", "", _fence(_trim(io["output"], _IO_LIMIT))]
    return "\n".join(lines) + "\n"


def _load(url: str, key: str, timeout: float) -> Any:
    try:
        status, text = _get(url, key, timeout)
    except Exception:
        raise RuntimeError("Could not reach the host. Check your connection and try again.")
    return status, text


def run_report(run_id: str, api_key: Optional[str] = None, region: Optional[str] = None, host: Optional[str] = None,
               include_io: bool = False, timeout: float = 15.0) -> str:
    """Fetches a run and returns its Markdown postmortem. Raises RuntimeError with a plain message on failure."""
    if not api_key:
        from . import load_uncoil_env
        load_uncoil_env()
    key = (api_key or os.environ.get("UNCOIL_API_KEY") or os.environ.get("TRACIFY_API_KEY") or "").strip()
    if not key:
        raise RuntimeError("No API key was found. Set UNCOIL_API_KEY, run `uncoil login`, or pass --key.")
    env_region = (os.environ.get("UNCOIL_REGION") or os.environ.get("TRACIFY_REGION") or "").strip().lower()
    wanted = region or (env_region if env_region in REGION_HOSTS else "") or _key_region(key) or "eu"
    target = (host or os.environ.get("UNCOIL_HOST") or os.environ.get("TRACIFY_HOST") or REGION_HOSTS[wanted]).rstrip("/")
    rid = quote(run_id, safe="")
    status, text = _load(f"{target}/api/v1/runs/{rid}", key, timeout)
    if status == 404:
        raise RuntimeError(f"Run {run_id} was not found in this project.")
    if status in (401, 403):
        raise RuntimeError("The host rejected this API key. Check the key and region.")
    if not 200 <= status < 300:
        raise RuntimeError(f"Could not load the run (HTTP {status}).")
    body = json.loads(text)
    failure = body.get("failure")
    io = None
    if include_io and body["run"]["status"] == "failed":
        spans_status, spans_text = _load(f"{target}/api/v1/runs/{rid}/spans?limit=500", key, timeout)
        if 200 <= spans_status < 300:
            spans: List[Dict[str, Any]] = json.loads(spans_text).get("spans") or []
            bad = next((s for s in spans if failure and s["spanId"] == failure["stepId"]), None) or next((s for s in spans if s.get("errorType")), None)
            if bad:
                io = {"input": bad.get("input") or "", "output": bad.get("output") or ""}
    return format_report(body["run"], failure, dashboard_url(run_id, wanted, target), io)


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="uncoil report", description="Prints a Markdown postmortem of one run (failed step, error, cost, duration, link) to paste into an issue or PR. No payloads unless --include-io.")
    parser.add_argument("run_id", help="The run id")
    parser.add_argument("--include-io", action="store_true", help="Add the failing step's input and output, each trimmed to 2 KB")
    parser.add_argument("--key", help="API key (default: UNCOIL_API_KEY)")
    parser.add_argument("--region", choices=["eu", "us"], help="Data region (default: UNCOIL_REGION, else from the key)")
    parser.add_argument("--host", help="Custom host (default: UNCOIL_HOST)")
    args = parser.parse_args(argv)
    try:
        print(run_report(args.run_id, args.key, args.region, args.host, args.include_io))
    except RuntimeError as error:
        print(str(error), file=sys.stderr)
        return 1
    return 0
