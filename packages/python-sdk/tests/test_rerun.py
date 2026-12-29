import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from uncoil.__main__ import main
from uncoil.rerun import arguments_from, judge_rerun, run_rerun

KEY = "uncoil_sk_live_test_rerun"

AGENT = '''
import uncoil

calls = []

@uncoil.observe(type="tool")
def issue_refund(amount):
    if amount is None:
        raise ValueError("amount must be above 0")

{decorator}
{kind} refund(order, currency="USD"):
    calls.append((order, currency))
    {body}
'''


def step(name, at, error=None):
    return {"toolName": name, "spanType": "tool", "parentSpanId": "root", "createdAt": f"2026-12-28T10:00:{at:02d}Z", "latencyMs": 2000,
            **({"errorType": "ValueError", "errorMessage": error} if error else {})}


def test_passes_only_when_the_step_was_reached_and_got_through():
    assert judge_rerun("issue_refund", [step("find_order", 0), step("issue_refund", 5)])["status"] == "passed"
    assert judge_rerun("issue_refund", [step("find_order", 0)])["status"] == "not_reached"
    assert judge_rerun("issue_refund", [])["status"] == "nothing_recorded"
    assert judge_rerun("issue_refund", [step("issue_refund", 0, "refused")])["status"] == "still_failing"


def test_a_later_retry_counts_but_a_call_beside_it_does_not():
    assert judge_rerun("issue_refund", [step("issue_refund", 0, "busy"), step("issue_refund", 5)])["status"] == "passed"
    assert judge_rerun("issue_refund", [step("issue_refund", 0, "refused"), step("issue_refund", 1)])["status"] == "still_failing"


def test_a_call_with_another_input_is_no_proof_that_the_failed_one_works():
    first, second = {**step("issue_refund", 0, "refused"), "input": '["ord_1"]'}, step("issue_refund", 5)
    assert judge_rerun("issue_refund", [first, {**second, "input": '["ord_2"]'}])["status"] == "other_input"
    assert judge_rerun("issue_refund", [first, {**second, "input": '["ord_1"]'}])["status"] == "passed"


def test_names_the_other_step_when_the_run_fails_somewhere_else():
    verdict = judge_rerun("issue_refund", [step("issue_refund", 0), step("send_email", 5, "no address")], ValueError("no address"))
    assert verdict["status"] == "other_failure" and "issue_refund works now" in verdict["message"] and "send_email failed" in verdict["message"]


def test_reads_a_recorded_call_back_as_its_arguments():
    assert arguments_from('["ord_1", {"args": 1}]') == (["ord_1", {"args": 1}], {})
    assert arguments_from('{"args": ["ord_1"], "kwargs": {"currency": "EUR"}}') == (["ord_1"], {"currency": "EUR"})
    assert arguments_from("ord_1") == (["ord_1"], {})


@pytest.fixture
def uncoil_server(monkeypatch, tmp_path):
    state = {"input": '{"args": ["ord_1"], "kwargs": {"currency": "EUR"}}', "sent": []}

    class Handler(BaseHTTPRequestHandler):
        def _reply(self, body):
            data = json.dumps(body).encode()
            self.send_response(200)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            self._reply({"spans": [{"parentSpanId": None, "input": state["input"]}, {"parentSpanId": "root", "input": '[{"role": "user", "content": "refund ord_0"}, {"role": "assistant", "content": "Done"}, {"role": "user", "content": "refund ord_1"}]'}]} if "/spans" in self.path else {"run": {"status": "failed", "name": "refund"}, "failure": {"stepName": "issue_refund"}})

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            state["sent"].extend(body if isinstance(body, list) else [body])
            self._reply({})

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    monkeypatch.setenv("UNCOIL_API_KEY", KEY)
    monkeypatch.setenv("UNCOIL_HOST", f"http://127.0.0.1:{server.server_port}")
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr("sys.path", list(__import__("sys").path))
    yield state
    server.shutdown()


def write_agent(tmp_path, name, body, kind="def", decorator='@uncoil.trace_agent(name="refund")'):
    (tmp_path / f"{name}.py").write_text(AGENT.format(body=body, kind=kind, decorator=decorator))
    return f"{name}.py:refund"


@pytest.mark.parametrize("name, kind, body, code, words", [
    ("rerun_fixed", "def", "issue_refund(49)", 0, "Passed: issue_refund went through"),
    ("rerun_broken", "async def", "issue_refund(None)", 1, "Still failing: issue_refund failed again.\nValueError: amount must be above 0"),
    ("rerun_own_loop", "def", "import asyncio; asyncio.run(asyncio.sleep(0)); issue_refund(49); yield 'a'", 0, "Passed"),
    ("rerun_exits", "def", "raise SystemExit(0)", 1, "failed at another step"),
    ("rerun_stream", "async def", "yield 'a'; issue_refund(49)", 0, "Passed"),
])
def test_runs_the_agent_with_the_recorded_request(uncoil_server, tmp_path, capsys, name, kind, body, code, words):
    assert main(["rerun", "run_old", write_agent(tmp_path, name, body, kind), "--yes"]) == code
    assert words in capsys.readouterr().out
    assert __import__(name).calls == [("ord_1", "EUR")]
    root = next(s for s in uncoil_server["sent"] if not s.get("parentSpanId"))
    assert root["traceName"] == "refund" and root["metadata"]["rerunOf"] == "run_old"


def test_does_not_run_the_agent_without_a_yes_or_with_a_hidden_request(uncoil_server, tmp_path, capsys, monkeypatch):
    target = write_agent(tmp_path, "rerun_unasked", "issue_refund(49)")
    monkeypatch.setattr("sys.stdin", open("/dev/null"))
    assert main(["rerun", "run_old", target]) == 1
    uncoil_server["input"] = '["[REDACTED_EMAIL]"]'
    assert main(["rerun", "run_old", target, "--yes"]) == 1
    assert "hidden or cut" in capsys.readouterr().err
    assert "rerun_unasked" not in sys.modules and uncoil_server["sent"] == []


def test_traces_a_function_that_is_not_traced_yet_as_one_run(uncoil_server, tmp_path):
    assert main(["rerun", "run_old", write_agent(tmp_path, "rerun_untraced", "issue_refund(49)", decorator=""), "--yes"]) == 0
    sent = uncoil_server["sent"]
    assert len({s["runId"] for s in sent}) == 1
    assert next(s for s in sent if not s.get("parentSpanId"))["traceName"] == "refund"


def test_offers_the_newest_message_when_the_run_kept_no_request(uncoil_server, tmp_path, capsys):
    uncoil_server["input"] = ""
    target = write_agent(tmp_path, "rerun_no_request", "issue_refund(49)")
    assert main(["rerun", "run_old", target, "--yes"]) == 1
    assert '--input "refund ord_1"' in capsys.readouterr().err
    assert run_rerun("run_old", target, lambda question: True)["status"] == "passed"
    assert __import__("rerun_no_request").calls == [("refund ord_1", "USD")]
