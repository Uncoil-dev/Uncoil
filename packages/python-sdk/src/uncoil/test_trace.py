"""`uncoil test-trace`: sends one small 3-step run and prints the link to it in the dashboard."""

import json
import os
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from ._cli import Parser, fail, with_error
from .doctor import REGION_HOSTS, _get_json, _key_region, _request, format_report, run_doctor
from .open_command import dashboard_url


def run_test_trace(api_key: Optional[str] = None, region: Optional[str] = None, host: Optional[str] = None, timeout: float = 10.0) -> Dict[str, Any]:
    """Sends a model call, a tool call and a final answer as one run. Never raises; returns {"ok", "runId", "url", "message"}."""
    if not api_key:
        from . import load_uncoil_env
        load_uncoil_env()
    key = (api_key or os.environ.get("UNCOIL_API_KEY") or os.environ.get("TRACIFY_API_KEY") or "").strip()
    env_region = (os.environ.get("UNCOIL_REGION") or os.environ.get("TRACIFY_REGION") or "").strip().lower()
    chosen = region or (env_region if env_region in REGION_HOSTS else "") or _key_region(key) or "eu"
    target = (host or os.environ.get("UNCOIL_HOST") or os.environ.get("TRACIFY_HOST") or REGION_HOSTS[chosen]).rstrip("/")

    def diagnose(reason: str) -> Dict[str, Any]:
        report = run_doctor(key or None, region, host, send=False, timeout=timeout)
        return {"ok": False, "runId": None, "url": None, "message": f"{reason}\n\n{format_report(report)}"}

    if not key:
        return diagnose("No test trace was sent: there is no API key.")

    run_id = f"test_trace_{uuid.uuid4().hex[:16]}"
    start = datetime.now(timezone.utc)

    def at(offset_ms: int) -> str:
        return (start + timedelta(milliseconds=offset_ms)).isoformat().replace("+00:00", "Z")

    base = {"runId": run_id, "traceName": "Uncoil test trace", "tags": ["uncoil-test-trace"], "metadata": {"source": "uncoil test-trace", "sdk": "python"}}
    llm_id = f"{run_id}_llm"
    spans: List[Dict[str, Any]] = [
        {**base, "spanId": llm_id, "spanType": "llm_call", "modelId": "uncoil-test", "createdAt": at(0), "latencyMs": 420, "inputTokens": 24, "outputTokens": 12,
         "input": "What is the weather in Oslo?", "output": "I should call the weather tool."},
        {**base, "spanId": f"{run_id}_tool", "parentSpanId": llm_id, "spanType": "tool_call", "toolName": "get_weather", "createdAt": at(420), "latencyMs": 180,
         "input": {"city": "Oslo"}, "output": {"tempC": 4, "sky": "clear"}},
        {**base, "spanId": f"{run_id}_final", "parentSpanId": llm_id, "spanType": "run_end", "toolName": "final_answer", "createdAt": at(600), "latencyMs": 310,
         "input": "Oslo: 4C, clear", "output": "It is 4°C and clear in Oslo."},
    ]
    headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    try:
        for span in spans:
            code = _request("POST", f"{target}/api/ingest", timeout, headers, span)
            if not 200 <= code < 300:
                return diagnose(f"Uncoil did not accept the test trace (HTTP {code}).")
    except Exception:
        return diagnose(f"The test trace could not be sent to {target}.")

    who = _get_json(f"{target}/api/sdk/whoami", timeout, {"Authorization": f"Bearer {key}"})
    project_id = (who or {}).get("projectId")
    url = dashboard_url(run_id if project_id or os.environ.get("UNCOIL_PROJECT_ID") else None, chosen, target, project_id)
    return {"ok": True, "runId": run_id, "url": url, "message": f"Sent a 3-step test run (model call, tool call, final answer). Your key and connection work.\nOpen it: {url}\nIt is not from your agent. Run your agent once, then `uncoil doctor` to confirm its run arrived."}


def main(argv: Optional[List[str]] = None) -> int:
    parser = Parser(argv=argv, prog="uncoil test-trace", description="Sends one small 3-step run and prints its dashboard link.")
    parser.add_argument("--key", help="API key (default: UNCOIL_API_KEY)")
    parser.add_argument("--region", choices=["eu", "us"], help="Data region (default: UNCOIL_REGION, else from the key)")
    parser.add_argument("--host", help="Custom host (default: UNCOIL_HOST)")
    parser.add_argument("--json", action="store_true", help="Print the result as JSON")
    args = parser.parse_args(argv)
    result = run_test_trace(args.key, args.region, args.host)
    print(json.dumps(with_error(result, "test_trace_failed"), indent=2) if args.json else result["message"])
    return 0 if result["ok"] else 1
