import runpy
import sys

import pytest


@pytest.fixture
def doctor_main(monkeypatch):
    """Replace the setup check with a stub that records its arguments."""
    calls = []
    result = {"code": 0}

    def fake_main(argv):
        calls.append(argv)
        return result["code"]

    monkeypatch.setattr("uncoil.doctor.main", fake_main)
    return calls, result


def run_module(monkeypatch, *args):
    monkeypatch.setattr(sys, "argv", ["uncoil", *args])
    with pytest.raises(SystemExit) as exited:
        runpy.run_module("uncoil", run_name="__main__")
    return exited.value.code


@pytest.mark.parametrize("args", [["doctor", "--no-send"], ["--no-send"]])
def test_both_entry_forms_run_the_setup_check(monkeypatch, doctor_main, args):
    calls, _ = doctor_main
    run_module(monkeypatch, *args)
    assert calls == [["--no-send"]]


@pytest.mark.parametrize("code", [0, 1, 2])
def test_exit_code_comes_from_the_setup_check(monkeypatch, doctor_main, code):
    _, result = doctor_main
    result["code"] = code
    assert run_module(monkeypatch, "doctor", "--no-send") == code


def test_flush_waits_ten_seconds_by_default_for_module_and_client():
    import inspect

    import uncoil

    assert inspect.signature(uncoil.flush).parameters["timeout"].default == 10
    assert inspect.signature(uncoil.UncoilClient.flush).parameters["timeout"].default == 10


@pytest.fixture
def topics_server():
    """A local stand-in for /api/sdk/topics that answers 401 unless the key is right."""
    import json
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer

    payload = {"total": 12, "sampled": False, "topics": [
        {"id": "t1", "name": "Refund requests", "count": 9, "errorRate": 0.25, "sampleRunIds": ["r1"]},
        {"id": "t2", "name": "Search", "count": 3, "errorRate": 0, "sampleRunIds": ["r2"]},
    ]}

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            ok = self.path == "/api/sdk/topics" and self.headers.get("Authorization") == "Bearer uncoil_sk_live_good"
            body = json.dumps(payload if ok else {"error": "Invalid API key."}).encode()
            self.send_response(200 if ok else 401)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}", payload
    server.shutdown()


def test_topics_prints_a_table(monkeypatch, capsys, topics_server):
    host, _ = topics_server
    assert run_module(monkeypatch, "topics", "--key", "uncoil_sk_live_good", "--host", host) == 0
    lines = capsys.readouterr().out.splitlines()
    assert lines[0].split() == ["TOPIC", "COUNT", "ERROR", "RATE"]
    assert lines[1].split() == ["Refund", "requests", "9", "25%"]
    assert lines[2].split() == ["Search", "3", "0%"]


def test_topics_json_prints_the_response(monkeypatch, capsys, topics_server):
    import json
    host, payload = topics_server
    assert run_module(monkeypatch, "topics", "--json", "--key", "uncoil_sk_live_good", "--host", host) == 0
    assert json.loads(capsys.readouterr().out) == payload


def test_topics_exits_1_with_the_server_message_on_401(monkeypatch, capsys, topics_server):
    host, _ = topics_server
    assert run_module(monkeypatch, "topics", "--key", "uncoil_sk_live_bad", "--host", host) == 1
    assert "Invalid API key." in capsys.readouterr().err


def test_tags_string_is_wrapped_and_other_types_are_rejected(monkeypatch):
    from uncoil import UncoilClient, UncoilError, trace_agent

    monkeypatch.setenv("UNCOIL_API_KEY", "uncoil_sk_live_test")
    assert UncoilClient(tags="prod").tags == ["prod"]
    assert UncoilClient(tags=("a", "b")).tags == ["a", "b"]
    with pytest.raises(UncoilError) as bad:
        UncoilClient(tags=5)
    assert bad.value.code == "bad_tags"
    with pytest.raises(UncoilError):
        trace_agent(tags=[1])


def test_version_flag_prints_the_sdk_version(monkeypatch, capsys):
    import uncoil.__main__ as cli

    monkeypatch.setattr(cli, "__version__", "1.2.3")
    assert cli.main(["--version"]) == 0
    assert cli.main(["-V"]) == 0
    capsys.readouterr()
    cli.main(["--version"])
    assert capsys.readouterr().out.strip() == "1.2.3"


