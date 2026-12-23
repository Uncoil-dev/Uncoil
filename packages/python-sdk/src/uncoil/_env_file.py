"""Reads env files as people save them, and says what is wrong when no usable key was in one."""
import codecs
import os
import re


def read_env_text(path: str) -> str:
    """The text of an env file, also when Windows saved it as UTF-16 (PowerShell's `>`) or with a byte order mark (Notepad)."""
    with open(path, "rb") as handle:
        raw = handle.read()
    if raw.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        return raw.decode("utf-16", errors="replace")
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode("latin-1")  # an older Windows encoding: one accented comment must not hide the key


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
