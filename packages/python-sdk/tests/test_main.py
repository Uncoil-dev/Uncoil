import json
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


def test_topics_prints_names_the_output_cannot_show(monkeypatch, topics_server):
    import io
    host, payload = topics_server
    payload["topics"][0]["name"] = "Refund \u2192 requests"
    piped = io.TextIOWrapper(io.BytesIO(), encoding="cp1252")  # a pipe or a log file on Windows
    monkeypatch.setattr(sys, "stdout", piped)
    assert run_module(monkeypatch, "topics", "--key", "uncoil_sk_live_good", "--host", host) == 0
    piped.flush()
    assert "Refund ? requests" in piped.buffer.getvalue().decode("cp1252")


def test_topics_json_prints_the_response(monkeypatch, capsys, topics_server):
    import json
    host, payload = topics_server
    assert run_module(monkeypatch, "topics", "--json", "--key", "uncoil_sk_live_good", "--host", host) == 0
    assert json.loads(capsys.readouterr().out) == payload


def test_topics_exits_1_with_the_server_message_on_401(monkeypatch, capsys, topics_server):
    host, _ = topics_server
    assert run_module(monkeypatch, "topics", "--key", "uncoil_sk_live_bad", "--host", host) == 1
    assert "Invalid API key." in capsys.readouterr().err


def test_format_topics_handles_empty_and_sampled_results():
    from uncoil.topics import format_topics

    assert format_topics({"topics": []}) == "No topics yet. Send some traces first."
    table = format_topics({"sampled": True, "topics": [{"name": "Search", "count": 3, "errorRate": 0.126}]})
    assert table.splitlines()[1].split() == ["Search", "3", "13%"]
    assert table.splitlines()[-1] == "Only the newest traces were grouped."


def test_fetch_topics_reads_the_key_from_the_environment(monkeypatch, topics_server):
    from uncoil.topics import fetch_topics

    host, payload = topics_server
    monkeypatch.setenv("UNCOIL_API_KEY", " uncoil_sk_live_good \n")
    monkeypatch.setenv("UNCOIL_HOST", host + "/")
    assert fetch_topics() == payload