def test_package_version_matches_pyproject_and_ts_sdk(monkeypatch):
    import importlib
    import json
    import re
    from pathlib import Path

    import uncoil.version

    root = Path(__file__).resolve().parents[2]
    pyproject = (root / "python-sdk" / "pyproject.toml").read_text()
    declared = re.search(r'^version = "([^"]+)"', pyproject, re.M).group(1)
    ts_version = json.loads((root / "ts-sdk" / "package.json").read_text())["version"]
    assert declared == ts_version

    monkeypatch.setattr("importlib.metadata.version", lambda name: declared if name == "uncoil-sdk" else "x")
    reloaded = importlib.reload(uncoil.version)
    try:
        assert reloaded.__version__ == declared
    finally:
        monkeypatch.undo()
        importlib.reload(uncoil.version)


def _host_error_codes(host):
    import uncoil

    codes = []
    uncoil.UncoilClient(api_key="uncoil_sk_live_test", host=host, on_error=lambda error: codes.append(error.code))
    return codes


def test_plain_http_host_is_reported_once_but_local_and_https_hosts_are_quiet(monkeypatch):
    monkeypatch.delenv("UNCOIL_REGION", raising=False)
    assert _host_error_codes("http://example.com") == ["insecure_host"]
    assert _host_error_codes("https://example.com") == []
    for host in ["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"]:
        assert _host_error_codes(host) == []


def test_insecure_host_warning_leaves_out_credentials_in_the_host(monkeypatch):
    import uncoil

    monkeypatch.delenv("UNCOIL_REGION", raising=False)
    errors = []
    uncoil.UncoilClient(api_key="uncoil_sk_live_test", host="http://user:" + "pw123@example.com", on_error=errors.append)
    assert [error.code for error in errors] == ["insecure_host"]
    assert str(errors[0]).startswith("The host 'http://example.com' uses http,")


def test_host_without_a_server_name_is_rejected_showing_what_was_typed():
    import pytest
    import uncoil

    for host in ["https://", "http://", "https://:8080"]:
        with pytest.raises(uncoil.UncoilError) as raised:
            uncoil.UncoilClient(api_key="uncoil_sk_live_test", host=host)
        assert raised.value.code == "bad_host"
        assert f"The host {host!r} is not a valid web address." in str(raised.value)


@pytest.fixture
def status_server():
    """A local stand-in for the runs endpoint: 401 unless the key is right, one run for the good key."""
    import json
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            ok = self.path.startswith("/api/v1/runs") and self.headers.get("Authorization") == "Bearer uncoil_sk_live_abcdef123456"
            body = json.dumps({"runs": [{}]} if ok else {"error": "Invalid API key."}).encode()
            self.send_response(200 if ok else 401)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}"
    server.shutdown()


def test_status_reports_the_masked_key_and_never_prints_the_full_key(monkeypatch, capsys, status_server):
    monkeypatch.setenv("UNCOIL_PROJECT_ID", "proj_1")
    assert run_module(monkeypatch, "status", "--key", "uncoil_sk_live_abcdef123456", "--host", status_server) == 0
    out = capsys.readouterr().out
    assert "proj_1" in out and "uncoil_sk_live_abcd…" in out and "accepted" in out
    assert "traces arrived in the last 24 hours" in out
    assert "abcdef123456" not in out


def test_status_json_and_exit_codes_for_rejected_missing_and_unreachable(monkeypatch, capsys, status_server, tmp_path):
    import json
    monkeypatch.delenv("UNCOIL_API_KEY", raising=False)
    monkeypatch.delenv("TRACIFY_API_KEY", raising=False)
    monkeypatch.chdir(tmp_path)
    assert run_module(monkeypatch, "status", "--json", "--key", "uncoil_sk_live_bad", "--host", status_server) == 1
    report = json.loads(capsys.readouterr().out)
    assert report["reachable"] is True and report["keyAccepted"] is False
    assert run_module(monkeypatch, "status", "--host", status_server) == 1
    assert "No API key was found" in capsys.readouterr().out
    assert run_module(monkeypatch, "status", "--key", "uncoil_sk_live_x", "--host", "http://127.0.0.1:1") == 1
    assert "Could not reach" in capsys.readouterr().out
