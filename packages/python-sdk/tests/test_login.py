import base64
import json
import os
import stat
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding

from uncoil import login

KEY = "uncoil_sk_live_eu_abcdefghijklmnop"


class FakeUncoil:
    """A local server that speaks the sign-in endpoints; `polls` is the list of poll replies to give in order."""

    def __init__(self, polls):
        self.polls = list(polls)
        self.start_body = None
        owner = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                if self.path == "/api/cli/login/start":
                    owner.start_body = body
                    status, data = 200, {"deviceCode": "dev", "userCode": "ABCD-1234", "verificationUrl": f"http://{owner.host}/cli/login?code=ABCD-1234", "expiresAt": 9_999_999_999_999, "interval": 2}
                    owner.public_key = serialization.load_der_public_key(base64.b64decode(body["publicKey"]))
                else:
                    reply = owner.polls.pop(0)
                    status, data = reply(owner) if callable(reply) else reply
                payload = json.dumps(data).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        self.host = f"127.0.0.1:{self.server.server_port}"
        self.url = f"http://{self.host}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def encrypt(self, plaintext):
        oaep = padding.OAEP(mgf=padding.MGF1(algorithm=hashes.SHA256()), algorithm=hashes.SHA256(), label=None)
        return base64.b64encode(self.public_key.encrypt(plaintext.encode(), oaep)).decode()

    def close(self):
        self.server.shutdown()


def approved(server):
    return 200, {"status": "approved", "encryptedKey": server.encrypt(KEY), "projectId": "proj_1", "projectName": "Demo"}


@pytest.fixture
def run(tmp_path):
    servers = []

    def go(polls, **kwargs):
        server = FakeUncoil(polls)
        servers.append(server)
        lines, opened = [], []
        result = login.run_login(host=server.url, cwd=str(tmp_path), out=lines.append, sleep=lambda s: None, open_url=opened.append, **kwargs)
        return result, lines, opened, server

    yield go
    for server in servers:
        server.close()


def test_approved_login_saves_key_without_printing_it(run, tmp_path):
    (tmp_path / ".env.local").write_text("OTHER=1\nUNCOIL_API_KEY=old\n")
    result, lines, opened, _ = run([(200, {"status": "pending"}), approved])
    assert result["ok"] and result["projectName"] == "Demo"
    assert (tmp_path / ".env.local").read_text() == f"OTHER=1\nUNCOIL_API_KEY={KEY}\nUNCOIL_PROJECT_ID=proj_1\n"
    assert not any(KEY in line for line in lines) and KEY not in result["message"]
    assert opened == [f"http://{result_host(lines)}/cli/login?code=ABCD-1234"]
    if os.name == "posix":
        assert stat.S_IMODE(os.stat(tmp_path / ".env.local").st_mode) == 0o600


def test_login_keeps_every_line_of_a_file_that_ends_its_lines_with_a_bare_cr():
    assert login.upsert_env("UNCOIL_API_KEY=old\rA=1\r", {"UNCOIL_API_KEY": "new"}) == "UNCOIL_API_KEY=new\rA=1\r"


def test_login_keeps_every_other_byte_of_a_file_in_an_unknown_encoding(run, tmp_path):
    other = "A=\u00e9t\u00e9 \u65e5\u672c\n".encode() + b"# x\xe9 \x92 \x80 \x85 end\n"
    (tmp_path / ".env.local").write_bytes(b"UNCOIL_API_KEY=old\n" + other)
    assert run([approved])[0]["ok"]
    assert (tmp_path / ".env.local").read_bytes() == f"UNCOIL_API_KEY={KEY}\n".encode() + other + b"UNCOIL_PROJECT_ID=proj_1\n"