def test_fetch_topics_without_a_key_explains_how_to_set_one(monkeypatch, tmp_path):
    from uncoil.topics import fetch_topics

    monkeypatch.chdir(tmp_path)
    for name in ("UNCOIL_API_KEY", "TRACIFY_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    with pytest.raises(RuntimeError, match="UNCOIL_API_KEY"):
        fetch_topics()


def test_fetch_topics_reports_an_unreachable_host_and_non_json_errors(monkeypatch):
    from uncoil import topics

    with pytest.raises(RuntimeError, match="Could not reach http://127.0.0.1:1"):
        topics.fetch_topics("uncoil_sk_live_good", host="http://127.0.0.1:1", timeout=2)
    monkeypatch.setattr(topics, "_get", lambda url, key, timeout: (502, "<html>Bad gateway</html>"))
    with pytest.raises(RuntimeError, match=r"Topics request failed \(HTTP 502\)\."):
        topics.fetch_topics("uncoil_sk_live_good", host="http://example.test")


def test_fetch_topics_picks_the_region_from_option_then_environment_then_key(monkeypatch):
    from uncoil import topics

    seen = []
    monkeypatch.setattr(topics, "_get", lambda url, key, timeout: (seen.append(url) or (200, "{}")))
    for name in ("UNCOIL_HOST", "TRACIFY_HOST", "UNCOIL_REGION", "TRACIFY_REGION"):
        monkeypatch.delenv(name, raising=False)
    us, eu = topics.REGION_HOSTS["us"], topics.REGION_HOSTS["eu"]
    topics.fetch_topics("uncoil_sk_live_eu_abc", region="us")
    topics.fetch_topics("uncoil_sk_live_eu_abc")
    topics.fetch_topics("uncoil_sk_live_us_abc")
    monkeypatch.setenv("UNCOIL_REGION", "US")
    topics.fetch_topics("uncoil_sk_live_eu_abc")
    assert seen == [f"{host}/api/sdk/topics" for host in (us, eu, us, us)]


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


def test_host_without_a_server_name_is_reported_showing_what_was_typed():
    import uncoil

    for host in ["https://", "http://", "https://:8080"]:
        seen = []
        uncoil.UncoilClient(api_key="uncoil_sk_live_test", host=host, on_error=seen.append)
        assert [error.code for error in seen] == ["bad_host"]
        assert f"The host {host!r} is not a valid web address" in str(seen[0])


def test_open_builds_run_runs_list_and_root_addresses():
    from uncoil.open_command import dashboard_url

    env = {"UNCOIL_PROJECT_ID": "p 1", "UNCOIL_HOST": "https://example.test/"}
    assert dashboard_url(run_id="r/1", env=env) == "https://example.test/dashboard/p%201/runs/r%2F1"
    assert dashboard_url(env=env) == "https://example.test/dashboard/p%201/runs"
    assert dashboard_url(region="us", env={}) == "https://us.cloud.uncoil.dev/dashboard"


def test_open_prints_without_launching_and_launches_otherwise(monkeypatch, capsys):
    import uncoil.open_command as open_module

    opened = []
    monkeypatch.setattr(open_module.webbrowser, "open", lambda url: opened.append(url))
    monkeypatch.setenv("UNCOIL_PROJECT_ID", "p1")
    monkeypatch.delenv("UNCOIL_HOST", raising=False)
    monkeypatch.delenv("TRACIFY_HOST", raising=False)
    monkeypatch.delenv("UNCOIL_REGION", raising=False)
    monkeypatch.delenv("TRACIFY_REGION", raising=False)
    assert run_module(monkeypatch, "open", "--print") == 0
    assert capsys.readouterr().out.strip() == "https://eu.cloud.uncoil.dev/dashboard/p1/runs"
    assert opened == []
    assert run_module(monkeypatch, "open", "r1") == 0
    assert opened == ["https://eu.cloud.uncoil.dev/dashboard/p1/runs/r1"]


def test_login_subcommand_runs_login(monkeypatch):
    calls = []
    monkeypatch.setattr("uncoil.login.main", lambda argv: calls.append(argv) or 0)
    assert run_module(monkeypatch, "login", "--no-browser") == 0
    assert calls == [["--no-browser"]]


@pytest.fixture
def runs_server():
    """A local stand-in for /api/v1/runs that serves newest-first batches and 401s a wrong key."""
    import json
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer

    def run(run_id, status="succeeded", error=None):
        return {"runId": run_id, "name": "support-agent", "status": status, "startedAt": "2026-12-04T10:00:00.000Z",
                "durationMs": 1234, "spanCount": 5, "totalCostUsd": 0.0123, "totalTokens": 900, "firstError": error}

    batches = [[run("b", "failed", "tool timed out"), run("a")], [run("c"), run("b", "failed", "tool timed out")]]
    seen = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            ok = self.path.startswith("/api/v1/runs?") and self.headers.get("Authorization") == "Bearer uncoil_sk_live_good"
            seen.append(self.path)
            body = json.dumps({"runs": batches[min(len(seen) - 1, 1)]} if ok else {"error": "Invalid API key."}).encode()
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


def test_tail_prints_each_run_once_oldest_first_and_stops_on_interrupt(monkeypatch, capsys, runs_server):
    import uncoil.tail as tail

    sleeps = []

    def fake_sleep(seconds):
        sleeps.append(seconds)
        if len(sleeps) == 2:
            raise KeyboardInterrupt

    monkeypatch.setattr(tail.time, "sleep", fake_sleep)
    assert run_module(monkeypatch, "tail", "--key", "uncoil_sk_live_good", "--host", runs_server) == 0
    lines = capsys.readouterr().out.splitlines()
    assert [line.split()[-1] for line in lines if line.startswith("10:")] == ["a", "b", "c"]
    assert lines[0] == "10:00:00  ok      support-agent  1.2s  $0.0123  a"
    assert "          tool timed out" in lines
    assert sleeps == [3.0, 3.0]


def test_tail_json_prints_one_object_per_line(monkeypatch, capsys, runs_server):
    import json
    import uncoil.tail as tail

    monkeypatch.setattr(tail.time, "sleep", lambda s: (_ for _ in ()).throw(KeyboardInterrupt))
    assert run_module(monkeypatch, "tail", "--json", "--key", "uncoil_sk_live_good", "--host", runs_server) == 0
    assert [json.loads(line)["runId"] for line in capsys.readouterr().out.splitlines()] == ["a", "b"]


def test_tail_exits_1_with_the_server_message_when_the_key_is_rejected(monkeypatch, capsys, runs_server):
    assert run_module(monkeypatch, "tail", "--key", "uncoil_sk_live_bad", "--host", runs_server) == 1
    assert "Invalid API key." in capsys.readouterr().err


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


def test_readme_commands_match_the_cli():
    from pathlib import Path
    import re

    root = Path(__file__).resolve().parents[1]
    from uncoil.__main__ import COMMANDS

    readme = (root / "README.md").read_text(encoding="utf-8")
    commands = {name for name, _, _ in COMMANDS}
    documented = set(re.findall(r"(?:`|^)uncoil ([a-z-]+)\b", readme, re.M)) | set(re.findall(r"python -m uncoil ([a-z-]+)\b", readme))
    assert len(commands) >= 7
    assert commands - documented == set()
    assert documented - commands == set()


def test_tail_keeps_polling_after_a_dropped_connection_and_a_garbled_body(monkeypatch):
    import uncoil.tail as tail

    replies = [OSError("reset"), (200, "not json"), (200, json.dumps({"runs": [{"runId": "r1", "startedAt": "2026-01-01T10:00:00Z", "durationMs": 1500, "status": "ok", "name": "agent", "totalCostUsd": 0.01}]})), KeyboardInterrupt()]

    def fake_get(url, key, timeout):
        reply = replies.pop(0)
        if isinstance(reply, BaseException):
            raise reply
        return reply

    monkeypatch.setattr(tail, "_get", fake_get)
    monkeypatch.setattr(tail.time, "sleep", lambda s: None)
    lines = []
    with pytest.raises(KeyboardInterrupt):
        tail.run_tail(api_key="uncoil_sk_live_good", out=lines.append)
    assert len(lines) == 1 and "r1" in lines[0] and "1.5s" in lines[0]


def test_tail_without_any_key_raises_a_plain_message(monkeypatch):
    import uncoil.tail as tail

    monkeypatch.delenv("UNCOIL_API_KEY", raising=False)
    monkeypatch.delenv("TRACIFY_API_KEY", raising=False)
    monkeypatch.setattr("uncoil.load_uncoil_env", lambda: None)
    with pytest.raises(RuntimeError, match="No API key"):
        tail.run_tail()

@pytest.fixture
def check_server():
    """A local stand-in for /api/v1/runs with two pages for release v2; records each request path."""
    import json
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer

    def run(status, ms, cost):
        return {"status": status, "durationMs": ms, "totalCostUsd": cost}

    pages = {None: {"runs": [run("succeeded", 100, 0.01), run("failed", 200, 0.02)], "next_cursor": "p2"},
             "p2": {"runs": [run("succeeded", 300, 0.30), run("succeeded", 400, 0.01)], "next_cursor": None}}
    seen = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            from urllib.parse import parse_qs, urlparse
            seen.append(self.path)
            query = parse_qs(urlparse(self.path).query)
            ok = self.headers.get("Authorization") == "Bearer uncoil_sk_live_good"
            empty = query.get("release") == ["none"]
            body = json.dumps({"runs": [], "next_cursor": None} if empty else pages[query.get("cursor", [None])[0]] if ok else {"error": "Invalid API key."}).encode()
            self.send_response(200 if ok else 401)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}", seen
    server.shutdown()


