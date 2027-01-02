"""Spend Guard: limits enforced in code around every step of an agent run. Checks run before a step
starts and raise a GuardStopError, so the model never gets a say. Once a run is stopped it stays stopped."""
import hashlib
import json
import math
import re
import threading
import time
import uuid
import weakref
from collections import OrderedDict
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable, Dict, List, Optional, Tuple, Union
from ._collecting import Var
from ._budget import within_budget
from ._safe import raised_by_signal, say, text_of
from .images import streamed_reply

TRAIL_SIZE = 10
MAX_PERIOD = 4
TOOL_REPEATS_WARNING = 10


@dataclass
class GuardStep:
    name: str
    type: str
    input: Any = None
    # The framework only reports the input once the step has ended, so a repeat is noticed when the next step starts.
    late_input: bool = False
    # A traced agent called as a step. It can rightly be called with the same input many times, so it is no part of the loop check.
    nested_agent: bool = False
    # The agent that takes the step, when that is not the one running now.
    agent: Any = field(default=None, repr=False, compare=False)


@dataclass
class RemoteKillSwitch:
    """A kill switch held outside this process, refreshed in the background."""
    # Asks whether this run is halted: returns {"halted": bool, "scope": ..., "reason": ...}, and may add "max_cost_usd", a project-wide cost cap per run (the run applies the lower of it and its own cap). Raising counts as a failed check.
    check: Callable[[], Dict[str, Any]]
    refresh_ms: float = 2000  # how often to ask
    max_stale_ms: float = 10000  # stop the run when no check has succeeded for this long (fail closed)


@dataclass
class GuardPolicy:
    max_cost_usd: Optional[float] = None  # dollars one run may spend before it is stopped; a call that costs more than expected can take the run past it (see estimate_cost_usd)
    max_tokens: Optional[int] = None  # input plus output tokens one run may use before it is stopped; the last call can go past it
    max_steps: Optional[int] = None  # limit on guarded steps (model calls, tool calls, nested steps)
    max_duration_ms: Optional[float] = None  # limit on wall-clock time
    max_cost_per_user_usd: Optional[float] = None  # dollars one end user may spend across runs in this process within user_window_ms
    user_window_ms: float = 86_400_000  # rolling window for max_cost_per_user_usd (24 hours)
    max_cost_per_session_usd: Optional[float] = None  # dollars one session may spend across runs in this process
    # Cost reserved for a step before it runs. Defaults to the most expensive model call so far for type "llm", else 0.
    estimate_cost_usd: Optional[Callable[[GuardStep], float]] = None
    # None or a dict (max_repeats, window) keeps loop stop on; False turns it off.
    # max_repeats (3) counts back-to-back repeats. max_tool_repeats counts tool calls that repeat with other kinds of
    # steps, such as model calls, in between. It only stops a run when you set it, because an agent that waits for a job
    # does that too; without it the guard prints one warning after 10 repeats.
    loop: Union[None, bool, Dict[str, int]] = None
    on_stop: Optional[Callable[[Dict[str, Any]], None]] = None  # called once when the guard stops the run (or would, with dry_run)
    # Try limits without enforcing them: a limit that would stop the run records one receipt (dryRun: True),
    # calls on_stop and lets the run carry on. Nothing is raised.
    dry_run: bool = False
    # With trace_agent or a root span: obey the run, agent and project kill switch on your Uncoil project.
    remote_kill_switch: Union[bool, Dict[str, float]] = False
    remote: Optional[RemoteKillSwitch] = None


def safe_policy() -> "GuardPolicy":
    """What `guard="safe"` turns on: $5 per run, 100 steps per run, and a stop after 3 identical repeats."""
    return GuardPolicy(max_cost_usd=5, max_steps=100, loop={"max_repeats": 3})


def resolve_guard(guard: Union[None, str, "GuardPolicy"]) -> Optional["GuardPolicy"]:
    """`"safe"` becomes the defaults above; a GuardPolicy is used as given."""
    if guard == "safe":
        return safe_policy()
    if guard is not None and not isinstance(guard, GuardPolicy):
        raise TypeError('guard must be "safe" or a GuardPolicy')
    return guard


GUARD_DOCS_URL = "https://uncoil.dev/docs/spend-guard"

_UNITS = {
    "max_cost_usd": lambda n: f"${round(n, 4):g}",
    "max_duration_ms": lambda n: f"{round(n):g} ms",
    "max_tokens": lambda n: f"{n:g} tokens",
    "user_cap": lambda n: f"${round(n, 4):g}",
    "session_cap": lambda n: f"${round(n, 4):g}",
    "max_steps": lambda n: f"{n:g} steps",
}


