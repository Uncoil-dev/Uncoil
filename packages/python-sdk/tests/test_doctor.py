import io
import threading
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from uncoil import doctor
from uncoil.__main__ import main as uncoil_main

KEY = "uncoil_sk_live_eu_abcdefghijklmnop"


def agent_run(minutes=2, **extra):
    """A healthy newest run, as the server reports it."""
    started = (datetime.now(timezone.utc) - timedelta(minutes=minutes)).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {"runId": "run_1", "name": "support", "startedAt": started, "endedAt": started, "steps": 7, "modelSteps": 3, "toolSteps": 3, "bareCall": False, "missingTools": False, **extra}


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    for name in ("UNCOIL_API_KEY", "UNCOIL_REGION", "UNCOIL_HOST"):
        monkeypatch.delenv(name, raising=False)


class Calls(list):
    pass


@pytest.fixture
def calls(monkeypatch):
    made = Calls()

    def fake(ingest=200, reach="ok", whoami="connected"):
        if whoami == "connected":
            whoami = {"projectId": "proj_1", "projectName": "My agent", "agentRun": agent_run()}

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
    assert "Confirmed for" in doctor.format_report(result)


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
    whoami = next(c for c in calls if c[1].endswith(f"/api/sdk/whoami?agentRun=1"))
    assert whoami[2]["Authorization"] == f"Bearer {KEY}"


def test_skips_the_project_check_when_the_server_does_not_say(calls):
    calls.fake(whoami=None)
    result = doctor.run_doctor(api_key=KEY)
    assert status(result, "project") is None and status(result, "trace") == "ok"
    assert status(result, "agent") == "fail" and not result["ok"]


@pytest.mark.parametrize("send", [True, False])
@pytest.mark.parametrize("extra,message", [
    ({"agentRun": None}, "no run from it has arrived"),
    ({}, "could not say"),
    ({"agentRun": agent_run(minutes=61)}, "ended more than an hour ago"),
    ({"agentRun": agent_run(bareCall=True, steps=2)}, "single model call"),
    ({"agentRun": agent_run(missingTools=True, toolSteps=0)}, "holds a tool result but no tool step"),
    ({"agentRun": agent_run(modelSteps=0)}, "holds no model call"),
])
def test_does_not_pass_without_a_whole_run_from_the_agent(calls, extra, message, send):
    calls.fake(whoami={"projectId": "proj_1", "projectName": "My agent", **extra})
    result = doctor.run_doctor(api_key=KEY, send=send)
    agent = result["checks"][-1]
    assert not result["ok"] and agent["id"] == "agent" and agent["status"] == "fail"
    assert message in agent["message"] and "run your agent" in agent["hint"].lower()
    text = doctor.format_report(result)
    assert "Not confirmed yet" in text and "Confirmed for" not in text
    assert doctor.main(["--key", KEY] + ([] if send else ["--no-send"])) == 1


def test_names_another_agents_run_instead_of_passing_on_it(calls, capsys):
    calls.fake(whoami={"projectId": "proj_1", "agentRun": None, "otherRun": {"name": "billing", "startedAt": agent_run()["startedAt"]}})
    agent = doctor.run_doctor(api_key=KEY)["checks"][-1]
    assert agent["status"] == "fail" and "made from this folder" in agent["message"] and '"billing", 2 minutes ago' in agent["message"]
    assert "--agent" in agent["hint"]
    assert doctor.main(["--key", KEY, "--agent", "my support"]) == 1
    assert 'no run named "my support"' in capsys.readouterr().out
    assert any(c[1].endswith("?agentRun=1&agent=my+support") for c in calls)


def listed(run_id, steps, minutes):
    started = (datetime.now(timezone.utc) - timedelta(minutes=minutes)).strftime("%Y-%m-%d %H:%M:%S")
    return {"runId": run_id, "name": run_id, "startedAt": started, "durationMs": 1000, "spanCount": steps}


@pytest.mark.parametrize("runs,expected,message", [
    ([("doctor_1", 1, 0), ("mine", 5, 2)], "warn", '"mine", 2 minutes ago, 5 steps'),
    ([("title", 2, 1), ("mine", 5, 2)], "warn", '"mine"'),
    ([("mine", 2, 2)], "fail", "too small to hold"),
    ([("ancient", 5, 120)], "fail", "more than an hour ago"),
    ([("theirs", 9, 2)], "fail", 'The newest run in this project is "theirs"'),
    ([("doctor_1", 1, 2), ("test_trace_1", 3, 2)], "fail", "no run from it has arrived"),
    ([(f"theirs_{i}", 5, 2) for i in range(20)], "fail", "could not say"),
    ([("sample_run_1", 9, 2)], "fail", "no run from it has arrived"),
    (None, "fail", "could not say"),
])
def test_reads_the_runs_list_of_a_server_from_before_this_check(calls, monkeypatch, runs, expected, message):
    calls.fake()
    monkeypatch.setattr(doctor, "recent_runs", lambda: (["mine", "title", "ancient"], False))
    monkeypatch.setattr(doctor, "_get_json", lambda url, timeout, headers=None: {"projectId": "p1"} if "/whoami" in url else runs and {"runs": [listed(*run) for run in runs]})
    result = doctor.run_doctor(api_key=KEY)
    agent = result["checks"][-1]
    assert (agent["id"], agent["status"]) == ("agent", expected) and message in agent["message"]
    assert result["ok"] == (expected == "warn")
    text = doctor.format_report(result)
    assert ("Its steps are not checked yet" if result["ok"] else "Not confirmed yet") in text and "Confirmed for" not in text


