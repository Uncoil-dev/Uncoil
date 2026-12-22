"""Which runs the agent in this folder made, noted on the user's own disk for the setup check."""
import hashlib
import os
from typing import List, Optional, Set

# Files that mark the folder of one agent's project.
PROJECT_FILES = ("package.json", "pyproject.toml", "requirements.txt", "setup.py", ".git")
# How many of the newest run ids the setup check asks about.
KEEP = 50
MAX_FILE_BYTES = 64 * 1024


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


def _runs_file(cwd: Optional[str]) -> Optional[str]:
    """The file with this project folder's run ids. It is named after a hash of the folder; the TypeScript SDK derives the same name."""
    if not cwd:
        return None
    folder = directory = os.path.realpath(cwd)
    home = os.path.expanduser("~")
    # A file in the home folder or above says nothing about which project this is.
    while directory != home and directory != os.path.dirname(directory):
        if any(os.path.exists(os.path.join(directory, name)) for name in PROJECT_FILES):
            folder = directory
            break
        directory = os.path.dirname(directory)
    return os.path.join(home, ".uncoil", "runs", f"{hashlib.sha256(folder.encode()).hexdigest()[:16]}.txt")


def _last_ids(path: str) -> List[str]:
    with open(path, encoding="utf-8") as file:
        return list(dict.fromkeys(line for line in reversed(file.read().split("\n")) if line))[:KEEP]


def _write(path: str, text: str, flags: int) -> None:
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | flags, 0o600), "w", encoding="utf-8") as file:
        file.write(text)


def remember_run(run_id: str) -> None:
    """Notes a run id in a small file in the user's home folder, so the setup check can later ask Uncoil about the runs this
    folder's agent made and not take another agent's run for it. Only the setup check reads the file. Never raises."""
    global _broken, _file
    if _broken or run_id in _written or "\n" in run_id or len(run_id) > 200:
        return
    try:
        _file = _file or _runs_file(_start_folder)
        if not _file:
            _broken = True
            return
        if not _written:
            os.makedirs(os.path.dirname(_file), mode=0o700, exist_ok=True)
        _write(_file, f"{run_id}\n", os.O_APPEND)
        if len(_written) % 500 == 0 and os.path.getsize(_file) > MAX_FILE_BYTES:
            _write(_file, "\n".join(reversed(_last_ids(_file))) + "\n", os.O_TRUNC)
        if len(_written) >= 1000:
            _written.clear()
        _written.add(run_id)
    except Exception:
        _broken = True  # a read-only disk: the setup check then needs the name of the agent's run


def recent_runs() -> List[str]:
    """Ids of the newest runs made from the current folder, newest first. Empty when none were noted."""
    try:
        path = _runs_file(_cwd())
        return _last_ids(path) if path else []
    except Exception:
        return []