def describe_stop(receipt: Dict[str, Any]) -> str:
    """One line naming the limit, the value seen, and what the run had spent when it was stopped."""
    parts = [f"reason {receipt['reason']}"]
    if receipt.get("threshold") is not None and receipt.get("observed") is not None:
        fmt = _UNITS.get(receipt["reason"], lambda n: f"{n:g}")
        parts += [f"limit {fmt(receipt['threshold'])}", f"reached {fmt(receipt['observed'])}"]
    if receipt.get("scope"):
        parts.append(f"scope {receipt['scope']}")
    s = receipt["spent"]
    parts.append(f"spent ${round(s['costUsd'], 4):g}, {s['tokens']} tokens, {s['steps']} steps")
    return "; ".join(parts)


class GuardStopError(Exception):
    code = "guard_stopped"

    def __init__(self, receipt: Dict[str, Any]):
        super().__init__(f"Uncoil guard stopped the run ({receipt['primitive']}): {receipt['message']} [{describe_stop(receipt)}] See {GUARD_DOCS_URL}")
        self.receipt = receipt
        self.primitive = receipt["primitive"]
        self.reason = receipt["reason"]  # machine-readable cause, such as "max_cost_usd" or "repeated_action"
        self.limit = receipt.get("threshold")  # the limit that fired, when the reason has one
        self.observed = receipt.get("observed")  # the value that reached or would have crossed the limit
        self.scope = receipt.get("scope")
        self.failed_closed = receipt.get("failedClosed", False)


def _hash(text: str) -> str:
    """FNV-1a over UTF-16 code units, so it matches the TypeScript SDK for the same text."""
    h = 0x811C9DC5
    data = text.encode("utf-16-le", "surrogatepass")
    for i in range(0, len(data), 2):
        h = ((h ^ (data[i] | data[i + 1] << 8)) * 0x01000193) & 0xFFFFFFFF
    return f"{h:08x}"


_LETTERS = str.maketrans("0123456789abcdef", "ghijklmnopqrstuv")


def _plain(value: Any) -> Any:
    """Whole floats print as integers (as JSON.stringify does) and non-JSON values fall back to str."""
    if isinstance(value, float) and math.isfinite(value) and value == int(value):
        return int(value)
    if isinstance(value, dict):
        return {str(k): _plain(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_plain(v) for v in value]
    # str() would read a streaming reply and leave the caller nothing. Each one is a new answer, so no two may look alike.
    # Letters only: fingerprint() takes digits and hex for ids, which do not count as a difference.
    return value if streamed_reply(value) is None else "stream " + uuid.uuid4().hex.translate(_LETTERS)


def _stable(value: Any) -> str:
    if isinstance(value, str):
        return value
    try:
        return json.dumps(_plain(value), sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)
    except Exception as error:
        if raised_by_signal(error): raise
    try:
        return str(value)
    except Exception as error:  # a value whose own text fails must not end the run
        if raised_by_signal(error): raise
        return type(value).__name__


_ID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
_TIME = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}t[0-9:.]+z?")
_HEX = re.compile(r"\b[0-9a-f]{16,}\b", re.ASCII)
_NUM = re.compile(r"[0-9]{6,}")


def fingerprint(value: Any) -> str:
    """Fingerprint text so near-identical repeats match: ids, timestamps and long numbers do not count as progress."""
    raw = _stable(within_budget(value)) if value is not None else ""
    # A long input often starts with the same instructions every time, so its end counts as well. The first and the last 4,000
    # UTF-16 units, two bytes each, like the TypeScript SDK.
    units = raw.encode("utf-16-le", "surrogatepass")
    if len(units) > 16_000:
        raw = (units[:8_000] + "\n".encode("utf-16-le") + units[-8_000:]).decode("utf-16-le", "surrogatepass")
    text = raw.lower()
    text = _ID.sub("<id>", text)
    text = _TIME.sub("<time>", text)
    text = _HEX.sub("<hex>", text)
    text = _NUM.sub("<n>", text)
    return _hash(re.sub(r"\s+", " ", text).strip())


def _exact(value: Any) -> Optional[str]:
    """Hash of the complete value, so calls for different records never match. None when it cannot be read in full."""
    try:
        if within_budget(value) is not value:
            return None
        text = value if isinstance(value, str) else json.dumps(_plain(value), sort_keys=True, default=str)
        return hashlib.sha256(text.encode("utf-8", "surrogatepass")).hexdigest()
    except Exception as error:
        if raised_by_signal(error): raise
        return None


def _is_tool(kind: str) -> bool:
    return kind in ("tool", "retrieval")


def _error_text(error: Any) -> str:
    return f"{type(error).__name__}: {text_of(error)}" if isinstance(error, BaseException) else str(error)


