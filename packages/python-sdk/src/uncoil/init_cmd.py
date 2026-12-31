"""`uncoil init`: look at a Python project (read-only) and print the setup line to add."""
import json
import re
import sys
from pathlib import Path
from typing import Dict, List, Optional

from ._cli import fail

PROVIDERS = {"openai": "OpenAI", "anthropic": "Anthropic", "langchain": "LangChain", "langgraph": "LangGraph"}
FRAMEWORKS = {"fastapi": "FastAPI", "flask": "Flask", "django": "Django"}
PACKAGE_MANAGERS = [("uv.lock", "uv"), ("poetry.lock", "poetry"), ("Pipfile.lock", "pipenv")]
STARTUP_FILES = ["main.py", "app.py", "server.py", "run.py", "manage.py", "src/main.py", "src/app.py"]
ENV_IGNORE_PATTERNS = {".env", ".env.*", ".env*", ".env.local", "*.local", "/.env", "/.env.local"}
_NAME = re.compile(r"^\s*([A-Za-z0-9][A-Za-z0-9._-]*)")


def _norm(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def _read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def _dependency_names(directory: Path) -> set:
    """Package names declared in pyproject.toml (PEP 621 or Poetry) and requirements*.txt files."""
    names = set()
    for line in _read(directory / "pyproject.toml").splitlines():
        for quoted in re.findall(r"""["']([^"']+)["']""", line):
            match = _NAME.match(quoted)
            if match:
                names.add(_norm(match.group(1)))
        key = re.match(r"^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*=", line)
        if key:
            names.add(_norm(key.group(1)))
    for file in sorted(directory.glob("requirements*.txt")):
        for line in _read(file).splitlines():
            if not line.lstrip().startswith(("#", "-")):
                match = _NAME.match(line)
                if match:
                    names.add(_norm(match.group(1)))
    return names


def _env_ignored(directory: Path) -> bool:
    """True when .gitignore covers .env files, so a key put there is not committed.

    Reads .gitignore in `directory` and in each parent up to the git root (the first folder holding .git),
    outermost first, so a nearer file wins. The last matching line wins and `!` lines un-ignore.
    Anchored patterns (/.env) only count in `directory` itself.
    """
    directory = directory.resolve()
    chain = [directory]
    for parent in directory.parents:
        if (chain[-1] / ".git").exists():
            break
        chain.append(parent)
    if not any((f / ".git").exists() for f in chain):
        chain = [directory]
    ignored = False
    for folder in reversed(chain):
        for raw in _read(folder / ".gitignore").splitlines():
            line = raw.strip()
            negated = line.startswith("!")
            pattern = line[1:] if negated else line
            if folder != directory and pattern.startswith("/"):
                continue
            if pattern in ENV_IGNORE_PATTERNS:
                ignored = not negated
    return ignored


def detect_project(directory) -> Optional[Dict]:
    """Returns what was found in `directory`, or None when it has no Python dependency files. Never writes."""
    directory = Path(directory)
    if not (directory / "pyproject.toml").is_file() and not list(directory.glob("requirements*.txt")):
        return None
    names = _dependency_names(directory)
    manager = next((m for f, m in PACKAGE_MANAGERS if (directory / f).exists()), "pip")
    startup = next((f for f in STARTUP_FILES if (directory / f).is_file()), None)
    return {
        "packageManager": manager,
        "providers": [p for p in PROVIDERS if p in names],
        "frameworks": [f for f in FRAMEWORKS if f in names],
        "envIgnored": _env_ignored(directory),
        "hasUncoil": "uncoil-sdk" in names,
        "startupFile": startup or "main.py",
        "startupFileExists": startup is not None,
    }


def install_command(project: Dict) -> str:
    extras = ",".join(project["providers"])
    spec = "uncoil-sdk[%s]" % extras if extras else "uncoil-sdk"
    manager = project["packageManager"]
    if manager == "uv":
        return "uv add '%s'" % spec
    if manager == "poetry":
        return "poetry add '%s'" % spec
    if manager == "pipenv":
        return "pipenv install '%s'" % spec
    return "pip install '%s'" % spec


def format_report(project: Dict) -> List[str]:
    found = [PROVIDERS[p] for p in project["providers"]] + [FRAMEWORKS[f] for f in project["frameworks"]]
    lines = ["Python project, %s. Found: %s." % (project["packageManager"], ", ".join(found) or "no model library")]
    if not project["hasUncoil"]:
        lines += ["", "1. Install:", "   " + install_command(project)]
    where = project["startupFile"] + ("" if project["startupFileExists"] else " (new file)")
    lines += ["", "%s. Add this once at startup, before any model call, in %s:" % (1 if project["hasUncoil"] else 2, where),
              "   import uncoil; uncoil.init()"]
    if not project["providers"]:
        lines.append("   (No OpenAI, Anthropic or LangChain package found. Wrap clients yourself with uncoil.wrap_openai / wrap_anthropic.)")
    if "langgraph" in project["providers"]:
        lines.append("   LangGraph: init() traces it, or pass config={'callbacks': [uncoil.langgraph_callback()]} per invocation.")
    if "fastapi" in project["frameworks"] or "flask" in project["frameworks"]:
        lines.append("   Web app: call init() at module import, not inside a request handler.")
    key_hint = "or put it in .env.local" if project["envIgnored"] else "keep it out of git: add .env.local to .gitignore before saving it in a file"
    set_key = '$env:UNCOIL_API_KEY="uncoil_sk_live_..."' if sys.platform == "win32" else "export UNCOIL_API_KEY=uncoil_sk_live_..."
    lines += ["", "Next:", "   " + set_key + "   # " + key_hint,
              "   python -m uncoil doctor    # sends a test trace and checks the key", "   uncoil init changes nothing; it only prints this."]
    return lines


def main(argv: List[str]) -> int:
    as_json = "--json" in argv
    rest = [a for a in argv if a != "--json"]
    directory = Path(rest[0]) if rest else Path.cwd()
    project = detect_project(directory)
    if project is None:
        return fail(as_json, "no_project", "No pyproject.toml or requirements.txt found here. Run this in your project folder.")
    print(json.dumps({"ok": True, **project}) if as_json else "\n".join(format_report(project)))
    return 0
