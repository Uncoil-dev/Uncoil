"""Setup checker: `uncoil-doctor` or `python -m uncoil.doctor`.

Checks the API key, region and network, sends one test trace, then looks for a run from your own agent.
"""
import importlib.util
import json
import os
import re
import sys
import uuid
from datetime import datetime, timedelta, timezone
from urllib.parse import quote, urlencode, urlsplit
from typing import Any, Dict, List, Optional, Tuple

from ._env_file import MASKED_KEY_FIX, is_masked_key, where_env_was_looked_for
from ._cli import Parser, can_print, print_any_text
from .region import region_of_host
from .recent_runs import recent_runs
from .version import __version__

REGION_HOSTS = {
    "eu": "https://eu.cloud.uncoil.dev",
    "us": "https://us.cloud.uncoil.dev",
}
# Checklist for runs that do not show up in the dashboard.
TROUBLESHOOTING_URL = "https://uncoil.dev/docs/troubleshooting"
MARKS = {"ok": "✓", "warn": "!", "fail": "✗", "skip": "-"}
# A pipe or log file on Windows often uses a code page without ✓ and ✗.
PLAIN_MARKS = {**MARKS, "ok": "[ok]", "fail": "[fail]"}


def _key_region(api_key: str) -> Optional[str]:
    if re.match(r"^(uncoil|tracify)_sk_live_eu_", api_key):
        return "eu"
    if re.match(r"^(uncoil|tracify)_sk_live_us_", api_key):
        return "us"
    if re.match(r"^(uncoil|tracify)_sk_live_", api_key):
        return "eu"
    return None


def _request(method: str, url: str, timeout: float, headers: Optional[Dict[str, str]] = None, body: Optional[Dict[str, Any]] = None) -> int:
    """Returns the HTTP status; raises on network trouble. Uses httpx or requests, whichever the SDK already needs."""
    response: Any
    try:
        import httpx
        response = httpx.request(method, url, headers=headers, json=body, timeout=timeout, follow_redirects=False)
    except ImportError:
        import requests
        response = requests.request(method, url, headers=headers, json=body, timeout=timeout, allow_redirects=False)
    return response.status_code


def _get_json(url: str, timeout: float, headers: Optional[Dict[str, str]] = None) -> Optional[Dict[str, Any]]:
    """Returns the JSON body of a successful GET, or None for any other answer or error."""
    try:
        response: Any
        try:
            import httpx
            response = httpx.get(url, headers=headers, timeout=timeout, follow_redirects=False)
        except ImportError:
            import requests
            response = requests.get(url, headers=headers, timeout=timeout, allow_redirects=False)
        data = response.json() if 200 <= response.status_code < 300 else None
    except Exception:
        return None
    return data if isinstance(data, dict) else None


def _sdk_version() -> str:
    """Returns the installed uncoil-sdk version, or "unknown" when it is not installed as a package."""
    return __version__


def _error_text(error: BaseException) -> str:
    text = str(error) or error.__class__.__name__
    return text if len(text) < 160 else text[:157] + "..."


GUIDE_URL = "https://uncoil.dev/docs/provider-integrations"
HOW_TO_RECORD_MODEL = (
    "Call uncoil.init() once at startup, before the OpenAI or Anthropic client is used. LiteLLM is not seen by uncoil.init(): put its calls in "
    f'uncoil.span(name, type="llm"). Other libraries: {GUIDE_URL}. Then run your agent and this check again.'
)
HOW_TO_GROUP = (
    'Put @uncoil.trace_agent(name="my-agent") on the function that runs your agent, and run each tool inside uncoil.span(name, type="tool"). '
    f"For the OpenAI Agents SDK use uncoil.openai_agents_processor() instead of uncoil.init(). Other frameworks: {GUIDE_URL}. Then run your agent and this check again."
)


# An older run may be from before the setup was changed.
MAX_AGE_SECONDS = 60 * 60
# Room for the run ids in one request header; servers cap all headers together at 8 to 16 KB.
MAX_IDS_LENGTH = 4000
# Runs of setup checks, test traces and the dashboard's sample data, which are not from the user's agent.
CHECK_RUNS = ("onboarding-", "doctor_", "test_trace_", "sample_")
# An agent run with a tool holds at least its root, a model call and the tool. A lone model call holds two steps.
MIN_AGENT_STEPS = 3