def _now_ms() -> float:
    """For durations only, on a clock that does not jump when the machine sets its time."""
    return time.monotonic() * 1000


# Guards of runs in progress in this process, and the agents that stay stopped until someone resumes them.
_lock = threading.RLock()
_active: "set[SpendGuard]" = set()
_killed_agents: Dict[str, str] = {}
_killed_everything: Optional[str] = None
# The agent running now, so each agent's steps are only compared with its own.
_current_agent: "Var[Any]" = Var("uncoil_agent", default=None)
_current: "Var[Optional[SpendGuard]]" = Var("uncoil_guard", default=None)


def current_guard() -> Optional["SpendGuard"]:
    """The Spend Guard of the run in progress, if it has one: use it to `checkpoint(state)` or watch `stopped_event`."""
    return _current.get()


def kill_run(run_id: str, reason: str = "Run stopped by kill switch.") -> bool:
    """Stop one run in progress now. Returns False when no run with that id is in progress in this process."""
    with _lock:
        found = [g for g in _active if g.run_id == run_id]
    for guard in found:
        guard.kill(reason)
    return bool(found)


def kill_agent(agent: str, reason: Optional[str] = None) -> None:
    """Stop every run of this agent now, and refuse new runs of it until `resume_agent` is called."""
    reason = reason or f'Agent "{agent}" stopped by kill switch.'
    with _lock:
        _killed_agents[agent] = reason
        found = [g for g in _active if g.agent == agent]
    for guard in found:
        guard.kill(reason)


def kill_all(reason: str = "All agents stopped by kill switch.") -> None:
    """Stop every guarded run in this process, and refuse new ones until `resume_all` is called."""
    global _killed_everything
    with _lock:
        _killed_everything = reason
        found = list(_active)
    for guard in found:
        guard.kill(reason)


def resume_agent(agent: str) -> None:
    """Let new runs of a killed agent start again. Runs that were stopped stay stopped."""
    with _lock:
        _killed_agents.pop(agent, None)


def resume_all() -> None:
    """Undo `kill_all` and every `kill_agent`, so new runs can start."""
    global _killed_everything
    with _lock:
        _killed_everything = None
        _killed_agents.clear()


def reset_after_fork() -> None:
    """In a forked child: another thread of the parent may have held a lock at that moment, and its runs do not go on here. The run
    this thread is in does."""
    global _lock
    _lock = threading.RLock()
    _active.clear()
    guard = _current.get()
    while guard is not None:
        guard._lock = threading.RLock()
        if not guard._closed: _active.add(guard)
        guard = guard._outer


MAX_TRACKED = 1000


def _cycle(w: List[Dict[str, Any]], nxt: Dict[str, Any], repeats: int) -> int:
    """The length (1 to 4) of a cycle that already ran `repeats` times and that `nxt` would continue, or 0."""
    for period in range(1, MAX_PERIOD + 1):
        span = period * repeats
        if len(w) < span:
            break
        tail = w[-span:]
        cyclic = all(i < period or (e["signature"] == tail[i - period]["signature"] and e["outcome"] == tail[i - period]["outcome"]) for i, e in enumerate(tail))
        due = tail[span - period]
        if cyclic and due["signature"] == nxt["signature"] and nxt.get("outcome", due["outcome"]) == due["outcome"]:
            return period
    return 0


class _SpendLedger:
    """Spend per key as (time, dollars) entries. The least recently used key is evicted past MAX_TRACKED, so memory stays bounded."""

    def __init__(self) -> None:
        self._map: "OrderedDict[str, List[tuple]]" = OrderedDict()

    def total(self, key: str, window_ms: float, now: float) -> float:
        with _lock:
            entries = self._map.get(key)
            if entries is None:
                return 0.0
            self._map.move_to_end(key)
            return sum(cost for at, cost in entries if now - at < window_ms)

    def add(self, key: str, cost: float, window_ms: float, now: float) -> None:
        with _lock:
            kept = [e for e in self._map.get(key, []) if now - e[0] < window_ms]
            kept.append((now, cost))
            self._map[key] = kept
            self._map.move_to_end(key)
            if len(self._map) > MAX_TRACKED:
                self._map.popitem(last=False)

    def clear(self) -> None:
        with _lock:
            self._map.clear()


_user_spend = _SpendLedger()
_warned_no_cost = False
_session_spend = _SpendLedger()


def reset_guard_spend() -> None:
    """Forget all per-user and per-session spend, for tests and processes that reset state."""
    _user_spend.clear()
    _session_spend.clear()