def test_check_reads_every_page_of_the_release_and_fails_on_a_broken_limit(monkeypatch, capsys, check_server):
    host, seen = check_server
    code = run_module(monkeypatch, "check", "--release", "v2", "--max-fail-rate", "0.1", "--max-p95", "1000", "--key", "uncoil_sk_live_good", "--host", host)
    assert code == 1
    assert capsys.readouterr().out.splitlines() == ["FAIL  4 runs checked", "  - fail rate 25.0% is above 10.0%"]
    assert "release=v2" in seen[0] and "cursor=p2" in seen[1]


def test_check_passes_within_limits_and_prints_json(monkeypatch, capsys, check_server):
    import json
    host, _ = check_server
    code = run_module(monkeypatch, "check", "--release", "v2", "--max-fail-rate", "0.5", "--max-cost-per-run", "0.5", "--json", "--key", "uncoil_sk_live_good", "--host", host)
    assert code == 0
    assert json.loads(capsys.readouterr().out) == {"pass": True, "runs": 4, "failures": []}


def test_check_with_no_runs_fails_unless_allowed(monkeypatch, capsys, check_server):
    host, _ = check_server
    args = ["check", "--release", "none", "--key", "uncoil_sk_live_good", "--host", host]
    assert run_module(monkeypatch, *args) == 1
    assert "no runs found to check" in capsys.readouterr().out
    assert run_module(monkeypatch, *args, "--allow-empty") == 0


