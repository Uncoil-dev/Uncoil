"""`uncoil rerun`: calls your agent with the request of a failed run, or with every row of a saved test set, and says what gets through now."""

import argparse
import asyncio
import importlib
import inspect
import json
import os
import re
import sys
import time
from datetime import datetime
from typing import Any, Callable, Dict, List, NamedTuple, Optional, Set, Tuple
from urllib.parse import quote

from . import _rerun
from .doctor import REGION_HOSTS, _key_region
from .topics import _get

_HIDDEN = re.compile(r"\[redacted\]|\[REDACTED[A-Z0-9_ -]*\]|… \[truncated \d+ chars\]|\[[^\[\]\n]{0,60}\bnot sent\]|\[Circular\]", re.I)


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


def _newest_request(spans: List[Dict[str, Any]]) -> str:
    """The newest thing the user said in the first model call, "" when there is none. An older message of the chat would repeat an earlier request. A guess: the agent may take something else."""
    for span in spans:
        try:
            value = json.loads(span.get("input") or "")
        except ValueError:
            continue
        messages = value.get("messages") if isinstance(value, dict) else value
        asked = [m for m in messages if isinstance(m, dict) and m.get("role") == "user"] if isinstance(messages, list) else []
        if asked:
            text = asked[-1].get("content")
            return text if isinstance(text, str) else ""
    return ""


def _readable(text: str) -> bool:
    return bool(text.strip()) and not _HIDDEN.search(text)


def _same_input(a: str, b: str) -> bool:
    """Spacing and the order of keys don't count. Compared as text, because in Python True equals 1."""
    try:
        return a == b or json.dumps(json.loads(a), sort_keys=True) == json.dumps(json.loads(b), sort_keys=True)
    except ValueError:
        return False


def _failed_input(spans: List[Dict[str, Any]], step_id: Optional[str]) -> Optional[str]:
    """What the call that failed was given, "" when that is not known. None when it need not match: the agent itself gets the
    request again, and a fix may change what a model is sent."""
    step = next((span for span in spans if step_id and span.get("spanId") == step_id), None)
    if step and (not step.get("parentSpanId") or str(step.get("type")).lower() in ("llm", "llm_call", "model", "generation")):
        return None
    return (step or {}).get("input") or ""


def _failed_message(spans: List[Dict[str, Any]], step_id: Optional[str]) -> str:
    return next((span.get("errorMessage") or "" for span in spans if step_id and span.get("spanId") == step_id), "")


def _text(value: Any) -> str:
    return value if isinstance(value, str) else "" if value is None else json.dumps(value, ensure_ascii=False, default=str)


def _holds_error(step: Dict[str, Any], error: str) -> bool:
    """Whether a step's answer holds the error of the failed run. A short error, such as "not found", can stand in a good answer too."""
    text, old = _text(step.get("output")), error.strip()
    return len(old) >= 12 and not _HIDDEN.search(old) and any(form in text for form in (old, json.dumps(old, ensure_ascii=False)[1:-1], json.dumps(old)[1:-1]))


