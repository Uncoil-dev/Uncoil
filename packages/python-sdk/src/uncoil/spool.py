"""Crash-safe copy of spans on disk.

Each span is appended to a JSONL file before it is sent, and a ``{"done": spanId}`` line follows once
Uncoil answers, so the spans of a process that crashed or lost its network are sent by the next client
that starts with the same API key.
"""
import hashlib
import itertools
import json
import os
import re
import sys
import threading
import time
from typing import Any, Callable, Dict, List, Optional, Tuple, Union

# A spool file stops taking new spans past this size; those spans are still sent, just not kept on disk.
MAX_SPOOL_FILE_BYTES = 10 * 1024 * 1024
# A full spool file is rewritten only when that frees at least this much.
MIN_COMPACT_BYTES = MAX_SPOOL_FILE_BYTES // 4
# Spool files older than this are deleted unread on the next start, whatever key wrote them.
MAX_SPOOL_AGE_SECONDS = 7 * 24 * 60 * 60
_ON = ("1", "true", "yes", "on")
_IMPORTED_AT = time.time()
_COUNTER = itertools.count()
# A crash during a replay or a rewrite leaves a .claim or .tmp file, which is only cleaned up.
_NAME = re.compile(r"^([0-9a-f]{12})\.(\d+)\.[\w-]+\.jsonl(\.claim-\d+|\.tmp)?$")