class SpendGuard:
    def __init__(self, policy: Optional[GuardPolicy] = None, run_id: Optional[str] = None, agent: Optional[str] = None,
                 user_id: Optional[str] = None, session_id: Optional[str] = None, outer: "Optional[SpendGuard]" = None, owner: Any = None):
        self.policy = policy or GuardPolicy()
        self.run_id = run_id
        self.agent = agent
        self.user_id = user_id or None
        self.session_id = session_id or None
        # The guard of the agent that called this one: it sees every step too, and stopping it stops this one.
        self._outer = outer
        self._outer_reserves: Dict[int, Tuple[GuardStep, float]] = {}  # the step is kept with its id, so the id stays taken
        # The agent this guard belongs to. A step reported outside any agent, as some frameworks do, is compared with its steps.
        self._owner = owner
        self._inner: "set[SpendGuard]" = set()
        self.stopped_event = threading.Event()  # set when the guard stops the run, so in-flight work can watch it
        self._lock = threading.RLock()
        self._started_at = _now_ms()
        self._cost = 0.0
        self._reserved = 0.0
        self._max_step_cost = 0.0
        self._tokens = 0
        self._steps = 0
        self._trail: List[Dict[str, Any]] = []
        # The latest steps of each agent, and its tool steps on their own: a model turn between two identical tool calls does not
        # make them progress. Agents working side by side often take the same step, which is no loop.
        self._windows: "weakref.WeakKeyDictionary[Any, Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]]" = weakref.WeakKeyDictionary()
        self._warned_repeats = False
        self._recorded = 0
        self._outran = False  # a step reported by a framework finished after the stop, so the framework never saw it
        self._obeyed = False  # a framework ended an agent because of the stop
        self._checkpoint: Any = None
        self._receipt: Optional[Dict[str, Any]] = None
        self._would_stop: Optional[Dict[str, Any]] = None  # dry run: the first stop the guard would have made
        self._untold: List[Dict[str, Any]] = []  # receipts `on_stop` still has to get
        self._remote_ok_at = 0.0
        self._remote_cap: Optional[float] = None
        self._timer: Optional[threading.Timer] = None
        # Set when the run ends: background checks and the deadline timer must not stop a finished run.
        self._closed = False
        with _lock:
            _active.add(self)
            held = _killed_everything or (_killed_agents.get(agent) if agent is not None else None)
        if held:
            self.kill(held)
        if outer:
            with outer._lock:
                outer._inner.add(self)
            if outer.stopped_event.is_set():
                self._signal_stop()

    def _signal_stop(self) -> None:
        """Tell work in flight that it was stopped, also inside the nested agents."""
        self.stopped_event.set()
        with self._lock:
            inner = list(self._inner)
        for guard in inner:
            guard._signal_stop()

    @property
    def stopped(self) -> Optional[Dict[str, Any]]:
        return self._receipt or (self._outer.stopped if self._outer else None)

    def note_outran(self, how_to_stop: Optional[str] = "The run will go on unless one of its hooks raises GuardStopError when current_guard().stopped is set.") -> None:
        """A framework that only reports its steps finished one after the stop: nothing refused it. `how_to_stop` is
        None when the run was already ending, so there is nothing to warn about."""
        # One warning is enough when both this agent and the one around it were stopped.
        if self._outer: self._outer.note_outran(None if self._receipt else how_to_stop)
        with self._lock:
            if not self._receipt or self._outran: return
            self._outran = True
        if how_to_stop: say(f"Uncoil Spend Guard: a limit was reached, but the agent framework was not stopped by it. {how_to_stop}")

    def note_obeyed(self) -> None:
        """A framework ended an agent because of the stop, so the run ends as stopped even if another agent in it finished."""
        if self._outer: self._outer.note_obeyed()
        with self._lock:
            if self._receipt: self._obeyed = True

    @property
    def ran_past_stop(self) -> bool:
        """True when a stop never reached the agent framework, so the run went on and its answer is real. A kill
        switch always ends the run as stopped."""
        if self._receipt is None: return self._outer is not None and self._outer.ran_past_stop
        return self._outran and not self._obeyed and self._receipt["primitive"] != "kill_switch"

    def close(self) -> None:
        """The run has ended: it no longer receives kill switch calls."""
        with self._lock:
            self._closed = True
        with _lock:
            _active.discard(self)
        if self._outer:
            with self._outer._lock:
                self._outer._inner.discard(self)
        self._cancel_timer()

    def _cancel_timer(self) -> None:
        with self._lock:
            timer, self._timer = self._timer, None
        if timer:
            timer.cancel()

    def start(self) -> None:
        """Ask the remote kill switch once before the run starts, then keep asking in the background. A failed
        first check stops the run; later failures stop it once no check has succeeded for `max_stale_ms`."""
        remote = self.policy.remote
        if not remote or self._receipt or self._timer:
            return
        self._remote_ok_at = _now_ms()
        self._refresh(first=True)
        if self._receipt:
            return
        self._schedule(remote)

    def _schedule(self, remote: RemoteKillSwitch) -> None:
        def tick():
            if self._receipt or self._closed:
                return
            self._refresh()
            if not self._receipt:
                self._schedule(remote)
        with self._lock:
            if self._receipt or self._closed:
                return
            self._timer = threading.Timer(remote.refresh_ms / 1000, tick)
            self._timer.daemon = True
            self._timer.start()

    def _refresh(self, first: bool = False) -> None:
        remote = self.policy.remote
        if remote is None:
            return
        began = _now_ms()
        try:
            answer = remote.check()
            # A reply slower than max_stale_ms counts as a failed check.
            if _now_ms() - began > remote.max_stale_ms:
                raise TimeoutError(f"no answer within {remote.max_stale_ms:g} ms")
            self._remote_ok_at = _now_ms()
            if self._closed:
                return
            cap = answer.get("max_cost_usd") if answer else None
            # A failed check never reaches this line, so the last cap seen stays in force.
            self._remote_cap = cap if isinstance(cap, (int, float)) and not isinstance(cap, bool) and cap > 0 else None
            if answer and answer.get("halted"):
                self.kill(answer.get("reason") or "Stopped by kill switch.", answer.get("scope"))
        except Exception as error:
            if not self._closed and (first or _now_ms() - self._remote_ok_at >= remote.max_stale_ms):
                self._stale_remote(error)

    def _stale_remote(self, cause: Any = None, locked: bool = False) -> None:
        detail = "" if cause is None else f": {_error_text(cause)}"
        self._trip("kill_switch", "check_failed", f"The kill switch could not be checked, so the run was stopped to be safe{detail}", failed_closed=True, locked=locked)

    def enforce_deadline(self) -> None:
        """Stop a run that has gone past `max_duration_ms`, even in the middle of a step."""
        elapsed, limit = _now_ms() - self._started_at, self.policy.max_duration_ms
        if limit is not None and elapsed >= limit and not self._receipt and not self._closed:
            self._trip("cost_cap", "max_duration_ms", "The run has used up its time limit.", threshold=limit, observed=elapsed)

    def checkpoint(self, state: Any) -> None:
        """Save the latest state worth keeping; it is attached to the receipt if the run is stopped."""
        self._checkpoint = state

    def kill(self, reason: str = "Stopped by kill switch.", scope: Optional[str] = "process") -> GuardStopError:
        """Stop the run now. Later steps are refused and `stopped_event` is set."""
        return self._trip("kill_switch", "killed", reason, scope=scope or "process")

    def before_step(self, step: GuardStep) -> float:
        """Check a step before it runs. Raises GuardStopError when any limit is reached; returns the cost reserved
        for the step, which `after_step` releases. A check that raises stops the run (fail closed)."""
        if step.agent is None: step.agent = _current_agent.get()
        try:
            with self._lock:
                reserve = self._check_step(step)
                if not self._lets_go(self._agent_of(step)): self._steps += 1
                self._reserved += reserve
        finally:
            self._tell()
        if self._outer:
            outer_reserve = self._outer.before_step(step)
            with self._lock:
                self._outer_reserves[id(step)] = (step, outer_reserve)
        return reserve

    def _added_outside(self, id_name: str, cap: str) -> bool:
        """Whether the guard of an agent around this one adds the same user's or session's spend, which must count once."""
        outer = self._outer
        return outer is not None and ((getattr(outer, id_name) == getattr(self, id_name) and getattr(outer.policy, cap) is not None) or outer._added_outside(id_name, cap))

    def check(self, step: GuardStep) -> None:
        """The check of `before_step` without counting the step, for frameworks that report the step itself later."""
        try:
            self._check_step(step)
        finally:
            self._tell()
        if self._outer: self._outer.check(step)

    def _lets_go(self, agent: Any) -> bool:
        """An agent still running after the one around it has ended is no longer held to that one's limits, nor counted for
        them. Work the ended agent left behind itself still is."""
        return self._closed and agent is not (self._owner or self)

    def _check_step(self, step: GuardStep) -> float:
        with self._lock:
            if self._receipt:
                raise GuardStopError(self._receipt)
            if self._lets_go(self._agent_of(step)): return 0.0
            primitive = "kill_switch"
            try:
                remote = self.policy.remote
                if remote and self._timer and _now_ms() - self._remote_ok_at >= remote.max_stale_ms:
                    self._stale_remote(locked=True)
                if self._receipt:
                    raise GuardStopError(self._receipt)
                primitive = "cost_cap"
                p = self.policy
                elapsed = _now_ms() - self._started_at
                if p.max_duration_ms is not None and elapsed >= p.max_duration_ms:
                    self._limit(step, "max_duration_ms", p.max_duration_ms, elapsed, "The run has used up its time limit.")
                if p.max_steps is not None and self._steps + 1 > p.max_steps:
                    self._limit(step, "max_steps", p.max_steps, self._steps + 1, "The run would start more steps than allowed.")
                reserve = p.estimate_cost_usd(step) if p.estimate_cost_usd else self._max_step_cost if step.type == "llm" else 0
                if isinstance(reserve, bool) or not isinstance(reserve, (int, float)) or not math.isfinite(reserve) or reserve < 0:
                    raise ValueError(f"estimate_cost_usd returned {reserve!r}")
                max_cost = p.max_cost_usd if self._remote_cap is None else min(p.max_cost_usd if p.max_cost_usd is not None else math.inf, self._remote_cap)
                if max_cost is not None:
                    projected = self._cost + self._reserved + reserve
                    if self._cost >= max_cost or (reserve > 0 and projected > max_cost):
                        self._limit(step, "max_cost_usd", max_cost, projected, "The next step could take the run over its cost cap.")
                if p.max_tokens is not None and self._tokens >= p.max_tokens:
                    self._limit(step, "max_tokens", p.max_tokens, self._tokens, "The run has used its token budget.")
                if p.max_cost_per_user_usd is not None and self.user_id is not None:
                    spent = _user_spend.total(self.user_id, p.user_window_ms, _now_ms())
                    if spent >= p.max_cost_per_user_usd:
                        self._limit(step, "user_cap", p.max_cost_per_user_usd, spent, "This user has used up their spend allowance.")
                if p.max_cost_per_session_usd is not None and self.session_id is not None:
                    spent = _session_spend.total(self.session_id, math.inf, _now_ms())
                    if spent >= p.max_cost_per_session_usd:
                        self._limit(step, "session_cap", p.max_cost_per_session_usd, spent, "This session has used up its spend allowance.")
                primitive = "loop_stop"
                self._check_loop(step)
                return reserve
            except GuardStopError:
                raise
            except Exception as error:
                if raised_by_signal(error): raise
                stop = self._trip(primitive, "check_failed", f"A guard check failed, so the run was stopped to be safe: {_error_text(error)}", failed_closed=True, step=step, locked=True)
                if self.policy.dry_run:
                    return 0
                raise stop from error

    def _outer_reserve(self, step: GuardStep) -> float:
        with self._lock:
            return self._outer_reserves.pop(id(step), (step, 0))[1]

    def forget(self, step: GuardStep, reserved: float = 0) -> None:
        """Take back a step that `before_step` counted, because something that knows more about it checks and counts it."""
        if self._outer: self._outer.forget(step, self._outer_reserve(step))
        with self._lock:
            self._steps -= 1
            self._reserved = max(0, self._reserved - reserved)

    def record(self, step: GuardStep, result: Optional[Dict[str, Any]] = None) -> None:
        """Count a step a framework only reported once it was under way. Nothing is checked here: the next `check` decides."""
        self._count_recorded(step)
        self.after_step(step, result)

    def _count_recorded(self, step: GuardStep) -> None:
        with self._lock:
            if not self._lets_go(self._agent_of(step)): self._steps += 1
        if self._outer: self._outer._count_recorded(step)

    def add_spend(self, cost: float, tokens: int, step_cost: Optional[float] = None) -> None:
        """Add spend to a step that was already recorded. `step_cost` is what that step has cost in total."""
        if self._outer: self._outer.add_spend(cost, tokens, step_cost)
        self._spend(cost, tokens, step_cost, _current_agent.get())

    def _spend(self, cost: float, tokens: int, step_cost: Optional[float] = None, agent: Any = None) -> None:
        """Counts spend here only. The guard around this one is told by the caller."""
        with self._lock:
            counts = not self._lets_go(agent or self._owner or self)
            if counts: self._tokens += tokens
            if cost <= 0:
                return
            if counts:
                self._cost += cost
                self._max_step_cost = max(self._max_step_cost, cost if step_cost is None else step_cost)
            now = _now_ms()
            if self.user_id is not None and self.policy.max_cost_per_user_usd is not None and not self._added_outside("user_id", "max_cost_per_user_usd"):
                _user_spend.add(self.user_id, cost, self.policy.user_window_ms, now)
            if self.session_id is not None and self.policy.max_cost_per_session_usd is not None and not self._added_outside("session_id", "max_cost_per_session_usd"):
                _session_spend.add(self.session_id, cost, math.inf, now)

    def after_step(self, step: GuardStep, result: Optional[Dict[str, Any]] = None, reserved: float = 0) -> None:
        """Record what a step cost and returned (keys: cost_usd, input_tokens, output_tokens, output, error).
        `shown_error` is what the receipt says in place of an error text that is not sent.
        Spend is counted even when the guard has already stopped the run."""
        result = result or {}
        # A reply that still streams has no result yet, and reading it for one would take it from the caller.
        if streamed_reply(result.get("output")) is not None: result = {**result, "output": None}
        if self._outer:
            self._outer.after_step(step, result, self._outer_reserve(step))
        raw_cost = result.get("cost_usd")
        cost = float(raw_cost) if isinstance(raw_cost, (int, float)) and not isinstance(raw_cost, bool) and math.isfinite(raw_cost) and raw_cost > 0 else 0.0
        error = None if result.get("error") is None else _error_text(result["error"])
        global _warned_no_cost
        capped = self.policy.max_cost_usd is not None or self._remote_cap is not None
        if capped and not _warned_no_cost and step.type == "llm" and raw_cost is None and error is None:
            _warned_no_cost = True
            say("Uncoil Warning: this run has a dollar cap, but its model calls report no cost, so the cap cannot stop them. Pass calculate_cost to the provider wrapper, or call step.set(cost_usd=...).")
        # Calls whose input or result was not recorded may all be different, so they never count as repeats.
        unknown_input = step.input is None or step.input == ""
        unknown = unknown_input or (error is None and result.get("output") is None)
        with self._lock:
            self._recorded += 1
            unique = f"unknown:{self._recorded}"
        exact_input = _exact([step.name, step.input]) if _is_tool(step.type) and not unknown else None
        entry: Dict[str, Any] = {
            "name": step.name, "type": step.type,
            "signature": fingerprint([step.type, step.name, step.input]),
            "outcome": f"error:{fingerprint(error)}" if error else fingerprint(result.get("output")),
        }
        if cost: entry["costUsd"] = cost
        if error:
            entry["error"] = str(result.get("shown_error") or error)[:300]
            # This error text says nothing about the cause, so it only counts as the same error for the same step and input.
            if step.late_input or result.get("vague_error"): entry["outcome"] = f"error:{(exact_input or unique) if result.get('vague_error') else _exact(error)}"
        with self._lock:
            self._reserved = max(0.0, self._reserved - reserved)
            counts = (result.get(key) for key in ("input_tokens", "output_tokens"))
            self._spend(cost, sum(int(value) for value in counts if isinstance(value, (int, float)) and math.isfinite(value)), agent=self._agent_of(step))
            self._trail = (self._trail + [entry])[-TRAIL_SIZE:]
            if self.policy.loop is not False and not step.nested_agent:
                size = (self.policy.loop or {}).get("window", 20) if isinstance(self.policy.loop, dict) else 20
                steps, tools = self._window_of(step)
                if _is_tool(step.type):
                    outcome = _exact(result.get("output")) if error is None else f"error:{_exact(error)}"
                    seen = {"signature": exact_input, "outcome": outcome} if exact_input and outcome else {"signature": unique, "outcome": unique}
                    tools = (tools + [{**entry, **seen}])[-(MAX_PERIOD * self._tool_repeats() + 1):]
                self._windows[self._agent_of(step)] = ((steps + [{**entry, "signature": unique} if unknown_input else entry])[-size:], tools)

    def _agent_of(self, step: GuardStep) -> Any:
        return step.agent or _current_agent.get() or self._owner or self

    def _window_of(self, step: GuardStep) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
        return self._windows.get(self._agent_of(step), ([], []))

    def _tool_repeats(self) -> int:
        """The limit from the policy, or else the count to warn at. That is never below `max_repeats`."""
        loop = self.policy.loop if isinstance(self.policy.loop, dict) else {}
        return max(2, int(loop.get("max_tool_repeats") or max(TOOL_REPEATS_WARNING, loop.get("max_repeats") or 0)))

    def _check_tools(self, step: GuardStep, w: List[Dict[str, Any]], nxt: Dict[str, Any]) -> None:
        """Stops the run at `max_tool_repeats` if the policy sets it, and only warns, once, if it does not."""
        repeats = self._tool_repeats()
        if isinstance(self.policy.loop, dict) and self.policy.loop.get("max_tool_repeats"):
            return self._check_cycle(step, w, nxt, repeats)
        if self._warned_repeats or not _cycle(w, nxt, repeats): return
        self._warned_repeats = True
        say(f'Uncoil Warning: "{nxt["name"]}" keeps running with the same input and result ({repeats} times so far) in run {self.run_id}. The run goes on. To stop runs like this, set loop={{"max_tool_repeats": {repeats}}} on the guard.')

    def _check_loop(self, step: GuardStep) -> None:
        """Trips when the next step would continue a cycle (period 1 to 4) that already ran `max_repeats` times
        with the same results, or when the last `max_repeats` failures in the window all share one error. Tool steps
        are also compared on their own, by complete input and result and up to `max_tool_repeats`, because the model
        turns between them differ every time."""
        if self.policy.loop is False or step.nested_agent:
            return
        # Fewer than two repeats would stop ordinary retries, so smaller values are raised to 2.
        configured = self.policy.loop.get("max_repeats") if isinstance(self.policy.loop, dict) else None
        repeats = max(2, int(configured)) if configured else 3
        steps, tools = self._window_of(step)
        if step.late_input:
            # This step's input is not known yet, so look at whether the last one already went past the limit.
            if tools: self._check_tools(step, tools[:-1], tools[-1])
        else:
            nxt = {"name": step.name, "signature": fingerprint([step.type, step.name, step.input])}
            self._check_cycle(step, steps, nxt, repeats)
            signature = _exact([step.name, step.input]) if _is_tool(step.type) else None
            if signature: self._check_tools(step, tools, {"name": step.name, "signature": signature})
        last = [e for e in steps if e.get("error")][-repeats:]
        if len(last) == repeats and all(e["outcome"] == last[0]["outcome"] for e in last):
            self._limit(step, "repeated_error", repeats, repeats, f"The run hit the same error {repeats} times: {last[0]['error']}", "loop_stop")

    def _check_cycle(self, step: GuardStep, w: List[Dict[str, Any]], nxt: Dict[str, Any], repeats: int) -> None:
        period = _cycle(w, nxt, repeats)
        if period:
            message = f'"{nxt["name"]}" already ran {repeats} times in a row with the same result.' if period == 1 else f"The run is cycling through the same {period} steps with the same results."
            self._limit(step, "repeated_action" if period == 1 else "action_cycle", repeats, repeats, message, "loop_stop")

    def _limit(self, step: GuardStep, reason: str, threshold: float, observed: float, message: str, primitive: str = "cost_cap"):
        stop = self._trip(primitive, reason, message, threshold=threshold, observed=observed, step=step, locked=True)
        if not self.policy.dry_run:
            raise stop

    def _tell(self) -> None:
        """Call `on_stop` for a stop made under the lock, once that is free: the app's code may wait for a tool that needs it to end."""
        while self._untold:
            try:
                receipt = self._untold.pop()
            except IndexError:
                return  # another thread took it
            self._on_stop(receipt)

    def _on_stop(self, receipt: Dict[str, Any]) -> None:
        try:
            if self.policy.on_stop: self.policy.on_stop(receipt)
        except Exception as error:  # a failing listener cannot reopen the run
            if raised_by_signal(error): raise

    def _trip(self, primitive: str, reason: str, message: str, threshold: Optional[float] = None, observed: Optional[float] = None,
              failed_closed: bool = False, scope: Optional[str] = None, step: Optional[GuardStep] = None, locked: bool = False) -> GuardStopError:
        """Stop the run. `locked` is for a caller that holds the lock: it calls `_tell` after letting go of it."""
        with self._lock:
            if self._receipt:
                return GuardStopError(self._receipt)
            if self.policy.dry_run and self._would_stop:
                return GuardStopError(self._would_stop)
            receipt: Dict[str, Any] = {"primitive": primitive, "reason": reason, "message": message, "failedClosed": failed_closed}
            if scope is not None: receipt["scope"] = scope
            if threshold is not None: receipt["threshold"] = threshold
            if observed is not None: receipt["observed"] = observed
            receipt["runId"], receipt["agent"] = self.run_id, self.agent
            if step is not None: receipt["attemptedStep"] = {"name": step.name, "type": step.type}
            receipt["spent"] = {"costUsd": self._cost, "tokens": self._tokens, "steps": self._steps, "durationMs": _now_ms() - self._started_at}
            receipt["trail"] = list(self._trail)
            if self._checkpoint is not None: receipt["checkpoint"] = self._checkpoint
            if self.policy.dry_run: receipt["dryRun"] = True
            receipt["stoppedAt"] = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
            if self.policy.dry_run:
                self._would_stop = receipt
            else:
                self._receipt = receipt
        if not self.policy.dry_run:
            self._cancel_timer()
            self._signal_stop()
        if locked: self._untold.append(receipt)
        else: self._on_stop(receipt)
        return GuardStopError(receipt)