def _agent_step(steps: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """The agent itself is the last step without a parent."""
    return next((step for step in reversed(steps) if not step.get("parentSpanId") and not (step.get("metadata") or {}).get("implicitRoot")), None)


def _answered(who: str, answer: Any) -> str:
    # One line, without control characters: a model may have written it, and it goes to the terminal.
    text = re.sub(r"[\x00-\x1f\x7f-\x9f]+", " ", _text(answer)).strip()
    return f"{who} answered nothing that was recorded." if text in ("", "null") else f"{who} answered: {_short(text, 500)}"


def _went_through_after(later: Dict[str, Any], step: Dict[str, Any]) -> bool:
    return not _failed(later) and _name(later) == _name(step) and _start(later) >= _start(step) + (step.get("latencyMs") or 0) / 1000


def _unrecovered(steps: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Failed steps that no retry made up for. A retry is a later call of the same step with the same input."""
    return [step for step in steps if _failed(step) and not any(_went_through_after(later, step) and later.get("input") == step.get("input") for later in steps)]


def judge_rerun(before: Optional[str], steps: List[Dict[str, Any]], thrown: Optional[BaseException] = None, wanted: Optional[str] = None,
                error: str = "") -> Dict[str, str]:
    """Compares the steps of the new run with the step that failed before. Without such a step, any error that no retry made up for counts.
    With `wanted`, the input of the call that failed, only a call with that input is proof: the same tool can act on something else.
    With `error`, the message of the call that failed, a call that gives that message back as its answer is no proof either."""
    # With `failed_when` the agent can fail without raising.
    root = _agent_step(steps)
    returned = root if thrown is None and root and _failed(root) else None
    crash = f"{type(thrown).__name__}: {thrown}" if thrown is not None else _error(returned) if returned else ""
    if not steps:
        stopped = f" and stopped with {crash}" if crash else ""
        return {"status": "nothing_recorded", "message": f"Not checked: the agent ran, but recorded no steps{stopped}."}
    still = _unrecovered(steps)
    if before is None:
        bad = next((step for step in still if step.get("parentSpanId")), still[0] if still else None)
        if bad or crash:
            return {"status": "failed", "message": f"Failed: {f'{_name(bad)} failed. {_error(bad)}' if bad else crash}"}
        return {"status": "passed", "message": "Passed: ran without an error."}
    again = next((step for step in still if _name(step) == before), None)
    if again and not crash and any(_went_through_after(later, again) for later in steps):
        return {"status": "other_input", "message": f"Not proven: {before} failed, and only a later call with another input went through.\n{_error(again)}"}
    if again:
        return {"status": "still_failing", "message": f"Still failing: {before} failed again.\n{_error(again)}"}
    reached = any(_name(step) == before for step in steps)
    through = [(step, _text(step.get("input"))) for step in steps if _name(step) == before and not _failed(step)]
    given = [text for _, text in through if _readable(text)]
    known = wanted is None or _readable(wanted)
    same = [step for step, text in through if wanted is None or (known and _readable(text) and _same_input(text, wanted))]
    hidden = bool(same) and all(_holds_error(step, error) for step in same)
    proven = reached and not hidden and (wanted is None or bool(same))
    if crash:
        other = returned or next((step for step in still if step.get("parentSpanId")), still[0] if still else None)
        where = f"{_name(other)} failed. {_error(other)}" if other else crash
        lead = f"{before} works now, but the run failed at another step" if proven else "The run failed at another step"
        return {"status": "other_failure", "message": f"{lead}: {where}"}
    if not reached:
        return {"status": "not_reached", "message": f"Not proven: the run ended without an error, but it never got to {before}."}
    answer = _answered(before, (same or [step for step, _ in through] or [{}])[-1].get("output"))
    if hidden:
        return {"status": "hidden_error", "message": f"Not proven: {before} no longer fails, but its answer still holds the error of the failed run. The error was caught, not solved. That can be right when the cause is outside your code.\n{answer}"}
    if not proven and not (known and given):
        return {"status": "no_evidence", "message": f"Not proven: {before} went through, but its input was not recorded in full in {'this run' if known else 'the failed run'}, so it may have acted on something else.\n{answer}"}
    if not proven:
        return {"status": "other_input", "message": f"Not proven: {before} went through, but with another input than the call that failed. Check that your fix meant to change it.\nFailed call: {_short(wanted or '', 300)}\nThis run: {_short(given[-1], 300)}\n{answer}"}
    rest = list(dict.fromkeys(_name(step) for step in still if step.get("parentSpanId")))
    note = f"\nThe agent went on after an error in {', '.join(rest)}." if rest else ""
    return {"status": "passed", "message": f"Passed: {before} went through this time{'' if wanted is None else ' with the same input'}.{note}\n{answer}"}


def _with_answer(verdict: Dict[str, str], steps: List[Dict[str, Any]], in_set: bool = False) -> Dict[str, str]:
    """Adds what the agent gave back, and what a pass leaves open: a fix that puts a made-up value in place of an error gets through too.
    The answer is the recorded one, so text that your settings hide or mask is not printed either."""
    if verdict["status"] not in ("passed", "hidden_error", "other_input", "no_evidence"):
        return verdict
    still_open = ("\nThis shows that no error is left, not that the answer is right. Give this row an expected answer to check that too." if in_set
                  else "\nThis shows that the error is gone, not that the result is right. Check the answers above before you call it fixed.") if verdict["status"] == "passed" else ""
    return {**verdict, "message": f"{verdict['message']}\n{_answered('Your agent', (_agent_step(steps) or {}).get('output'))}{still_open}"}


def _load_agent_env() -> None:
    """Gives the agent its own keys from .env.local, then .env, when python-dotenv is there to read them. Values already set win."""
    try:
        from dotenv import load_dotenv
    except ImportError:
        return
    for name in (".env.local", ".env"):
        load_dotenv(os.path.join(os.getcwd(), name))


def _find_agent(target: str) -> Tuple[str, str]:
    where, _, name = target.rpartition(":")
    if not where or not name or "/" in name or "\\" in name:
        raise RuntimeError("Name the agent as agent.py:function_name or package.module:function_name.")
    if where.endswith(".py") and not os.path.isfile(where):
        raise RuntimeError(f"No file at {os.path.abspath(where)}. Name the agent as agent.py:function_name.")
    return where, name


def _load_agent(where: str, name: str) -> Callable[..., Any]:
    sys.path.insert(0, os.getcwd())
    module = where
    if where.endswith(".py"):
        path = os.path.abspath(where)
        sys.path.insert(1, os.path.dirname(path))
        relative = os.path.relpath(path) if path.startswith(os.getcwd() + os.sep) else os.path.basename(path)
        module = os.path.splitext(relative)[0].replace(os.sep, ".")
    try:
        agent = getattr(importlib.import_module(module), name, None)
    except Exception as error:
        raise RuntimeError(f"Could not load {where}: {type(error).__name__}: {error}")
    if not callable(agent):
        raise RuntimeError(f"{where} has no function called {name}.")
    return agent  # type: ignore[no-any-return]


async def _finish(value: Any) -> Any:
    """Waits for an async agent, and reads an async stream to its end, since a stream only runs while it is read."""
    if inspect.isawaitable(value):
        value = await value
    if hasattr(value, "__aiter__"):
        async for _ in value:
            pass
        return None
    return value


def _run(agent: Callable[..., Any], args: List[Any], kwargs: Dict[str, Any], loop: Optional[asyncio.AbstractEventLoop] = None) -> Any:
    """Calls the agent and gives its answer. A streamed one is read to its end and gives none."""
    value = agent(*args, **kwargs)
    if inspect.isawaitable(value) or hasattr(value, "__aiter__"):
        value = loop.run_until_complete(_finish(value)) if loop else asyncio.run(_finish(value))
    # Read outside an event loop, because the code behind a plain stream may start its own.
    if inspect.isgenerator(value):
        for _ in value:
            pass
        return None
    return value


class _Host(NamedTuple):
    key: str
    base: str
    timeout: float

    def load(self, path: str, missing: Optional[str]) -> Optional[Dict[str, Any]]:
        """Reads one path. `missing` is the error for a 404, or None to get None back."""
        for attempt in range(3):
            try:
                status, text = _get(f"{self.base}/api/v1/{path}", self.key, self.timeout)
            except Exception:
                raise RuntimeError(f"Could not reach {self.base}. Check your connection, region and UNCOIL_HOST.")
            if status != 429 or attempt == 2:
                break
            # A long set reads more than the host allows in a minute.
            try:
                wait = float(json.loads(text)["retryAfterSeconds"])
            except (ValueError, KeyError, TypeError):
                wait = 1.0
            time.sleep(min(max(wait, 0.0), 60.0))
        if status in (401, 403):
            raise RuntimeError("The host rejected this API key. Check the key and region.")
        if status == 404:
            if missing is None:
                return None
            raise RuntimeError(missing)
        if not 200 <= status < 300:
            raise RuntimeError(f"Could not load the {'run' if path.startswith('runs/') else 'test set'} (HTTP {status}).")
        return json.loads(text)  # type: ignore[no-any-return]


def _connect(api_key: Optional[str], region: Optional[str], host: Optional[str], timeout: float) -> _Host:
    from . import load_uncoil_env
    _load_agent_env()
    load_uncoil_env()
    key = (api_key or os.environ.get("UNCOIL_API_KEY") or "").strip()
    if not key:
        raise RuntimeError("No API key was found. Set UNCOIL_API_KEY, run `uncoil login`, or pass --key.")
    env_region = (os.environ.get("UNCOIL_REGION") or "").strip().lower()
    wanted = region or (env_region if env_region in REGION_HOSTS else "") or _key_region(key) or "eu"
    return _Host(key, (host or os.environ.get("UNCOIL_HOST") or REGION_HOSTS[wanted]).rstrip("/"), timeout)


def _refuse_when_disabled() -> None:
    if (os.environ.get("UNCOIL_DISABLED") or "").strip().lower() in ("1", "true", "yes", "on"):
        raise RuntimeError("UNCOIL_DISABLED is on, so the agent would record no steps to check. Unset it for this command.")


def _short(text: str, limit: int) -> str:
    return text[:limit] + "…" if len(text) > limit else text


def _show_call(name: str, args: List[Any], kwargs: Dict[str, Any], limit: int = 300) -> str:
    shown = ", ".join([json.dumps(a, ensure_ascii=False) for a in args] + [f"{k}={json.dumps(v, ensure_ascii=False)}" for k, v in kwargs.items()])
    return f"{name}({_short(shown, limit)})"


def _prepare(host: _Host, where: str, name: str) -> Callable[..., Any]:
    # The agent's own client reads these when it is made, which can be while its file loads.
    os.environ["UNCOIL_API_KEY"], os.environ["UNCOIL_HOST"] = host.key, host.base
    return _load_agent(where, name)


def _call_agent(agent: Callable[..., Any], name: str, args: List[Any], kwargs: Dict[str, Any], of: str = "",
                loop: Optional[asyncio.AbstractEventLoop] = None) -> Tuple[List[Dict[str, Any]], Optional[BaseException], Any]:
    """Calls the agent once and gives back the steps it recorded, what stopped it and its answer. `of` is the run it repeats."""
    from . import flush, trace_agent
    if not getattr(agent, "__uncoil_agent__", False):
        # Untraced, every step would become a run of its own.
        agent = trace_agent(name=name)(agent)
    thrown: Optional[BaseException] = None
    answer: Any = None
    with _rerun.collecting(of) as steps:
        try:
            answer = _run(agent, args, kwargs, loop)
        except (Exception, SystemExit) as error:
            thrown = error
        flush()
    return steps, thrown, answer


def run_rerun(run_id: str, target: str, confirm: Optional[Callable[[str], bool]], input_text: Optional[str] = None, api_key: Optional[str] = None,
              region: Optional[str] = None, host: Optional[str] = None, timeout: float = 15.0, newest_message: bool = False) -> Optional[Dict[str, str]]:
    """Runs the agent once and returns the verdict, or None when `confirm` said no. Without `confirm` it runs unasked.
    `newest_message` uses the newest message of the first model call, without asking, when the run kept no request.
    Raises RuntimeError with a plain message."""
    server = _connect(api_key, region, host, timeout)
    path, missing = f"runs/{quote(run_id, safe='')}", f"Run {run_id} was not found in this project."
    body = server.load(path, missing) or {}
    if body["run"]["status"] != "failed":
        raise RuntimeError(f"Run {run_id} did not fail, so there is nothing to check.")
    failure = body.get("failure")
    if not failure:
        raise RuntimeError("Uncoil could not say which step failed in this run, so a rerun would prove nothing. Try again in a moment.")
    _refuse_when_disabled()
    where, name = _find_agent(target)
    spans = (server.load(f"{path}/spans?limit=500", missing) or {}).get("spans") or []
    wanted = _failed_input(spans, failure.get("stepId"))
    shown_target = f'"{target}"' if " " in target else target
    command = f"uncoil rerun {run_id} {shown_target}" + (f" --region {region}" if region else "") + (f" --host {host}" if host else "") + (' --key "your key"' if api_key else "")
    if input_text is None:
        input_text = next((s["input"] for s in spans if not s.get("parentSpanId") and (s.get("input") or "").strip()), None)
        if not input_text:
            guess = _newest_request(spans)
            own = f"{command} --input \"the request\"\nWith capture_all_text=True on the client, later runs keep their request."
            if not guess or _HIDDEN.search(guess):
                why = ", and part of the newest message in its first model call was hidden or cut" if guess else ""
                raise RuntimeError(f"This run has no recorded request{why}. Say what to call your agent with:\n" + (f"{json.dumps(guess, ensure_ascii=False)}\n" if guess else "") + own)
            if confirm is None and not newest_message:
                raise RuntimeError(f"This run has no recorded request. The newest message in its first model call was:\n{json.dumps(guess, ensure_ascii=False)}\nIf that is what your function takes, run this:\n"
                                   f"{command} --newest-message --yes\nIf not, pass the request yourself:\n{own}")
            print(f"This run has no recorded request, so this uses the newest message in its first model call{'' if newest_message else ' (--newest-message does that without asking)'}:", file=sys.stderr)
            input_text = json.dumps([guess])
        if _HIDDEN.search(input_text):
            raise RuntimeError("Part of this run's request was hidden or cut before it was saved, so it cannot be repeated as it was. Pass it yourself:\n"
                               f"{command} --input \"the request\"")
    args, kwargs = arguments_from(input_text)
    print(_show_call(name, args, kwargs), file=sys.stderr, flush=True)
    if wanted is not None and not _readable(wanted):
        print(f"The input of the {failure['stepName']} call that failed was not recorded in full, so this can show that it still fails, but not that it is fixed.", file=sys.stderr, flush=True)
    if confirm and not confirm("This runs your agent for real, with its real tools. Go on? [y/N] "):
        return None
    steps, thrown, _ = _call_agent(_prepare(server, where, name), body["run"].get("name") or name, args, kwargs, run_id)
    return _with_answer(judge_rerun(failure["stepName"], steps, thrown, wanted, _failed_message(spans, failure.get("stepId"))), steps)


def _same_answer(answer: Any, expected: str) -> bool:
    """The dashboard's rule for a matching answer: letter case and spacing don't count. An answer that is not text is compared as JSON."""
    if isinstance(answer, str):
        return " ".join(answer.lower().split()) == " ".join(expected.lower().split())
    try:
        wanted = json.loads(expected)
        # In Python False equals 0 and True equals 1.
        return isinstance(answer, bool) == isinstance(wanted, bool) and bool(json.loads(json.dumps(answer)) == wanted)
    except (TypeError, ValueError):
        return False


def run_rerun_set(set_name: str, target: str, confirm: Optional[Callable[[str], bool]], api_key: Optional[str] = None,
                  region: Optional[str] = None, host: Optional[str] = None, timeout: float = 15.0) -> Optional[List[Dict[str, Any]]]:
    """Runs the agent once per row of a saved test set, one after the other, and returns a verdict for each, or None when `confirm` said no."""
    server = _connect(api_key, region, host, timeout)
    rows: List[Dict[str, Any]] = []
    cursor: Optional[str] = ""
    while cursor is not None:
        page = server.load(f"datasets?name={quote(set_name, safe='')}" + (f"&cursor={quote(cursor, safe='')}" if cursor else ""),
                           f'No test set called "{set_name}" that this key can read. A restricted set can\'t be read with a key.') or {}
        rows.extend(page["items"])
        cursor = page.get("next_cursor")
    if not rows:
        raise RuntimeError(f'The test set "{set_name}" is empty.')
    _refuse_when_disabled()
    where, name = _find_agent(target)
    calls = [None if _HIDDEN.search(row["input"]) or _HIDDEN.search(row.get("expectedOutput") or "") else arguments_from(row["input"]) for row in rows]
    count = sum(call is not None for call in calls)
    if count and confirm:
        for call in calls:
            if call is not None:
                print(_show_call(name, *call, limit=100), file=sys.stderr)
        if not confirm(f"This runs your agent {'once' if count == 1 else f'{count} times'} for real, with its real tools. Go on? [y/N] "):
            return None
    agent = _prepare(server, where, name) if count else None
    results: List[Dict[str, Any]] = []
    earlier: Set[Any] = set()
    # One loop for the whole set: an async client the agent made while its file loaded breaks when its loop is closed.
    loop = asyncio.new_event_loop()
    for index, (row, call) in enumerate(zip(rows, calls), 1):
        if call is None or agent is None:
            verdict = {"status": "not_run", "message": "Not run: part of this request or its expected answer is hidden or cut."}
        else:
            verdict = _run_row(server, agent, name, row, call, earlier, loop)
        results.append({**verdict, "input": row["input"], "runId": row.get("runId"), "answerChecked": row.get("expectedOutput") is not None and verdict["status"] in ("passed", "other_answer")})
        shown = _show_call(name, *call, limit=100) if call else _short(row["input"], 100)
        print(f"{index}/{len(rows)} {shown}\n    " + verdict["message"].replace("\n", "\n    "), file=sys.stderr, flush=True)
    loop.run_until_complete(loop.shutdown_asyncgens())
    loop.close()
    return results


def _run_row(server: _Host, agent: Callable[..., Any], name: str, row: Dict[str, Any], call: Tuple[List[Any], Dict[str, Any]], earlier: Set[Any],
             loop: asyncio.AbstractEventLoop) -> Dict[str, str]:
    run_id, expected = row.get("runId") or "", row.get("expectedOutput")
    try:
        old = server.load(f"runs/{quote(run_id, safe='')}", None) if run_id else None
        failure = (old or {}).get("failure")
        stored = server.load(f"runs/{quote(run_id, safe='')}/spans?limit=500", None) if failure else None
    except RuntimeError as error:
        return {"status": "not_run", "message": f"Not run: {error}"}
    if old and old["run"]["status"] == "failed" and not failure:
        return {"status": "not_run", "message": "Not run: Uncoil could not say which step failed in the run this came from. Try again in a moment."}
    steps, thrown, answer = _call_agent(agent, (old or {}).get("run", {}).get("name") or name, *call, of=run_id if old else "", loop=loop)
    # Work an earlier row left running can still record steps while this one runs.
    roots = [step for step in steps if not step.get("parentSpanId")]
    root = next((step.get("runId") for step in reversed(roots) if step.get("spanType") == "run_end"), roots[-1].get("runId") if roots else None)
    own = [step for step in steps if step.get("runId") == root or step.get("runId") not in earlier]
    earlier.add(root)
    spans = (stored or {}).get("spans") or []
    verdict = judge_rerun(failure["stepName"] if failure else None, own, thrown, _failed_input(spans, failure.get("stepId")) if failure else None,
                          _failed_message(spans, failure.get("stepId")) if failure else "")
    if verdict["status"] == "passed" and run_id and not old:
        gone = "the run it came from is no longer stored, so the step that failed there could not be looked for."
        if expected is None:
            return _with_answer({"status": "no_evidence", "message": f"Not proven: no error, but {gone} Give this row an expected answer to check instead."}, own)
        verdict["message"] = f"Passed: the answer is the expected one, but {gone}"
    if verdict["status"] != "passed" or expected is None:
        return _with_answer(verdict, own, in_set=True)
    if _same_answer(answer, expected):
        return verdict
    if answer is None:
        return {"status": "other_answer", "message": "Not proven: no error, but the agent returned no answer to compare with the expected one."}
    got = answer if isinstance(answer, str) else json.dumps(answer, ensure_ascii=False, default=str)
    return {"status": "other_answer", "message": f"Another answer: no error, but not the expected answer.\nExpected: {_short(expected, 300)}\nGot: {_short(got, 300)}"}


def _ask(question: str) -> bool:
    """Asks in the terminal. Without one, as in CI or a coding agent, nobody can answer and it counts as no."""
    if not sys.stdin.isatty():
        return False
    print(question, end="", file=sys.stderr, flush=True)
    return sys.stdin.readline().strip().lower() in ("y", "yes")


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="uncoil rerun", description="Runs your agent again with the request of a failed run, and says whether the step that failed gets through now. With --set, runs it once for every row of a saved test set. Your agent's real tools are called, so it asks first. A pass shows that the error is gone, not that the result is right. Exit code 1 unless everything passed.")
    parser.add_argument("run_id", nargs="?", help="The failed run's id. Leave it out with --set")
    parser.add_argument("agent", nargs="?", help="Your agent's function: agent.py:function_name or package.module:function_name")
    parser.add_argument("--input", help="Use this request instead of the recorded one: JSON or plain text; a JSON list is the function's arguments")
    parser.add_argument("--newest-message", action="store_true", help="When the run kept no request, use the newest message of its first model call without asking")
    parser.add_argument("--set", metavar="NAME", help="Run every row of this saved test set instead of one failed run: uncoil rerun --set NAME agent.py:function_name")
    parser.add_argument("--yes", action="store_true", help="Run without asking first")
    parser.add_argument("--key", help="API key (default: UNCOIL_API_KEY)")
    parser.add_argument("--region", choices=["eu", "us"], help="Data region (default: UNCOIL_REGION, else from the key)")
    parser.add_argument("--host", help="Custom host (default: UNCOIL_HOST)")
    # Plain parsing gives up on the agent when an option stands before it (Python 3.12 and older).
    args = parser.parse_intermixed_args(argv)
    # With --set the agent is the only name left, so it lands in the first place.
    if (not args.run_id or args.agent or args.input is not None or args.newest_message) if args.set is not None else not args.agent:
        parser.error("use `uncoil rerun <run_id> agent.py:function_name` or `uncoil rerun --set NAME agent.py:function_name`")
    ask = None if args.yes else _ask
    try:
        if args.set is not None:
            results = run_rerun_set(args.set, args.run_id, ask, args.key, args.region, args.host)
            if results is None:
                print("Not run. Add --yes to run it without this question.", file=sys.stderr)
                return 1
            passed = sum(result["status"] == "passed" for result in results)
            only_errors = sum(result["status"] == "passed" and not result["answerChecked"] for result in results)
            print(f"{passed} of {len(results)} passed." + (f" {only_errors} of those had no expected answer, so only errors were checked." if only_errors else ""))
            return 0 if passed == len(results) else 1
        verdict = run_rerun(args.run_id, args.agent, ask, args.input, args.key, args.region, args.host, newest_message=args.newest_message)
    except RuntimeError as error:
        print(str(error), file=sys.stderr)
        return 1
    if verdict is None:
        print("Not run. Add --yes to run it without this question.", file=sys.stderr)
        return 1
    print(verdict["message"])
    return 0 if verdict["status"] == "passed" else 1
