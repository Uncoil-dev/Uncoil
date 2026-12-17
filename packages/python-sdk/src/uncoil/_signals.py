"""Process-local coordination for span delivery and evaluation signals."""
from __future__ import annotations

import queue
import threading
import weakref
from concurrent.futures import Future
from typing import Callable, Tuple, TypedDict


class _Identity:
    """Opaque handle shared only while a credential has active work."""


Scope = Tuple[str, str, _Identity, str]


class _Run(TypedDict):
    pending: dict[Future[bool], tuple[str, bool]]
    accepted: bool


_identities: weakref.WeakValueDictionary[str, _Identity] = weakref.WeakValueDictionary()
_lock = threading.RLock()
_runs: dict[Scope, _Run] = {}
_scores: dict[tuple[Scope, str | None, str], Future[None]] = {}
_jobs: queue.Queue[Callable[[], None]] = queue.Queue(maxsize=8192)
_worker_count = 0


def scope(host, project, key, run):
    with _lock:
        identity = _identities.get(key)
        if identity is None:
            identity = _Identity()
            _identities[key] = identity
    return host, project, identity, run


def register(key, span_id, root):
    future = Future()
    with _lock:
        run = _runs.setdefault(key, {"pending": {}, "accepted": False})
        run["pending"][future] = (span_id, root)
    return future


def settle(key, future, accepted):
    with _lock:
        run = _runs.get(key)
        if not run or future not in run["pending"]:
            return
        del run["pending"][future]
        run["accepted"] |= accepted
        if not run["pending"]:
            del _runs[key]
    future.set_result(accepted)


def dependencies(key, span_id):
    with _lock:
        run = _runs.get(key)
        if not run:
            return []
        pending = run["pending"]
        if span_id:
            return [f for f, (sid, _) in pending.items() if sid == span_id]
        roots = [f for f, (_, root) in pending.items() if root]
        if roots:
            return roots
        return [] if run["accepted"] else list(pending)


def _worker():
    while True:
        job = _jobs.get()
        try:
            job()
        except BaseException:
            pass
        finally:
            _jobs.task_done()


def submit(key, deps, send):
    """Run after dependencies and the previous write have settled."""
    global _worker_count
    result = Future()
    with _lock:
        previous = _scores.get(key) if key else None
        if deps or previous:
            # Keep successfully started workers if a later start fails.
            # Subsequent attempts only start the missing workers.
            try:
                while _worker_count < 8:
                    threading.Thread(target=_worker, name="uncoil-signal", daemon=True).start()
                    _worker_count += 1
            except Exception as exc:
                result.set_exception(exc)
                return result
        if key:
            _scores[key] = result

    def cleanup(_):
        with _lock:
            if key and _scores.get(key) is result:
                del _scores[key]
    result.add_done_callback(cleanup)

    def execute():
        try:
            send(not deps or any(f.result() for f in deps))
        except BaseException as exc:
            result.set_exception(exc)
        else:
            result.set_result(None)

    waiting = list(dict.fromkeys(deps + ([previous] if previous else [])))
    if not waiting:
        execute()
        return result

    def ready(_=None):
        with _lock:
            if not all(f.done() for f in waiting) or getattr(ready, "started", False):
                return
            ready.started = True
        try:
            _jobs.put_nowait(execute)
        except queue.Full:
            result.set_exception(RuntimeError("Evaluation signal queue is full"))

    for f in waiting:
        f.add_done_callback(ready)
    ready()
    return result


def reset_after_fork():
    global _identities, _lock, _runs, _scores, _jobs, _worker_count
    _identities = weakref.WeakValueDictionary()
    _lock = threading.RLock()
    _runs = {}
    _scores = {}
    _jobs = queue.Queue(maxsize=8192)
    _worker_count = 0
