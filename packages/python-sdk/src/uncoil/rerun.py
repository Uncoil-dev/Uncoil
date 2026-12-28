"""`uncoil rerun`: calls your agent with the request of a failed run and says whether the step that failed gets through now."""

import argparse
import asyncio
import importlib
import inspect
import json
import os
import re
import sys
from datetime import datetime
from typing import Any, Callable, Dict, List, Optional, Tuple
from urllib.parse import quote

from . import _rerun
from .doctor import REGION_HOSTS, _key_region
from .topics import _get

_HIDDEN = re.compile(r"\[redacted\]|\[REDACTED[A-Z0-9_ -]*\]|… \[truncated \d+ chars\]", re.I)


def _name(step: Dict[str, Any]) -> str:
    return step.get("toolName") or step.get("modelId") or step.get("spanType") or ""


def _failed(step: Dict[str, Any]) -> bool:
    return bool(step.get("errorType")) or step.get("spanType") == "error"


def _start(step: Dict[str, Any]) -> float:
    try:
        return datetime.fromisoformat(str(step.get("createdAt")).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return 0.0


def _error(step: Dict[str, Any]) -> str:
    return ": ".join(str(part) for part in (step.get("errorType"), step.get("errorMessage")) if part) or "no error message"


def arguments_from(text: str) -> Tuple[List[Any], Dict[str, Any]]:
    """The arguments a recorded input stands for. The SDK records a call as the list of its arguments, or as
    {"args", "kwargs"} when some were named; anything else is one argument."""
    try:
        value = json.loads(text)
    except ValueError:
        value = text
    if isinstance(value, list):
        return value, {}
    if isinstance(value, dict) and set(value) == {"args", "kwargs"} and isinstance(value["args"], list) and isinstance(value["kwargs"], dict):
        return value["args"], value["kwargs"]
    return [value], {}


def _first_user_message(spans: List[Dict[str, Any]]) -> Optional[str]:
    """What the first model call was asked. A guess at the request: the agent's function may take something else."""
    for span in spans:
        try:
            value = json.loads(span.get("input") or "")
        except ValueError:
            continue
        messages = value.get("messages") if isinstance(value, dict) else value
        for message in messages if isinstance(messages, list) else []:
            if isinstance(message, dict) and message.get("role") == "user":
                text = message.get("content")
                return text if isinstance(text, str) and not _HIDDEN.search(text) else None
    return None


def _unrecovered(steps: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Failed steps that no later call of the same step made up for. A call that ran beside the failed one does not count."""
    def made_up(step: Dict[str, Any]) -> bool:
        end = _start(step) + (step.get("latencyMs") or 0) / 1000
        return any(not _failed(later) and _name(later) == _name(step) and _start(later) >= end for later in steps)
    return [step for step in steps if _failed(step) and not made_up(step)]


def judge_rerun(before: Optional[str], steps: List[Dict[str, Any]], thrown: Optional[BaseException] = None) -> Dict[str, str]:
    """Compares the steps of the new run with the step that failed before."""
    crash = f"{type(thrown).__name__}: {thrown}" if thrown is not None else ""
    if not steps:
        stopped = f" and stopped with {crash}" if crash else ""
        return {"status": "nothing_recorded", "message": f"Not checked: the agent ran, but recorded no steps{stopped}. Is the function traced, and is UNCOIL_DISABLED unset?"}
    still = _unrecovered(steps)
    again = next((step for step in still if before is not None and _name(step) == before), None)
    if again:
        return {"status": "still_failing", "message": f"Still failing: {before} failed again.\n{_error(again)}"}
    reached = before is None or any(_name(step) == before for step in steps)
    if crash:
        other = next((step for step in still if step.get("parentSpanId")), still[0] if still else None)
        where = f"{_name(other)} failed. {_error(other)}" if other else crash
        lead = f"{before} works now, but the run failed at another step" if reached and before else "The run failed at another step"
        return {"status": "other_failure", "message": f"{lead}: {where}"}
    if not reached:
        return {"status": "not_reached", "message": f"Not proven: the run ended without an error, but it never got to {before}."}
    rest = list(dict.fromkeys(_name(step) for step in still if step.get("parentSpanId")))
    note = f"\nThe agent went on after an error in {', '.join(rest)}." if rest else ""
    return {"status": "passed", "message": f"Passed: {f'{before} went through' if before else 'the run ended without an error'} this time.{note}"}


def _load_agent(target: str) -> Tuple[Callable[..., Any], str]:
    where, _, name = target.rpartition(":")
    if not where or not name or "/" in name or "\\" in name:
        raise RuntimeError("Name the agent as agent.py:function_name or package.module:function_name.")
    sys.path.insert(0, os.getcwd())
    module = where
    if where.endswith(".py"):
        path = os.path.abspath(where)
        if not os.path.isfile(path):
            raise RuntimeError(f"No file at {path}. Name the agent as agent.py:function_name.")
        sys.path.insert(1, os.path.dirname(path))
        inside = path.startswith(os.getcwd() + os.sep)
        relative = os.path.relpath(path) if inside else os.path.basename(path)
        module = os.path.splitext(relative)[0].replace(os.sep, ".")
    try:
        agent = getattr(importlib.import_module(module), name, None)
    except Exception as error:
        raise RuntimeError(f"Could not load {where}: {type(error).__name__}: {error}")
    if not callable(agent):
        raise RuntimeError(f"{where} has no function called {name}.")
    return agent, name


async def _finish(value: Any) -> None:
    """Waits for the agent, and reads a streamed answer to its end, since a stream only runs while it is read."""
    if inspect.isawaitable(value):
        value = await value
    if hasattr(value, "__aiter__"):
        async for _ in value:
            pass
    elif inspect.isgenerator(value) or type(value).__name__ == "generator":
        for _ in value:
            pass


def run_rerun(run_id: str, target: str, confirm: Optional[Callable[[str], bool]], input_text: Optional[str] = None, api_key: Optional[str] = None,
              region: Optional[str] = None, host: Optional[str] = None, timeout: float = 15.0) -> Optional[Dict[str, str]]:
    """Runs the agent once and returns the verdict, or None when `confirm` said no. Without `confirm` it runs unasked.
    Raises RuntimeError with a plain message."""
    from . import flush, load_uncoil_env, trace_agent
    load_uncoil_env()
    key = (api_key or os.environ.get("UNCOIL_API_KEY") or "").strip()
    if not key:
        raise RuntimeError("No API key was found. Set UNCOIL_API_KEY, run `uncoil login`, or pass --key.")
    env_region = (os.environ.get("UNCOIL_REGION") or "").strip().lower()
    wanted = region or (env_region if env_region in REGION_HOSTS else "") or _key_region(key) or "eu"
    base = (host or os.environ.get("UNCOIL_HOST") or REGION_HOSTS[wanted]).rstrip("/")

    def load(path: str) -> Dict[str, Any]:
        try:
            status, text = _get(f"{base}/api/v1/runs/{quote(run_id, safe='')}{path}", key, timeout)
        except Exception:
            raise RuntimeError(f"Could not reach {base}. Check your connection, region and UNCOIL_HOST.")
        if status in (401, 403):
            raise RuntimeError("The host rejected this API key. Check the key and region.")
        if status == 404:
            raise RuntimeError(f"Run {run_id} was not found in this project.")
        if not 200 <= status < 300:
            raise RuntimeError(f"Could not load the run (HTTP {status}).")
        return json.loads(text)

    body = load("")
    if body["run"]["status"] != "failed":
        raise RuntimeError(f"Run {run_id} did not fail, so there is nothing to check.")
    if input_text is None:
        spans = load("/spans?limit=500").get("spans") or []
        input_text = next((s["input"] for s in spans if not s.get("parentSpanId") and (s.get("input") or "").strip()), None)
        if not input_text:
            guess = _first_user_message(spans)
            if confirm is None or not guess:
                shown_guess = json.dumps(guess, ensure_ascii=False) if guess else "'the request'"
                raise RuntimeError(f"This run has no recorded request, so say what to call your agent with: --input {shown_guess}"
                                   + ("\nThat is the first message its model got. Change it if your function takes something else." if guess else "")
                                   + "\nWith capture_all_text=True on the client, later runs keep their request.")
            print("This run has no recorded request. Its model was first asked this:", file=sys.stderr)
            input_text = json.dumps([guess])
        if _HIDDEN.search(input_text):
            raise RuntimeError("Part of this run's request was hidden or cut before it was saved, so it cannot be repeated as it was. Pass it with --input.")
    agent, name = _load_agent(target)
    args, kwargs = arguments_from(input_text)
    shown = ", ".join([json.dumps(a, ensure_ascii=False) for a in args] + [f"{k}={json.dumps(v, ensure_ascii=False)}" for k, v in kwargs.items()])
    print(f"{name}({shown[:300] + '…' if len(shown) > 300 else shown})", file=sys.stderr, flush=True)
    if confirm and not confirm("This runs your agent for real, with its real tools. Go on? [y/N] "):
        return None

    if not getattr(agent, "__uncoil_agent__", False):
        # Untraced, every step would become a run of its own.
        agent = trace_agent(name=body["run"].get("name") or name)(agent)
    thrown: Optional[Exception] = None
    with _rerun.collecting(run_id) as steps:
        try:
            # Called outside an event loop, because a plain function may start its own.
            asyncio.run(_finish(agent(*args, **kwargs)))
        except Exception as error:
            thrown = error
        flush()
    failure = body.get("failure")
    return judge_rerun(failure["stepName"] if failure else None, steps, thrown)


def _ask(question: str) -> bool:
    """Asks in the terminal. Without one, as in CI or a coding agent, nobody can answer and it counts as no."""
    if not sys.stdin.isatty():
        return False
    print(question, end="", file=sys.stderr, flush=True)
    return sys.stdin.readline().strip().lower() in ("y", "yes")


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="uncoil rerun", description="Runs your agent again with the request of a failed run, and says whether the step that failed gets through now. Your agent's real tools are called, so it asks first. Exit code 1 unless it passed.")
    parser.add_argument("run_id", help="The failed run's id")
    parser.add_argument("agent", help="Your agent's function: agent.py:function_name or package.module:function_name")
    parser.add_argument("--input", help="Use this request instead of the recorded one: JSON or plain text; a JSON list is the function's arguments")
    parser.add_argument("--yes", action="store_true", help="Run without asking first")
    parser.add_argument("--key", help="API key (default: UNCOIL_API_KEY)")
    parser.add_argument("--region", choices=["eu", "us"], help="Data region (default: UNCOIL_REGION, else from the key)")
    parser.add_argument("--host", help="Custom host (default: UNCOIL_HOST)")
    args = parser.parse_args(argv)
    try:
        verdict = run_rerun(args.run_id, args.agent, None if args.yes else _ask, args.input, args.key, args.region, args.host)
    except RuntimeError as error:
        print(str(error), file=sys.stderr)
        return 1
    if verdict is None:
        print("Not run. Add --yes to run it without this question.", file=sys.stderr)
        return 1
    print(verdict["message"])
    return 0 if verdict["status"] == "passed" else 1