def _ago(seconds: float) -> str:
    minutes = max(0, round(seconds / 60))
    if minutes == 0:
        return "just now"
    count, unit = (minutes, "minute") if minutes < 60 else (round(minutes / 60), "hour") if minutes < 2880 else (round(minutes / 1440), "day")
    return f"{count} {unit}{'' if count == 1 else 's'} ago"


def _time(text: str) -> datetime:
    parsed = datetime.fromisoformat(re.sub(r"\.\d+", "", text).replace("Z", "+00:00"))
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def _from_runs_list(target: str, key: str, timeout: float, run_ids: List[str], agent: Optional[str]) -> Dict[str, Any]:
    """Looks in the project's 20 newest runs, for a server that does not know agentRun yet. The list says that a run arrived and how many
    steps it has, not what they are. Returns nothing when the list cannot be read, for example with a send-only key."""
    query = urlencode({"limit": 20, "sinceMinutes": 10080, **({"agentName": agent} if agent else {})})
    data = _get_json(f"{target}/api/v1/runs?{query}", timeout, {"Authorization": f"Bearer {key}"})
    try:
        found = []
        for run in (data or {})["runs"]:
            if not run["runId"].startswith(CHECK_RUNS):
                start = _time(run["startedAt"])
                end = start + timedelta(milliseconds=run["durationMs"])
                found.append({"runId": run["runId"], "name": run["name"], "startedAt": start.isoformat(), "endedAt": end.isoformat(), "steps": run["spanCount"]})
        own = found if agent else [run for run in found if run["runId"] in run_ids]
        if not own and not agent and len((data or {})["runs"]) == 20:
            return {}  # the run may be further down the list
        newest = own[0] if own else None
        # A chat title written after the agent run is a lone call, and does not take its place.
        whole = next((run for run in own if run["steps"] >= MIN_AGENT_STEPS), None)
        if newest and whole and (_time(newest["startedAt"]) - _time(whole["endedAt"])).total_seconds() <= MAX_AGE_SECONDS:
            newest = whole
        return {"agentRun": newest, "otherRun": None if newest or agent or not found else found[0]}
    except Exception:
        return {}


