import io

import pytest

from uncoil import doctor
from uncoil.__main__ import main as uncoil_main

KEY = "uncoil_sk_live_eu_abcdefghijklmnop"


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    for name in ("UNCOIL_API_KEY", "UNCOIL_REGION", "UNCOIL_HOST"):
        monkeypatch.delenv(name, raising=False)


class Calls(list):
    pass


@pytest.fixture
def calls(monkeypatch):
    made = Calls()

    def fake(ingest=200, reach="ok", whoami=None):
        def get_json(url, timeout, headers=None):
            made.append(("GET", url, headers, None))
            return whoami

        def request(method, url, timeout, headers=None, body=None):
            made.append((method, url, headers, body))
            if url.endswith("/api/ingest"):
                return ingest
            if reach == "down":
                raise OSError("Name or service not known")
            return 200
        monkeypatch.setattr(doctor, "_request", request)
        monkeypatch.setattr(doctor, "_get_json", get_json)
    made.fake = fake
    return made


def status(result, check_id):
    return next((c["status"] for c in result["checks"] if c["id"] == check_id), None)


def test_passes_and_sends_one_tagged_trace(calls):
    calls.fake()
    result = doctor.run_doctor(api_key=KEY)
    assert result["ok"] and result["runId"].startswith("doctor_")
    posts = [c for c in calls if c[0] == "POST"]
    assert len(posts) == 1
    assert posts[0][2]["Authorization"] == f"Bearer {KEY}"
    assert posts[0][3]["tags"] == ["uncoil-doctor"] and posts[0][3]["spanType"] == "llm_call"
    assert "All good" in doctor.format_report(result)


def test_points_to_the_missing_traces_guide_whether_or_not_the_check_passed(calls):
    calls.fake()
    passed = doctor.format_report(doctor.run_doctor(api_key=KEY))
    failed = doctor.format_report(doctor.run_doctor(api_key=""))
    assert "https://uncoil.dev/docs/troubleshooting" in passed
    assert "https://uncoil.dev/docs/troubleshooting" in failed


def test_reports_the_project_traces_land_in(calls):
    calls.fake(whoami={"projectId": "proj_1", "projectName": "My agent"})
    result = doctor.run_doctor(api_key=KEY)
    project = next(c for c in result["checks"] if c["id"] == "project")
    assert project["status"] == "ok" and project["message"] == "Traces will land in: My agent"
    whoami = next(c for c in calls if c[1].endswith("/api/sdk/whoami"))
    assert whoami[2]["Authorization"] == f"Bearer {KEY}"


def test_skips_the_project_check_when_the_server_does_not_say(calls):
    calls.fake()
    result = doctor.run_doctor(api_key=KEY)
    assert status(result, "project") is None and result["ok"]


def test_reads_key_from_environment(calls, monkeypatch):
    calls.fake()
    monkeypatch.setenv("UNCOIL_API_KEY", KEY)
    assert doctor.run_doctor()["ok"]


def test_missing_or_odd_key_makes_no_request(calls):
    calls.fake()
    missing = doctor.run_doctor()
    assert status(missing, "key") == "fail"
    assert "`uncoil login`" in missing["checks"][-1]["hint"]
    odd = doctor.run_doctor(api_key="sk-openai-1234567890123")
    assert "API keys page" in odd["checks"][-1]["hint"]
    assert not calls


def test_key_in_env_file_is_used_without_printing_it(calls, monkeypatch, tmp_path):
    calls.fake()
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("UNCOIL_API_KEY", "")
    (tmp_path / ".env.local").write_text(f"OTHER=1\nexport UNCOIL_API_KEY={KEY}\n")
    report = doctor.format_report(doctor.run_doctor())
    assert "No API key" not in report
    assert KEY not in report and "abcdefghijklmnop" not in report


def test_region_mismatch_is_caught(calls):
    calls.fake()
    assert status(doctor.run_doctor(api_key=KEY, region="us"), "region") == "fail"
    assert not calls


def test_unknown_region_in_environment_fails_like_the_sdk(calls, monkeypatch):
    calls.fake()
    monkeypatch.setenv("UNCOIL_REGION", "eu-west")
    result = doctor.run_doctor(api_key=KEY)
    assert not result["ok"] and status(result, "region") == "fail"
    assert "UNCOIL_REGION" in result["checks"][-1]["hint"]
    assert not calls


def test_unreachable_host_skips_trace(calls):
    calls.fake(reach="down")
    result = doctor.run_doctor(api_key=KEY)
    assert status(result, "network") == "fail" and status(result, "trace") is None


def test_unreachable_custom_host_points_at_the_host_setting(calls):
    calls.fake(reach="down")
    result = doctor.run_doctor(api_key=KEY, host="https://uncoil.internal.example")
    hint = next(c["hint"] for c in result["checks"] if c["id"] == "network")
    assert "UNCOIL_HOST" in hint and "--region" in hint