@pytest.mark.parametrize("encoding", ["utf-16", "utf-8-sig"])
def test_login_replaces_the_key_in_a_file_windows_wrote(run, tmp_path, encoding):
    (tmp_path / ".env.local").write_text("UNCOIL_API_KEY=old\nOTHER=\u00e9t\u00e9\n", encoding=encoding)
    result, _, _, _ = run([approved])
    assert result["ok"]
    assert (tmp_path / ".env.local").read_text(encoding="utf-8") == f"UNCOIL_API_KEY={KEY}\nOTHER=\u00e9t\u00e9\nUNCOIL_PROJECT_ID=proj_1\n"


def result_host(lines):
    return lines[0].split("http://")[1].split("/")[0]


def test_no_browser_only_prints_the_address(run):
    _, lines, opened, _ = run([approved], browser=False)
    assert opened == [] and "ABCD-1234" in lines[0]


def test_new_project_and_custom_env_file_and_gitignore(run, tmp_path):
    (tmp_path / ".git").mkdir()
    result, _, _, server = run([approved], new_project="Mine", env_file="sub/.env")
    assert server.start_body["newProjectName"] == "Mine"
    assert (tmp_path / "sub" / ".env").exists()
    assert (tmp_path / "sub" / ".gitignore").read_text() == ".env\n"
    assert "Added .env to .gitignore" in result["message"]


@pytest.mark.parametrize("reply,text", [((200, {"status": "denied"}), "cancelled"), ((200, {"status": "expired"}), "expired"), ((403, {"error": "nope"}), "nope")])
def test_failed_sign_ins_save_nothing(run, tmp_path, reply, text):
    result, _, _, _ = run([reply])
    assert not result["ok"] and text in result["message"]
    assert not (tmp_path / ".env.local").exists()


def test_a_lasting_server_error_stops_waiting(run):
    result, _, _, _ = run([(500, {})] * login.MAX_SERVER_ERRORS)
    assert not result["ok"] and "problem on its side" in result["message"]


def test_cli_reports_failure_with_exit_code(monkeypatch, capsys):
    monkeypatch.setattr(login, "run_login", lambda *a, **k: {"ok": False, "message": "boom"})
    assert login.main(["--no-browser"]) == 1
    assert "boom" in capsys.readouterr().err


def test_upsert_env_keeps_line_endings_and_removes_unset():
    assert login.upsert_env("A=1\r\nB=2\r\n", {"A": "9", "B": None, "C": "3"}) == "A=9\r\nC=3\r\n"


@pytest.mark.parametrize("header, expected", [("7", 7.0), ("-3", None), ("soon", None)])
def test_post_reads_retry_after_only_when_it_is_a_non_negative_number(header, expected):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            self.rfile.read(int(self.headers["Content-Length"]))
            self.send_response(429)
            self.send_header("Retry-After", header)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", "2")
            self.end_headers()
            self.wfile.write(b"{}")

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        status, data, retry = login._post(f"http://127.0.0.1:{server.server_port}/x", {})
    finally:
        server.shutdown()
    assert (status, data, retry) == (429, {}, expected)


def test_gitignore_cover_matches_exact_and_broad_env_patterns_only():
    covers = login._gitignore_covers
    assert covers("node_modules\n/.env\n", ".env")
    assert covers("# secrets\n.env*\n", ".env.local")
    assert covers("*.local\n", ".env.local")
    assert not covers("# .env\n!.env\n", ".env")
    assert not covers(".env*\n", "config.json")
    assert not covers("", ".env")


def test_ensure_gitignored_appends_on_its_own_line_and_is_idempotent(tmp_path):
    (tmp_path / ".git").mkdir()
    (tmp_path / ".gitignore").write_text("dist")
    assert login.ensure_gitignored(str(tmp_path), ".env") is True
    assert (tmp_path / ".gitignore").read_text() == "dist\n.env\n"
    assert login.ensure_gitignored(str(tmp_path), ".env") is False
    assert (tmp_path / ".gitignore").read_text() == "dist\n.env\n"