def _agent_check(who: Optional[Dict[str, Any]], agent: Optional[str] = None, silent: bool = False) -> Tuple[str, str, Optional[str]]:
    """Status, message and hint of the last check. It passes only on a run from the user's own agent, recorded as one run with its tools."""
    if not who or "agentRun" not in who:
        return "fail", "Couldn't confirm it: this server could not say whether a run from it has arrived.", "Run your agent once, then `uncoil runs --since 30m --json`: it should list that run once, with its model and tool calls counted in spanCount. A send-only key cannot read runs: look at the Tracing page instead. If you host Uncoil yourself, your server may be too old for this check; update it."
    run = who["agentRun"]
    other = who.get("otherRun")
    litellm = "You have LiteLLM installed, and uncoil.init() does not see its calls: put them in uncoil.span(name, type=\"llm\") inside a function with @uncoil.trace_agent. " if importlib.util.find_spec("litellm") else ""
    if not run and silent:
        return "fail", "Couldn't confirm it: the SDK started in this folder and has recorded no run since.", (
            f"Run your agent once, then run this check again. {litellm}If it still finds nothing, the SDK does not see your agent's model calls: {GUIDE_URL}. "
            'If the run was made in another process, name it: `uncoil doctor --agent "my-agent"`.'
        )
    if not run and other:
        since = (datetime.now(timezone.utc) - _time(other["startedAt"])).total_seconds()
        newest = f"{json.dumps(other['name'], ensure_ascii=False) if other.get('name') else 'a run'}, {_ago(since)}"
        if agent:
            return "fail", f'Couldn\'t confirm it: no run named "{agent}" has arrived in the last 7 days. The newest run in this project is {newest}.', "Run your agent once, then run this check again with the name its run has on the Tracing page."
        return "fail", f"Couldn't confirm it: no run made from this folder has arrived in the last 7 days. The newest run in this project is {newest}, and it may be from another agent.", (
            "Run your agent once from this folder, then run this check again. If your agent runs in a container, on a server, in another folder or with UNCOIL_SPOOL=off, "
            'name its run: `uncoil doctor --agent "my-agent"`.'
        )
    if not run:
        return "fail", "Couldn't confirm it: no run from it has arrived in the last 7 days. The test trace does not count.", (
            f"Run your agent once, then run this check again. {litellm}If it still finds nothing: the agent never calls the SDK or exits before it flushes, "
            f"it runs with a different UNCOIL_API_KEY, tracing is switched off, or the library you call needs its own setup ({GUIDE_URL})."
        )
    age = (datetime.now(timezone.utc) - _time(run["startedAt"])).total_seconds()
    name, steps = run.get("name"), run["steps"]
    seen = f"{json.dumps(name, ensure_ascii=False) if name else 'a run without a name'}, {_ago(age)}, {steps} step{'' if steps == 1 else 's'}"
    since_end = (datetime.now(timezone.utc) - _time(run["endedAt"])).total_seconds()
    if since_end > MAX_AGE_SECONDS:
        return "fail", f"Couldn't confirm it: its newest run ended more than an hour ago ({seen}), so it may be from before your last change.", "Run your agent once, then run this check again."
    if "modelSteps" not in run:
        if steps < MIN_AGENT_STEPS:
            return "fail", f"Couldn't confirm it: its newest run is too small to hold a model call and a tool ({seen}). If your agent makes one model call and no tool call, its run arrived and nothing is missing. Otherwise it is split into several runs or its tools are missing.", HOW_TO_GROUP
        return "warn", f"Newest run: {seen}. It arrived, but this server cannot say yet which steps it holds.", "Open the run on the Tracing page and check that its model calls and tool calls are there."
    if run.get("bareCall"):
        return "fail", f"Couldn't confirm it: its newest run is a single model call outside an agent run ({seen}). If your app makes one call per run, that call arrived and nothing is missing. An agent that makes several calls is split into several runs this way, and its tools are missing.", HOW_TO_GROUP
    if run.get("modelSteps") == 0:
        return "fail", f"Couldn't confirm it: its newest run holds no model call ({seen}), so prompts, costs and model errors may be missing.", HOW_TO_RECORD_MODEL
    if run.get("missingTools"):
        return "fail", f"Couldn't confirm it: its newest run holds a tool result but no tool step ({seen}), so a failing tool may not show.", HOW_TO_GROUP
    return "ok", f"Newest run: {seen}. Check that this is the run you just made.", None