def test_asks_about_the_runs_made_from_this_folder(calls, monkeypatch):
    calls.fake()
    monkeypatch.setattr(doctor, "recent_runs", lambda: (["run_2", "run,1 é"], False))
    assert doctor.run_doctor(api_key=KEY)["ok"]
    whoami = next(c for c in calls if "/api/sdk/whoami" in c[1])
    # Not in the address, because addresses end up in server logs.
    assert whoami[1].endswith("?agentRun=1") and whoami[2]["X-Uncoil-Runs"] == "run_2,run%2C1%20%C3%A9"


def test_does_not_pass_on_an_older_run_when_nothing_was_recorded_since_the_last_start(calls, monkeypatch):
    calls.fake(whoami={"projectId": "proj_1", "agentRun": None, "otherRun": {"name": "billing", "startedAt": agent_run()["startedAt"]}})
    monkeypatch.setattr(doctor, "recent_runs", lambda: ([], True))
    result = doctor.run_doctor(api_key=KEY)
    assert not result["ok"] and "recorded no run since" in result["checks"][-1]["message"]


def test_passes_on_the_agents_own_recent_run_and_names_it(calls):
    calls.fake()
    result = doctor.run_doctor(api_key=KEY)
    assert result["ok"] and '"support", 2 minutes ago, 7 steps' in result["checks"][-1]["message"]
    assert "Confirmed for the run named above, and only for that run." in doctor.format_report(result)


def test_reads_key_from_environment(calls, monkeypatch):
    calls.fake()
    monkeypatch.setenv("UNCOIL_API_KEY", KEY)
    assert doctor.run_doctor()["ok"]


def test_missing_or_odd_key_makes_no_request(calls, monkeypatch):
    calls.fake()
    missing = doctor.run_doctor()
    assert status(missing, "key") == "fail"
    assert "`uncoil login`" in missing["checks"][-1]["hint"]
    monkeypatch.setenv("AGENT_TRACE_KEY", "earlier_sk_live_eu_" + "b" * 32)
    assert "rename it to UNCOIL_API_KEY" in doctor.run_doctor()["checks"][-1]["hint"]
    odd = doctor.run_doctor(api_key="sk-openai-1234567890123")
    assert "API keys page" in odd["checks"][-1]["hint"] and "`uncoil login`" in odd["checks"][-1]["hint"]
    assert not calls


def test_key_in_env_file_is_used_without_printing_it(calls, monkeypatch, tmp_path):
    calls.fake()
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("UNCOIL_API_KEY", "")
    (tmp_path / ".env.local").write_text(f"OTHER=1\nexport UNCOIL_API_KEY={KEY}\n")
    report = doctor.format_report(doctor.run_doctor())
    assert "No API key" not in report
    assert KEY not in report and "mnop" not in report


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


def test_a_proxy_that_refuses_the_host_is_named_as_the_cause(monkeypatch):
    class Refuse(BaseHTTPRequestHandler):
        def do_CONNECT(self):
            self.send_error(403)

        def log_message(self, *args):
            pass
    server = HTTPServer(("127.0.0.1", 0), Refuse)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    for name in ("NO_PROXY", "no_proxy", "ALL_PROXY", "all_proxy", "https_proxy"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("HTTPS_PROXY", f"http://127.0.0.1:{server.server_port}")
    try:
        network = doctor.run_doctor(api_key=KEY)["checks"][-1]
    finally:
        server.shutdown()
        server.server_close()
    assert network["id"] == "network" and network["status"] == "fail"
    assert network["message"].startswith("Your network or sandbox blocks this host") and "eu.cloud.uncoil.dev" in network["hint"]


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


def test_key_region():
    assert doctor._key_region("uncoil_sk_live_us_abc") == "us"
    assert doctor._key_region("uncoil_sk_live_eu_abc") == "eu"
    assert doctor._key_region("uncoil_sk_live_abc") == "eu"
    assert doctor._key_region("sk-other") is None