@pytest.mark.parametrize("code,word", [(401, "revoked"), (403, "paused"), (429, "limit"), (503, "status page"), (422, "latest version")])
def test_http_errors_are_explained(calls, code, word):
    calls.fake(ingest=code)
    result = doctor.run_doctor(api_key=KEY)
    assert not result["ok"]
    assert word in result["checks"][-1]["hint"]


def test_no_send(calls):
    calls.fake()
    result = doctor.run_doctor(api_key=KEY, send=False)
    assert status(result, "trace") == "skip" and not [c for c in calls if c[0] == "POST"]


def test_key_is_never_printed_in_full(calls):
    calls.fake()
    assert KEY not in doctor.format_report(doctor.run_doctor(api_key=KEY))


def test_cli_exit_codes(calls, capsys):
    calls.fake()
    assert doctor.main(["--key", KEY, "--json"]) == 0
    assert doctor.main([]) == 1


def test_uncoil_command_runs_doctor_without_a_key(calls, capsys):
    from uncoil.__main__ import main

    assert main(["doctor", "--no-send"]) == 1
    assert "UNCOIL_API_KEY" in capsys.readouterr().out


@pytest.mark.parametrize("command", [lambda: doctor.main(["--key", KEY]), lambda: uncoil_main(["doctor", "--key", KEY])])
def test_report_is_printed_where_the_marks_cannot_be_shown(calls, monkeypatch, command):
    calls.fake(ingest=401)
    piped = io.TextIOWrapper(io.BytesIO(), encoding="cp1252")  # a pipe or a log file on Windows
    monkeypatch.setattr("sys.stdout", piped)
    assert command() == 1
    piped.flush()
    lines = piped.buffer.getvalue().decode("cp1252").splitlines()
    assert any(line.startswith("[ok] API key:") for line in lines) and any(line.startswith("[fail] Test trace:") for line in lines)


def test_links_the_test_trace_and_shows_the_sdk_version(calls, monkeypatch):
    calls.fake(whoami={"projectId": "proj_1", "projectName": "My agent"})
    monkeypatch.setattr(doctor, "_sdk_version", lambda: "9.8.7")
    result = doctor.run_doctor(api_key=KEY)
    trace = next(c for c in result["checks"] if c["id"] == "trace")
    assert f"https://eu.cloud.uncoil.dev/dashboard/proj_1/runs/{result['runId']}" in trace["message"]
    sdk = next(c for c in result["checks"] if c["id"] == "sdk")
    assert sdk["status"] == "ok" and "9.8.7" in sdk["message"]
    assert "uncoil-sdk 9.8.7" in doctor.format_report(result)


@pytest.fixture
def local_server():
    import json
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer

    seen = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def _reply(self, status, body=b"", headers=None):
            self.send_response(status)
            for name, value in (headers or {}).items():
                self.send_header(name, value)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            seen.append(("GET", self.path, self.headers.get("Authorization")))
            if self.path == "/json":
                self._reply(200, json.dumps({"projectId": "p1"}).encode())
            elif self.path == "/list":
                self._reply(200, b"[1, 2]")
            elif self.path == "/redirect":
                self._reply(302, headers={"Location": "/json"})
            else:
                self._reply(500, b"{}")

        def do_POST(self):
            seen.append(("POST", self.path, json.loads(self.rfile.read(int(self.headers["Content-Length"])))))
            self._reply(202)

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}", seen
    server.shutdown()
    server.server_close()


def test_request_sends_the_json_body_and_returns_the_status(local_server):
    base, seen = local_server
    assert doctor._request("POST", f"{base}/api/ingest", 5, {"Authorization": "Bearer k"}, {"a": 1}) == 202
    assert seen == [("POST", "/api/ingest", {"a": 1})]


def test_request_does_not_follow_redirects(local_server):
    base, _ = local_server
    assert doctor._request("GET", f"{base}/redirect", 5) == 302


def test_get_json_returns_an_object_and_sends_the_key(local_server):
    base, seen = local_server
    assert doctor._get_json(f"{base}/json", 5, {"Authorization": "Bearer k"}) == {"projectId": "p1"}
    assert seen == [("GET", "/json", "Bearer k")]


def test_get_json_gives_none_for_errors_redirects_and_non_objects(local_server):
    base, _ = local_server
    for path in ("/boom", "/redirect", "/list"):
        assert doctor._get_json(f"{base}{path}", 5) is None
    assert doctor._get_json("http://127.0.0.1:1/json", 1) is None


def test_key_region_and_masking():
    assert doctor._key_region("uncoil_sk_live_us_abc") == "us"
    assert doctor._key_region("uncoil_sk_live_eu_abc") == "eu"
    assert doctor._key_region("uncoil_sk_live_abc") == "eu"
    assert doctor._key_region("sk-other") is None
    assert doctor.mask_key("short") == "***"
    assert "abcdefghijkl" not in doctor.mask_key("uncoil_sk_live_eu_abcdefghijklmnop")