def run_doctor(api_key: Optional[str] = None, region: Optional[str] = None, host: Optional[str] = None, send: bool = True, timeout: float = 10.0, agent: Optional[str] = None) -> Dict[str, Any]:
    """Runs every setup check in order and never raises. Returns {"ok", "host", "checks", "runId"}; ok is True only when no check failed, including the one that a run from your own agent arrived."""
    checks: List[Dict[str, Any]] = []
    state: Dict[str, Any] = {"runId": None}

    def add(check_id: str, title: str, status: str, message: str, hint: Optional[str] = None):
        checks.append({"id": check_id, "title": title, "status": status, "message": message, "hint": hint})

    if not api_key:
        from . import load_uncoil_env
        load_uncoil_env()
    key = (api_key or (os.environ.get("UNCOIL_API_KEY") or os.environ.get("TRACIFY_API_KEY")) or "").strip()
    env_region = ((os.environ.get("UNCOIL_REGION") or os.environ.get("TRACIFY_REGION")) or "").strip().lower()
    wanted = (region or env_region or "").lower() or None
    found = _key_region(key)
    target = (host or (os.environ.get("UNCOIL_HOST") or os.environ.get("TRACIFY_HOST")) or REGION_HOSTS.get(wanted or "", REGION_HOSTS[found or "eu"])).rstrip("/")

    def report() -> Dict[str, Any]:
        return {"ok": not any(c["status"] == "fail" for c in checks), "host": target, "checks": checks, "runId": state["runId"]}

    add("runtime", "Runtime", "ok", f"Python {sys.version.split()[0]}")
    add("sdk", "SDK", "ok", f"uncoil-sdk {_sdk_version()}")

    if not key:
        add("key", "API key", "fail", "No API key was found.", "Run `uncoil login` in this folder to save your key, or set the UNCOIL_API_KEY environment variable, add it to .env or .env.local in this folder, or run with --key. Create a key on the API keys page of your dashboard." + where_env_was_looked_for())
        return report()
    if not re.match(r"^(uncoil|tracify)_sk_", key):
        add("key", "API key", "fail", "This does not look like an Uncoil key (they start with uncoil_sk_).", "Copy the key again from the API keys page; make sure no other service's key was pasted by mistake.")
        return report()
    if is_masked_key(key):
        add("key", "API key", "fail", "That is a shortened copy of an Uncoil API key.", MASKED_KEY_FIX)
        return report()
    add("key", "API key", "ok", f"Found a key for the {found.upper()} region." if found else "Found.")

    if wanted and wanted not in REGION_HOSTS:
        add("region", "Region and host", "fail", f"The region {wanted!r} is not one Uncoil offers.", "Set UNCOIL_REGION to eu or us (or run with --region eu or us); the SDK records nothing with any other value.")
        return report()
    if not target.startswith(("http://", "https://")):
        add("region", "Region and host", "fail", f'The host "{target}" is not a valid web address.', 'Use a full address such as "https://eu.cloud.uncoil.dev", or drop the host option and use --region eu or us.')
        return report()
    host_region = region_of_host(target, REGION_HOSTS)
    if found and host_region and found != host_region:
        add("region", "Region and host", "fail", f"This key belongs to {found.upper()}, but you are pointing at {host_region.upper()}.", f"Set UNCOIL_REGION={found} (or run with --region {found}), or create a key in the {host_region.upper()} region.")
        return report()
    add("region", "Region and host", "ok", f"{host_region.upper()} · {target}" if host_region else f"Custom host · {target}")

    try:
        status = _request("GET", target, timeout)
        add("network", "Network", "ok", f"Reached {target} (HTTP {status}).")
    except Exception as error:  # network trouble of any kind is the thing being diagnosed
        name = urlsplit(target).netloc
        if error.__class__.__name__ == "ProxyError" and re.search(r"\b(403|451)\b", str(error)):
            add("network", "Network", "fail", f"Your network or sandbox blocks this host: the proxy refused {name} ({_error_text(error)}).", f"Allow {name} in the network settings of your sandbox or proxy, or run this on a machine that can reach it.")
            return report()
        hint = "Check your internet connection, firewall and proxy settings. If a regional address is blocked, ask your network admin to allow it."
        if not host_region:
            hint = "This is a custom host, so a typo in it is the likeliest cause. Check UNCOIL_HOST (or --host), or remove it and use --region eu or us. Also check your connection and proxy settings."
        add("network", "Network", "fail", f"Could not reach {target} ({_error_text(error)}).", hint)
        return report()

    # Which project does this key send to? Older servers have no such route, so anything unexpected is skipped.
    query = urlencode({"agentRun": 1, **({"agent": agent} if agent else {})})
    runs, silent = ([], False) if agent else recent_runs()
    # The ids go in a header, because web servers and proxies log addresses.
    ids = ""
    for run_id in (quote(run, safe="") for run in runs):
        if len(ids) + len(run_id) < MAX_IDS_LENGTH:
            ids += ("," if ids else "") + run_id
    who = _get_json(f"{target}/api/sdk/whoami?{query}", timeout, {"Authorization": f"Bearer {key}", **({"X-Uncoil-Runs": ids} if ids else {})})
    if who and who.get("projectId"):
        add("project", "Project", "ok", f"Traces will land in: {who.get('projectName') or who['projectId']}")

    if "agentRun" not in (who or {}):
        who = {**(who or {}), **_from_runs_list(target, key, timeout, runs, agent)}

    if not send:
        add("trace", "Test trace", "skip", "Skipped (--no-send).")
        add("agent", "Your agent", *_agent_check(who, agent, silent))
        return report()

    run_id = f"doctor_{uuid.uuid4().hex[:16]}"
    span = {
        "spanId": f"doctor_span_{uuid.uuid4().hex[:16]}",
        "runId": run_id,
        "traceName": "Uncoil setup check",
        "spanType": "llm_call",
        "modelId": "uncoil-doctor",
        "createdAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "latencyMs": 1,
        "input": "Setup check from uncoil doctor",
        "output": "Your key and connection work. This trace is from the setup check: it does not show that your own agent is traced.",
        "tags": ["uncoil-doctor"],
        "metadata": {"source": "uncoil doctor", "sdk": "python"},
    }
    try:
        code = _request("POST", f"{target}/api/ingest", timeout, {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}, span)
    except Exception as error:
        add("trace", "Test trace", "fail", f"The test trace could not be sent ({_error_text(error)}).", "Check your connection and try again.")
        return report()
    if 200 <= code < 300:
        state["runId"] = run_id
        if who and who.get("projectId"):
            link = f"{target}/dashboard/{quote(str(who['projectId']), safe='')}/runs/{quote(run_id, safe='')}"
            add("trace", "Test trace", "ok", f"Accepted. Open it: {link}")
        else:
            add("trace", "Test trace", "ok", f'Accepted. Look for "Uncoil setup check" (run {run_id}) in your dashboard.')
        add("agent", "Your agent", *_agent_check(who, agent, silent))
    elif code == 401:
        add("trace", "Test trace", "fail", "Uncoil rejected the API key (401).", "The key is wrong, was revoked, or belongs to another region. Create a fresh one on the API keys page.")
    elif code == 403:
        add("trace", "Test trace", "fail", "This key is not allowed to send data (403).", "The key may be paused, read-only or from another project. The API keys page of your dashboard shows which.")
    elif code in (402, 429):
        add("trace", "Test trace", "fail", f"Uncoil is not taking data right now ({code}).", "You may be over your plan's limit or sending too fast. Check usage on the billing page, then try again.")
    elif code >= 500:
        add("trace", "Test trace", "fail", f"Uncoil had a problem on its side ({code}).", "Your app is not affected. Check the status page and try again in a minute.")
    else:
        add("trace", "Test trace", "fail", f"Uncoil did not accept the test trace ({code}).", "Update uncoil-sdk to the latest version; if it still happens, contact support.")
    return report()