@pytest.mark.parametrize("before, after", [("dist\r\n", b"dist\r\n.env.local\r\n"), ("dist\r\n.env.local\r\n", b"dist\r\n.env.local\r\n")])
def test_a_gitignore_made_with_powershell_is_rewritten_so_git_can_read_it(tmp_path, before, after):
    (tmp_path / ".git").mkdir()
    (tmp_path / ".gitignore").write_bytes(before.encode("utf-16"))
    assert login.ensure_gitignored(str(tmp_path), ".env.local") is True
    assert (tmp_path / ".gitignore").read_bytes() == after
    assert login.ensure_gitignored(str(tmp_path), ".env.local") is False


def test_missing_cryptography_names_the_published_package(monkeypatch):
    import builtins

    real_import = builtins.__import__

    def no_cryptography(name, *args, **kwargs):
        if name.startswith("cryptography"):
            raise ImportError(name)
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", no_cryptography)
    result = login.run_login(out=lambda _text: None)
    assert not result["ok"]
    assert 'pip install "uncoil-sdk[login]"' in result["message"]


def test_the_address_shows_at_once_when_output_goes_to_a_file(tmp_path):
    server = FakeUncoil([(200, {"status": "pending"})] * 5)
    script = "import sys, time\nfrom uncoil import login\nlogin.run_login(host=sys.argv[1], cwd=sys.argv[2], browser=False, sleep=lambda s: time.sleep(60))"
    log = tmp_path / "login.log"
    with log.open("w") as out:
        waiting = subprocess.Popen([sys.executable, "-c", script, server.url, str(tmp_path)], stdout=out, env={k: v for k, v in os.environ.items() if k != "PYTHONUNBUFFERED"})
        try:
            deadline = time.monotonic() + 20
            while server.url not in log.read_text() and time.monotonic() < deadline and waiting.poll() is None:
                time.sleep(0.05)
            assert waiting.poll() is None
            assert server.url in log.read_text()
        finally:
            waiting.kill()
            waiting.wait()
            server.close()


def test_a_gitignore_that_cannot_be_written_keeps_the_key_and_warns(run, tmp_path):
    (tmp_path / ".git").mkdir()
    (tmp_path / ".gitignore").mkdir()
    result, *_ = run([approved])
    assert result["ok"] is True
    assert "Could not write .gitignore: add .env.local to it yourself" in result["message"]


def test_an_env_file_that_cannot_be_written_is_named(run, tmp_path):
    (tmp_path / ".env.local").mkdir()  # a folder refuses the write on every system
    result, *_ = run([approved])
    assert result["ok"] is False
    assert result["message"].startswith("Could not write ") and "read-only, hidden" in result["message"]


def test_a_company_certificate_from_the_system_store_is_trusted(tmp_path, monkeypatch):
    import datetime
    import ipaddress
    import ssl

    import httpx
    from cryptography import x509
    from cryptography.hazmat.primitives.asymmetric import ec
    from uncoil._tls import trusted

    for name in ("SSL_CERT_FILE", "SSL_CERT_DIR"):
        monkeypatch.delenv(name, raising=False)
    key, name = ec.generate_private_key(ec.SECP256R1()), x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "company")])
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (
        x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(1)
        .not_valid_before(now - datetime.timedelta(days=1)).not_valid_after(now + datetime.timedelta(days=1))
        .add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), False)
        .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), False)
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), True).sign(key, hashes.SHA256())
    )
    pem = tmp_path / "company.pem"
    pem.write_bytes(cert.public_bytes(serialization.Encoding.PEM) + key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))

    class Quiet(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(204)
            self.end_headers()

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Quiet)
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.load_cert_chain(pem)
    server.socket = context.wrap_socket(server.socket, server_side=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        url = f"https://127.0.0.1:{server.server_port}"
        with pytest.raises(httpx.ConnectError):
            httpx.get(url, verify=trusted(), trust_env=False)
        # Stands in for the system's store, which a test cannot write to.
        monkeypatch.setattr(ssl.SSLContext, "load_default_certs", lambda self, *a: self.load_verify_locations(pem))
        assert httpx.get(url, verify=trusted(), trust_env=False).status_code == 204
    finally:
        server.shutdown()