def _process_alive(pid: int) -> bool:
    if sys.platform == "win32":
        # os.kill on Windows ends the process, so ask the kernel whether it is still running instead.
        import ctypes

        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)  # type: ignore[attr-defined]
        kernel32.OpenProcess.restype = ctypes.c_void_p
        handle = kernel32.OpenProcess(0x1000, False, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
        if not handle:
            return ctypes.get_last_error() == 5  # type: ignore[attr-defined]  # access denied: it exists
        try:
            code = ctypes.c_ulong()
            kernel32.GetExitCodeProcess(handle, ctypes.byref(code))
            return code.value == 259  # STILL_ACTIVE
        finally:
            kernel32.CloseHandle(handle)
    try:
        os.kill(pid, 0)
        return True
    except PermissionError:
        return True
    except OSError:
        return False


class Spool:
    def __init__(self, directory: str, prefix: str):
        self.dir = directory
        self.prefix = prefix
        self._start()

    def _start(self) -> None:
        self._pid = os.getpid()
        self.file = os.path.join(self.dir, f"{self.prefix}.{self._pid}.{int(time.time() * 1000)}-{next(_COUNTER)}.jsonl")
        self._bytes = 0
        self._open: Dict[str, str] = {}
        self._open_bytes = 0  # room the spans in _open take in the file; the rest of _bytes can be freed by a compact
        self._broken = False
        self._lock = threading.Lock()

    @classmethod
    def create(cls, api_key: str, option: Union[bool, str, None]) -> Optional["Spool"]:
        """Off unless the app asks for it: ``option`` True, "on" or a folder path, or UNCOIL_SPOOL=on. UNCOIL_SPOOL_DIR only picks the folder."""
        try:
            if option is None:
                option = (os.environ.get("UNCOIL_SPOOL") or "").strip().lower() in _ON
            text = option.strip() if isinstance(option, str) else ""
            if not api_key or not (option is True or text) or text.lower() in ("0", "false", "no", "off"):
                return None
            directory = text if text and text.lower() not in _ON else (os.environ.get("UNCOIL_SPOOL_DIR") or "").strip() or os.path.join(os.path.expanduser("~"), ".uncoil", "spool")
            # Files are grouped by key without writing the key to disk; the TypeScript SDK derives the same prefix.
            return cls(directory, hashlib.pbkdf2_hmac("sha256", api_key.encode(), b"uncoil-spool", 10_000, dklen=6).hex())
        except Exception:
            return None

    def _after_fork(self) -> None:
        """A forked child starts its own file and lock, so it never rewrites the parent's lines; the parent still owns its spans."""
        if self._pid != os.getpid():
            self._start()

    def _append(self, line: str) -> None:
        if self._broken:
            return
        try:
            if self._bytes == 0:
                os.makedirs(self.dir, mode=0o700, exist_ok=True)
            # Spans can hold prompts, so only the user who runs the app may read them.
            fd = os.open(self.file, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600)
            with os.fdopen(fd, "a", encoding="utf-8") as handle:
                handle.write(line + "\n")
            self._bytes += len(line.encode()) + 1
        except Exception:
            # A read-only or full disk (serverless, locked-down containers) turns the spool off; sending goes on.
            self._broken = True

    @property
    def keeps_spans(self) -> bool:
        """False once the disk turned out to be unusable."""
        return not self._broken

    def write(self, span_id: str, line: str) -> None:
        """Keep a span on disk until ``done`` is called for it."""
        self._after_fork()
        if self._broken:
            return  # nothing is kept on disk, so nothing is kept in memory either
        size = len(line.encode()) + 1
        with self._lock:
            # Answered spans only take room until the next compact, so a busy app clears them before giving up on the disk copy.
            # It rewrites the whole file, so it has to free a good part of it: otherwise every span of a full spool would rewrite it again.
            if self._bytes + size > MAX_SPOOL_FILE_BYTES and self._bytes - self._open_bytes >= MIN_COMPACT_BYTES:
                self._compact()
            if self._bytes + size > MAX_SPOOL_FILE_BYTES:
                return
            self._forget(span_id)
            self._open[span_id] = line
            self._open_bytes += size
            self._append(line)

    def done(self, span_id: str) -> None:
        """Uncoil answered for this span, so it is not sent again after a crash."""
        self._after_fork()
        with self._lock:
            if self._forget(span_id):
                self._append(json.dumps({"done": span_id}))

    def _forget(self, span_id: str) -> bool:
        line = self._open.pop(span_id, None)
        if line is None:
            return False
        self._open_bytes -= len(line.encode()) + 1
        return True

    def compact(self) -> None:
        self._after_fork()
        with self._lock:
            self._compact()

    def _compact(self) -> None:
        """Rewrite the file with only unanswered spans; a temp file and rename keep it whole through a crash."""
        if self._broken or self._bytes == 0:
            return
        try:
            if not self._open:
                os.remove(self.file)
                self._bytes = 0
                return
            text = "\n".join(self._open.values()) + "\n"
            fd = os.open(self.file + ".tmp", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                handle.write(text)
            os.replace(self.file + ".tmp", self.file)
            self._bytes = len(text.encode())
        except Exception:
            self._broken = True

    def take_abandoned(self) -> Tuple[List[Dict[str, Any]], Callable[[], None]]:
        """Claim the files of processes with this key that are gone and return their unanswered spans.

        Call the returned ``release`` once those spans are in this spool, so they stay on disk while they are
        sent again. At most half a file's worth is claimed per start; the rest waits for the next one.
        """
        spans: List[Dict[str, Any]] = []
        claimed: List[str] = []

        def release() -> None:
            for path in claimed:
                try:
                    os.remove(path)
                except OSError:
                    pass

        try:
            names = os.listdir(self.dir)
        except OSError:
            return spans, release
        budget = MAX_SPOOL_FILE_BYTES // 2
        for name in names:
            match = _NAME.match(name)
            full = os.path.join(self.dir, name)
            if budget <= 0 or not match or full == self.file:
                continue
            try:
                mtime = os.stat(full).st_mtime
                if time.time() - mtime > MAX_SPOOL_AGE_SECONDS:
                    os.remove(full)
                    continue
                if match.group(1) != self.prefix or match.group(3):
                    continue
                # Our own pid on a file older than this process means an earlier run (a restarted container) left it.
                pid = int(match.group(2))
                if (mtime >= _IMPORTED_AT) if pid == os.getpid() else _process_alive(pid):
                    continue
                target = f"{full}.claim-{os.getpid()}"
                os.rename(full, target)
                claimed.append(target)
                with open(target, encoding="utf-8") as handle:
                    text = handle.read()
                budget -= len(text.encode())
                pending: Dict[str, Dict[str, Any]] = {}
                for line in text.split("\n"):
                    try:
                        item = json.loads(line)
                    except ValueError:
                        continue  # a line cut off by the crash
                    if isinstance(item, dict) and isinstance(item.get("done"), str):
                        pending.pop(item["done"], None)
                    elif isinstance(item, dict) and isinstance(item.get("spanId"), str):
                        pending[item["spanId"]] = item
                spans.extend(pending.values())
            except Exception:
                continue  # another process claimed it first
        return spans, release
