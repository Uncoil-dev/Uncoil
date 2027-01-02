"""Which runs the agent in this folder made, noted on the user's own disk for the setup check."""
import hashlib
import os
from typing import List, Optional, Set, Tuple, Union

from ._safe import raised_by_signal

# Files that mark the folder of one agent's project.
PROJECT_FILES = ("package.json", "pyproject.toml", "requirements.txt", "setup.py", ".git")
# How many of the newest run ids the setup check asks about.
KEEP = 50
MAX_FILE_BYTES = 64 * 1024
# Line that marks the start of a process. Runs above it say nothing about the code that runs now.
START = "#start"


def notes_are_off(option: Union[bool, str, None]) -> bool:
    """True when the app (``spool=False``) or its environment (UNCOIL_SPOOL=off) asked the SDK to write nothing to disk. The notes hold
    run ids, never prompts or answers, so they do not need the spool to be on."""
    text = os.environ.get("UNCOIL_SPOOL") if option is None else option
    return text is False or (isinstance(text, str) and text.strip().lower() in ("0", "false", "no", "off"))


def _cwd() -> Optional[str]:
    try:
        return os.getcwd()
    except OSError:
        return None  # the folder was deleted


# Read once when the SDK loads, so an agent that changes directory later still counts as the agent of this folder.
_start_folder = _cwd()
_written: Set[str] = set()
_file: Optional[str] = None
_broken = False
_started = False


def _runs_file(cwd: Optional[str]) -> Optional[str]:
    """The file with this project folder's run ids. It is named after a hash of the folder; the TypeScript SDK derives the same name."""
    if not cwd or not os.path.isabs(os.path.expanduser("~")):  # no home folder is known
        return None
    folder = directory = os.path.realpath(cwd)
    home = os.path.realpath(os.path.expanduser("~"))
    # A file in the home folder or above says nothing about which project this is.
    while directory != home and directory != os.path.dirname(directory):
        if any(os.path.exists(os.path.join(directory, name)) for name in PROJECT_FILES):
            folder = directory
            break
        directory = os.path.dirname(directory)
    return os.path.join(home, ".uncoil", "runs", f"{hashlib.sha256(folder.encode()).hexdigest()[:16]}.txt")


def _last_ids(path: str) -> List[str]:
    with open(path, encoding="utf-8") as file:
        newest_first = [line for line in reversed(file.read().split("\n")) if line]
    if START in newest_first:
        newest_first = newest_first[:newest_first.index(START)]
    return list(dict.fromkeys(newest_first))[:KEEP]


def _write(path: str, text: str, flags: int) -> None:
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | flags, 0o600), "w", encoding="utf-8") as file:
        file.write(text)


def _append(line: str) -> None:
    """Adds a line to the file. Never raises: without the file, the setup check needs the name of the agent's run."""
    global _broken, _file
    if _broken:
        return
    try:
        _file = _file or _runs_file(_start_folder)
        if not _file:
            _broken = True
            return
        if not _written:
            os.makedirs(os.path.dirname(_file), mode=0o700, exist_ok=True)
        _write(_file, f"{line}\n", os.O_APPEND)
    except Exception as error:
        if raised_by_signal(error): raise
        _broken = True  # a read-only disk


def note_start() -> None:
    """Notes once per process that the SDK was switched on, so an older run does not pass for one of this process."""
    global _started
    if _started or notes_are_off(None):
        return
    _started = True
    _append(START)


def remember_run(run_id: str) -> None:
    """Notes a run id in a small file in the user's home folder, so the setup check can later ask Uncoil about the runs this
    folder's agent made and not take another agent's run for it. Only the setup check reads the file. Never raises."""
    if _broken or run_id in _written or run_id == START or "\n" in run_id or len(run_id) > 200:
        return
    _append(run_id)
    try:
        if _file and len(_written) % 500 == 0 and os.path.getsize(_file) > MAX_FILE_BYTES:
            _write(_file, "\n".join(reversed(_last_ids(_file))) + "\n", os.O_TRUNC)
    except Exception as error:  # the file is trimmed next time
        if raised_by_signal(error): raise
    if len(_written) >= 1000:
        _written.clear()
    _written.add(run_id)


def recent_runs() -> Tuple[List[str], bool]:
    """Ids of the runs made from the current folder since the SDK last started there, newest first, and whether it started
    and has recorded none since."""
    try:
        path = _runs_file(_cwd())
        runs = _last_ids(path) if path else []
        return runs, bool(path) and not runs
    except Exception:
        return [], False