def format_report(result: Dict[str, Any]) -> str:
    marks = MARKS if can_print("".join(MARKS.values())) else PLAIN_MARKS
    lines = ["Uncoil setup check", ""]
    for check in result["checks"]:
        lines.append(f"{marks[check['status']]} {check['title']}: {check['message']}")
        if check.get("hint") and check["status"] != "ok":
            lines.append(f"    Fix: {check['hint']}")
    lines.append("")
    failed = [check["id"] for check in result["checks"] if check["status"] == "fail"]
    if result["ok"] and any(check["id"] == "agent" and check["status"] == "warn" for check in result["checks"]):
        lines.append("Your agent's run arrived. Its steps are not checked yet; see the Fix line above.")
    elif result["ok"]:
        lines.append('Confirmed for the run named above, and only for that run. If your agent has another name, check it with `uncoil doctor --agent "my-agent"`.')
    elif failed == ["agent"]:
        lines.append("Not confirmed yet. The key and connection work, but this check couldn't confirm your agent; see the Fix line above.")
    else:
        lines.append("Something needs fixing; see the Fix lines above.")
    lines.append("")
    lines.append(f"Not seeing your traces? Work through the checklist: {TROUBLESHOOTING_URL}")
    return "\n".join(lines)


def main(argv: Optional[List[str]] = None) -> int:
    parser = Parser(argv=argv, prog="uncoil-doctor", description="Checks your API key, region and network, sends one test trace, then looks for a run from your own agent. Exits 1 until one arrived.")
    parser.add_argument("--key", help="API key (default: UNCOIL_API_KEY)")
    parser.add_argument("--region", choices=["eu", "us"], help="Data region (default: UNCOIL_REGION, else from the key)")
    parser.add_argument("--host", help="Custom host (default: UNCOIL_HOST)")
    parser.add_argument("--no-send", action="store_true", help="Skip the test trace")
    parser.add_argument("--agent", help="Look for a run with this name, for an agent that runs in a container, on a server or in another folder")
    parser.add_argument("--json", action="store_true", help="Print the result as JSON")
    args = parser.parse_args(argv)
    result = run_doctor(api_key=args.key, region=args.region, host=args.host, send=not args.no_send, agent=args.agent)
    if args.json and not result["ok"]:
        result["error"] = {"code": "doctor_failed", "message": next((c["message"] for c in result["checks"] if c["status"] == "fail"), "Check failed.")}
    print_any_text()
    print(json.dumps(result, indent=2, ensure_ascii=False) if args.json else format_report(result))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
