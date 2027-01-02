"""`uncoil login`: browser sign-in that saves an API key to an env file.

The terminal sends a throwaway RSA public key, the person confirms in the browser,
and the key comes back encrypted so it never appears in a URL or a log.
"""
import base64
import codecs
import json
import os
import re
import sys
import time
import webbrowser
from typing import Any, Callable, Dict, List, Optional

from ._tls import trusted
from ._env_file import read_env_text
from ._cli import Parser, fail, with_error
from .doctor import REGION_HOSTS

MAX_SERVER_ERRORS = 5


def upsert_env(content: str, values: Dict[str, Optional[str]]) -> str:
    """Sets or removes variables in env file text; every other line and the line endings stay as they were."""
    eol = "\r\n" if "\r\n" in content else "\n" if "\n" in content or "\r" not in content else "\r"
    lines = content.replace("\r\n", "\n").split("\n" if eol == "\r\n" else eol) if content else []
    if lines and lines[-1] == "":
        lines.pop()
    for name, value in values.items():
        pattern = re.compile(r"^\s*(export\s+)?" + re.escape(name) + r"\s*=")
        index = next((i for i, line in enumerate(lines) if pattern.match(line)), -1)
        if value is None:
            if index >= 0:
                del lines[index]
        elif index >= 0:
            lines[index] = f"{name}={value}"
        else:
            lines.append(f"{name}={value}")
    return eol.join(lines) + eol


def _inside_git_repo(directory: str) -> bool:
    current = os.path.abspath(directory)
    while True:
        if os.path.exists(os.path.join(current, ".git")):
            return True
        parent = os.path.dirname(current)
        if parent == current:
            return False
        current = parent


def _gitignore_covers(content: str, file_name: str) -> bool:
    broad = [".env*", ".env.*", ".env*.local", ".env.*.local", "*.local"] if file_name.startswith(".env") else []
    for raw in content.splitlines():
        line = raw.strip().lstrip("/")
        if line and not line.startswith(("#", "!")) and (line == file_name or line in broad):
            return True
    return False


def _is_utf16(path: str) -> bool:
    """True for a file made with PowerShell 5's `>`. Git cannot read a .gitignore in this encoding, so nothing in it is ignored."""
    with open(path, "rb") as handle:
        return handle.read(2) in (codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)


def ensure_gitignored(directory: str, env_file: str) -> bool:
    """Adds the env file to .gitignore when this is a git repo that would otherwise commit the key. Rewrites a UTF-16 one as UTF-8."""
    if not _inside_git_repo(directory):
        return False
    target = os.path.join(directory, ".gitignore")
    existing, encoding = read_env_text(target) if os.path.exists(target) else ("", "utf-8")
    name = os.path.basename(env_file)
    covered = _gitignore_covers(existing, name)
    if covered and not _is_utf16(target):
        return False
    eol = "\r\n" if "\r\n" in existing else "\n"
    addition = "" if covered else ("" if existing == "" or existing.endswith("\n") else eol) + name + eol
    with open(target, "w", encoding=encoding, newline="") as handle:
        handle.write(existing + addition)
    return True


def _post(url: str, body: Dict[str, Any]):
    """Returns (status, parsed JSON or None, Retry-After seconds or None). Raises on network trouble."""
    response: Any
    try:
        import httpx
        response = httpx.post(url, json=body, timeout=15.0, follow_redirects=False, verify=trusted())
    except ImportError:
        import requests
        response = requests.post(url, json=body, timeout=15.0, allow_redirects=False)
    try:
        data = response.json()
    except ValueError:
        data = None
    try:
        seconds = float(response.headers.get("Retry-After", ""))
        retry: Optional[float] = seconds if seconds >= 0 else None
    except ValueError:
        retry = None
    return response.status_code, data if isinstance(data, dict) else {}, retry


