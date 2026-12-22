"""Which project folder a step came from."""
import functools
import hashlib
import os
import socket
from typing import Optional

# Files that mark the folder of one agent's project.
PROJECT_FILES = ("package.json", "pyproject.toml", "requirements.txt", "setup.py", ".git")


@functools.lru_cache(maxsize=8)
def _source(cwd: str) -> str:
    folder = directory = os.path.realpath(cwd)
    home = os.path.expanduser("~")
    # A file in the home folder or above says nothing about which project this is.
    while directory != home and directory != os.path.dirname(directory):
        if any(os.path.exists(os.path.join(directory, name)) for name in PROJECT_FILES):
            folder = directory
            break
        directory = os.path.dirname(directory)
    digest = hashlib.sha256(f"{socket.gethostname()}\n{folder}".encode()).hexdigest()[:16]
    # Letters only: a long row of digits would be masked as a phone number before it is stored.
    return digest.translate(str.maketrans("0123456789", "ghijklmnop"))


def agent_source() -> Optional[str]:
    """A short hash of this machine and project folder. Every step carries it in its metadata, so the setup check can tell
    this agent's runs from those of other agents in the same Uncoil project. The TypeScript SDK derives the same value."""
    try:
        return _source(os.getcwd())
    except Exception:
        return None