@pytest.mark.parametrize("args", [[], ["--release", "v2", "--max-fail-rate", "2"], ["--since", "9d"], ["--release", "v2", "--max-p95", "-1"]])
def test_check_bad_usage_exits_2(monkeypatch, capsys, args):
    assert run_module(monkeypatch, "check", *args) == 2


def test_check_rejected_key_exits_2_with_the_api_message(monkeypatch, capsys, check_server):
    host, _ = check_server
    assert run_module(monkeypatch, "check", "--release", "v2", "--key", "uncoil_sk_live_bad", "--host", host) == 2
    assert "Invalid API key." in capsys.readouterr().err


def test_check_percentile_uses_nearest_rank():
    from uncoil.check import percentile
    assert percentile([], 95) is None
    assert percentile([10, 20, 30, 40], 95) == 40
    assert percentile([10, 20, 30, 40], 50) == 20


def test_check_fails_a_limit_with_no_data_unless_missing_is_allowed():
    from uncoil.check import evaluate_check

    runs = [{"status": "succeeded"}, {"status": "succeeded"}]
    strict = evaluate_check(runs, max_p95=1000, max_avg_cost=1)
    assert strict["pass"] is False
    assert [f["metric"] for f in strict["failures"]] == ["p95Latency", "avgCost"]
    assert all(f["noData"] and f["actual"] is None for f in strict["failures"])
    assert evaluate_check(runs, max_p95=1000, max_avg_cost=1, allow_missing=True)["pass"] is True


@pytest.fixture
def ingest_server():
    """A local stand-in for ingest and whoami: records spans, answers with the status in `state`."""
    import json
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer

    state = {"status": 200, "spans": []}

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            state["spans"].append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
            self.send_response(state["status"])
            self.end_headers()
            self.wfile.write(b"{}")

        def do_GET(self):
            body = json.dumps({"projectId": "p1"}).encode()
            self.send_response(200 if self.path.startswith("/api/sdk/whoami") else 404)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    state["host"] = f"http://127.0.0.1:{server.server_port}"
    yield state
    server.shutdown()


def test_test_trace_sends_a_three_step_run_and_prints_its_link(monkeypatch, capsys, ingest_server):
    assert run_module(monkeypatch, "test-trace", "--json", "--key", "uncoil_sk_live_xxxxxxxxxxxx", "--host", ingest_server["host"]) == 0
    import json
    result = json.loads(capsys.readouterr().out)
    spans = ingest_server["spans"]
    assert [s["spanType"] for s in spans] == ["llm_call", "tool_call", "run_end"]
    assert {s["runId"] for s in spans} == {result["runId"]}
    assert result["url"] == f"{ingest_server['host']}/dashboard/p1/runs/{result['runId']}"
    assert "It is not from your agent." in result["message"]


def test_test_trace_explains_a_rejected_key_like_doctor(monkeypatch, capsys, ingest_server):
    ingest_server["status"] = 401
    assert run_module(monkeypatch, "test-trace", "--key", "uncoil_sk_live_xxxxxxxxxxxx", "--host", ingest_server["host"]) == 1
    out = capsys.readouterr().out
    assert "HTTP 401" in out and "Uncoil setup check" in out


@pytest.mark.parametrize("flag", ["--help", "-h"])
def test_help_lists_every_command(monkeypatch, doctor_main, capsys, flag):
    from uncoil.__main__ import COMMANDS

    assert run_module(monkeypatch, flag) == 0
    out = capsys.readouterr().out
    for name, _, _ in COMMANDS:
        assert f"\n  {name} " in out
    assert doctor_main[0] == []


def test_unknown_command_names_it_and_exits_2(monkeypatch, doctor_main, capsys):
    assert run_module(monkeypatch, "rnus") == 2
    err = capsys.readouterr().err
    assert 'Unknown command "rnus"' in err
    assert "uncoil --help" in err
    assert doctor_main[0] == []


def test_no_args_still_runs_the_setup_check(monkeypatch, doctor_main):
    run_module(monkeypatch)
    assert doctor_main[0] == [[]]


def test_doctor_help_still_reaches_the_setup_check(monkeypatch, doctor_main):
    run_module(monkeypatch, "doctor", "--help")
    assert doctor_main[0] == [["--help"]]


COST_BODY = {
    "runId": "run 1", "totalUsd": 0.5, "wastedUsd": 0.2, "wastedShare": 0.4, "mostExpensive": None,
    "steps": [
        {"spanId": "a", "name": "search", "costUsd": 0.1, "share": 0.2, "repeated": False},
        {"spanId": "b", "name": "gpt-4o", "costUsd": 0.2, "share": 0.4, "repeated": False},
        {"spanId": "c", "name": "gpt-4o", "costUsd": 0.2, "share": 0.4, "repeated": True},
    ],
}


