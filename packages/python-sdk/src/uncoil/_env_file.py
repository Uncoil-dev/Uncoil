"""Reads env files as people save them, and says what is wrong when no usable key was in one."""
import codecs
import os
import re
from typing import Tuple


def read_env_text(path: str) -> Tuple[str, str]:
    """The text of an env file and the encoding to write it back in. Reads UTF-16 (PowerShell's `>`) and byte order marks (Notepad) too."""
    with open(path, "rb") as handle:
        raw = handle.read()
    if raw.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        return raw.decode("utf-16", errors="replace"), "utf-8"
    try:
        return raw.decode("utf-8-sig"), "utf-8"
    except UnicodeDecodeError:
        # Some older encoding. Latin-1 maps every byte to itself, so the key can be read and the other lines are written back unchanged.
        return raw.decode("latin-1"), "latin-1"


def where_env_was_looked_for() -> str:
    """Names the folder the env files are read from, and one saved there under a name that is not read."""
    try:
        folder = os.getcwd()
    except OSError:
        return ""
    misnamed = next((name for name in (".env.txt", "env.txt") if os.path.isfile(os.path.join(folder, name))), None)
    return f" Looked for .env.local and .env in {folder}." + (f" Found {misnamed} there: rename it to .env." if misnamed else "")


def is_masked_key(key: str) -> bool:
    """True for a key copied from a page that shows it shortened, with dots or stars in place of its middle."""
    return bool(re.search(r"[^\x21-\x7e]|\*|\.\.\.", key))


MASKED_KEY_FIX = "Pages show a saved key with dots or stars in its middle. Paste the full key; if you no longer have it, make a new one on the API keys page of your dashboard."