def run_login(
    region: Optional[str] = None,
    host: Optional[str] = None,
    new_project: Optional[str] = None,
    browser: bool = True,
    env_file: str = ".env.local",
    cwd: Optional[str] = None,
    as_json: bool = False,
    out: Optional[Callable[[str], None]] = None,
    sleep: Callable[[float], None] = time.sleep,
    now: Callable[[], float] = time.time,
    open_url: Callable[[str], Any] = webbrowser.open,
) -> Dict[str, Any]:
    """Runs the sign-in. Never prints the key; it is written only to the env file. Returns {"ok", "message", ...}."""
    try:
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import padding, rsa
    except ImportError:
        return {"ok": False, "message": 'Uncoil login needs the "cryptography" package. Install it with: pip install "uncoil-sdk[login]"'}

    env_region = (os.environ.get("UNCOIL_REGION") or "").strip().lower()
    chosen = region or (env_region if env_region in REGION_HOSTS else "eu")
    base = (host or os.environ.get("UNCOIL_HOST") or REGION_HOSTS[chosen]).rstrip("/")

    if out is None:
        # With --json, progress goes to stderr so stdout holds only the final result.
        # Flushed line by line: output sent to a file or another program would otherwise show the address only after the wait.
        out = lambda line: print(line, file=sys.stderr if as_json else sys.stdout, flush=True)

    def say(event: str, text: str, **extra: Any) -> None:
        out(json.dumps({"event": event, **extra, "message": text}) if as_json else text)

    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    spki = base64.b64encode(private.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)).decode()

    try:
        status, data, _ = _post(f"{base}/api/cli/login/start", {"publicKey": spki, "newProjectName": new_project})
    except Exception as error:
        return {"ok": False, "message": f"Could not reach {base} ({error}). Check your internet connection, then try --region eu or us, or --host <url>."}
    if status == 429:
        return {"ok": False, "message": data.get("error") or "Too many sign-in attempts. Try again in a few minutes."}
    if status != 200 or not data.get("deviceCode"):
        return {"ok": False, "message": data.get("error") or f"Uncoil could not start the sign-in ({status})."}

    device_code, user_code, url = data["deviceCode"], data["userCode"], data["verificationUrl"]
    expires_at = float(data.get("expiresAt") or 0) / 1000
    interval = max(2.0, float(data.get("interval") or 3))
    say("waiting", f"Open this page to sign in: {url}\nCode: {user_code}\nWaiting for you to confirm in the browser...", url=url, code=user_code)
    if browser:
        try:
            open_url(url)
        except Exception:
            pass

    wait, errors = interval, 0
    while now() < expires_at + 120:
        sleep(wait)
        try:
            status, data, retry = _post(f"{base}/api/cli/login/poll", {"deviceCode": device_code})
        except Exception:
            continue
        if status == 429:
            wait = min(retry if retry is not None else wait * 2, 15.0)
            continue
        wait = interval
        detail = f": {data['error']}" if data.get("error") else ""
        if status >= 500:
            errors += 1
            if errors < MAX_SERVER_ERRORS:
                continue
            return {"ok": False, "message": f"Uncoil had a problem on its side (HTTP {status}{detail}). Nothing was saved. Run the command again in a few minutes; if it keeps failing, contact support with this message."}
        errors = 0
        state = data.get("status")
        if state == "pending":
            continue
        if state == "denied":
            return {"ok": False, "message": "Sign-in was cancelled in the browser."}
        if state == "expired":
            return {"ok": False, "message": "The sign-in code expired. Run the command again."}
        if status >= 400:
            return {"ok": False, "message": f"Uncoil refused the sign-in check (HTTP {status}{detail}). Nothing was saved. Run the command again."}
        if state == "approved":
            try:
                api_key = private.decrypt(
                    base64.b64decode(data["encryptedKey"]),
                    padding.OAEP(mgf=padding.MGF1(algorithm=hashes.SHA256()), algorithm=hashes.SHA256(), label=None),
                ).decode()
            except Exception:
                return {"ok": False, "message": "Could not read the key Uncoil sent. Run the command again."}
            target = os.path.abspath(os.path.join(cwd or os.getcwd(), env_file))
            try:
                before, encoding = read_env_text(target) if os.path.exists(target) else ("", "utf-8")
                os.makedirs(os.path.dirname(target), exist_ok=True)
                text = upsert_env(before, {"UNCOIL_API_KEY": api_key, "UNCOIL_PROJECT_ID": str(data.get("projectId")), "UNCOIL_REGION": "us" if chosen == "us" else None})
                fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                try:
                    os.chmod(target, 0o600)
                except OSError:
                    pass
                with os.fdopen(fd, "w", encoding=encoding, newline="") as handle:
                    handle.write(text)
            except OSError as error:
                # Windows also refuses this for a hidden file.
                return {"ok": False, "message": f"Could not write {error.filename or target} ({error.strerror}). Check that the file is not read-only, hidden or open in another program, then run the command again."}
            try:
                note = f" Added {os.path.basename(env_file)} to .gitignore." if ensure_gitignored(os.path.dirname(target), env_file) else ""
            except OSError:
                note = f" Could not write .gitignore: add {os.path.basename(env_file)} to it yourself before you commit, or the key goes into git."
            name = str(data.get("projectName") or "")
            message = f'Connected to project "{name}" ({chosen.upper()}). Key saved to {env_file}.' + note
            say("connected", message, projectId=str(data.get("projectId")), projectName=name, envFile=env_file)
            if not as_json:
                out("Next: call uncoil.init() once at startup and run your agent, then run `uncoil doctor` to confirm its run arrived.")
            return {"ok": True, "message": message, "projectId": str(data.get("projectId")), "projectName": name, "envFile": env_file}
    return {"ok": False, "message": "Timed out waiting for the browser. Run the command again with --no-browser and open the printed address yourself."}


def main(argv: Optional[List[str]] = None) -> int:
    parser = Parser(argv=argv, prog="uncoil login", description="Sign in with your browser and save an API key to an env file.")
    parser.add_argument("--region", choices=sorted(REGION_HOSTS))
    parser.add_argument("--host")
    parser.add_argument("--new-project", metavar="NAME", help="create a project with this name instead of picking one in the browser")
    parser.add_argument("--no-browser", action="store_true", help="only print the address and code")
    parser.add_argument("--env-file", default=".env.local")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    result = run_login(args.region, args.host, args.new_project, not args.no_browser, args.env_file, as_json=args.json)
    if not result["ok"]:
        return fail(args.json, "login_failed", result["message"])
    if args.json:
        print(json.dumps(result))
    return 0