def test_cost_requests_the_run_route_with_the_key_and_an_encoded_id(monkeypatch):
    import json

    from uncoil import cost

    seen = []
    monkeypatch.setattr(cost, "_get", lambda url, key, timeout: (seen.append((url, key)), (200, json.dumps(COST_BODY)))[1])
    assert cost.fetch_cost("run 1", "uncoil_sk_live_eu_xxxxxxxxxxxx", host="https://example.test") == COST_BODY
    assert seen == [("https://example.test/api/v1/runs/run%201/cost", "uncoil_sk_live_eu_xxxxxxxxxxxx")]


def test_cost_says_a_missing_run_is_not_in_this_project(monkeypatch, capsys):
    from uncoil import cost

    monkeypatch.setattr(cost, "_get", lambda url, key, timeout: (404, '{"error": "Run not found"}'))
    assert run_module(monkeypatch, "cost", "run_9", "--key", "uncoil_sk_live_xxxxxxxxxxxx") == 1
    assert "Run run_9 was not found in this project." in capsys.readouterr().out


def test_cost_lists_the_costliest_steps_first_and_names_the_waste(monkeypatch, capsys):
    import json

    from uncoil import cost

    monkeypatch.setattr(cost, "_get", lambda url, key, timeout: (200, json.dumps(COST_BODY)))
    assert run_module(monkeypatch, "cost", "run 1", "--key", "uncoil_sk_live_xxxxxxxxxxxx") == 0
    out = capsys.readouterr().out
    assert "Run run 1 cost $0.50" in out
    assert out.index("gpt-4o") < out.index("search")
    assert "gpt-4o (repeat)" in out
    assert "Wasted on repeated identical calls: $0.20 (40% of the run)" in out
@pytest.fixture
def fix_server():
    """A local stand-in for POST /api/v1/fixes: records bodies, 401 for a wrong key, 404 for an unknown run."""
    import json
    import threading
    from http.server import BaseHTTPRequestHandler, HTTPServer

    seen = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            seen.append(body)
            if self.headers.get("Authorization") != "Bearer uncoil_sk_live_xxxxxxxxxxxx":
                code, reply = 401, {"error": "Invalid API key."}
            elif body["runId"] == "missing":
                code, reply = 404, {"error": "Run missing did not fail."}
            else:
                code, reply = 200, {"fingerprint": "fp_abc"}
            data = json.dumps(reply).encode()
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_port}", seen
    server.shutdown()


def test_fix_saves_a_note_and_prints_the_confirmation(monkeypatch, capsys, fix_server):
    host, seen = fix_server
    code = run_module(monkeypatch, "fix", "run_1", "  raise the timeout  ", "--key", "uncoil_sk_live_xxxxxxxxxxxx", "--host", host)
    assert code == 0
    assert seen == [{"runId": "run_1", "note": "raise the timeout"}]
    assert capsys.readouterr().out.strip() == "Saved. The next run that fails the same way will show this note. (failure fp_abc)"


def test_fix_reports_rejected_key_unknown_run_and_bad_notes(monkeypatch, capsys, fix_server):
    host, seen = fix_server
    assert run_module(monkeypatch, "fix", "run_1", "x", "--key", "uncoil_sk_live_wrong", "--host", host) == 1
    assert "rejected this API key" in capsys.readouterr().err
    assert run_module(monkeypatch, "fix", "missing", "x", "--key", "uncoil_sk_live_xxxxxxxxxxxx", "--host", host) == 1
    assert "Run missing did not fail." in capsys.readouterr().err
    seen.clear()
    assert run_module(monkeypatch, "fix", "run_1", "   ", "--key", "uncoil_sk_live_xxxxxxxxxxxx", "--host", host) == 1
    assert run_module(monkeypatch, "fix", "run_1", "a" * 501, "--key", "uncoil_sk_live_xxxxxxxxxxxx", "--host", host) == 1
    assert seen == []
    assert "limit is 500" in capsys.readouterr().err


@pytest.mark.parametrize("args", [["check", "--since", "1h"], ["tail"], ["topics"], ["guard", "simulate", "--max-steps", "5"]])
def test_commands_without_a_key_point_to_the_python_login(monkeypatch, capsys, args):
    assert run_module(monkeypatch, *args) != 0
    printed = capsys.readouterr()
    assert "run `uncoil login`" in printed.out + printed.err
