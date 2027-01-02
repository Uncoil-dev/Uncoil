import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlparse

import pytest

from uncoil.__main__ import main
from uncoil.rerun import arguments_from, judge_rerun, run_rerun, run_rerun_set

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


def test_takes_a_call_as_proof_only_when_it_had_the_input_of_the_call_that_failed():
    def refund(given=None):
        return [{**step("issue_refund", 0), "input": given}]
    assert judge_rerun("issue_refund", refund('{"order":"ord_1","usd":49}'), None, '{"usd": 49, "order": "ord_1"}')["status"] == "passed"
    other = judge_rerun("issue_refund", refund('["ord_2"]'), None, '["ord_1"]')
    assert other["status"] == "other_input" and '["ord_1"]\nThis run: ["ord_2"]' in other["message"]
    assert "works now" not in judge_rerun("issue_refund", refund('["ord_2"]'), ValueError("boom"), '["ord_1"]')["message"]
    # In Python True equals 1.
    assert judge_rerun("issue_refund", refund("[true]"), None, "[1]")["status"] == "other_input"
    # Two orders that were both hidden read the same.
    for before, now in (("", '["ord_1"]'), ('["ord_1"]', None), ("", None), ('["[REDACTED_EMAIL]"]', '["[REDACTED_EMAIL]"]')):
        assert judge_rerun("issue_refund", refund(now), None, before)["status"] == "no_evidence"


def test_names_the_other_step_when_the_run_fails_somewhere_else():
    verdict = judge_rerun("issue_refund", [step("issue_refund", 0), step("send_email", 5, "no address")], ValueError("no address"))
    assert verdict["status"] == "other_failure" and "issue_refund works now" in verdict["message"] and "send_email failed" in verdict["message"]


def test_does_not_pass_when_the_agent_returned_a_failure_that_failed_when_recorded():
    refund, root = step("issue_refund", 0), {"parentSpanId": None}
    verdict = judge_rerun("issue_refund", [refund, {**step("support", 0, "no answer"), **root}])
    assert verdict["status"] == "other_failure" and "support failed" in verdict["message"] and "no answer" in verdict["message"]
    loose = {**step("chat", 5, "busy"), **root, "metadata": {"implicitRoot": True}}
    assert judge_rerun("issue_refund", [refund, {**step("support", 0), **root}, loose])["status"] == "passed"


def test_reads_a_recorded_call_back_as_its_arguments():
    assert arguments_from('["ord_1", {"args": 1}]') == (["ord_1", {"args": 1}], {})
    assert arguments_from('{"args": ["ord_1"], "kwargs": {"currency": "EUR"}}') == (["ord_1"], {"currency": "EUR"})
    assert arguments_from("ord_1") == (["ord_1"], {})


@pytest.fixture
def uncoil_server(monkeypatch, tmp_path):
    state = {"input": '{"args": ["ord_1"], "kwargs": {"currency": "EUR"}}', "step_input": "[49]", "step_type": "tool", "step_error": 'No capture "auth_6Q" found', "newest": "refund ord_1", "sent": [], "rows": [], "busy": 0}

    class Handler(BaseHTTPRequestHandler):
        def _reply(self, body, status=200):
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            url = urlparse(self.path)
            query = {name: values[0] for name, values in parse_qs(url.query).items()}
            if url.path == "/api/v1/runs/run_old" and state["busy"] > 0:
                state["busy"] -= 1
                return self._reply({"retryAfterSeconds": 0.01}, 429)
            if url.path == "/api/v1/runs/run_unread":
                return self._reply({"run": {"status": "failed", "name": "refund"}, "failure": None})
            if url.path == "/api/v1/runs/run_gone" or (url.path == "/api/v1/datasets" and query["name"] != "Refund checks"):
                return self._reply({}, 404)
            if url.path == "/api/v1/datasets":
                start = int(query.get("cursor", 0))
                return self._reply({"items": state["rows"][start:start + 2], "next_cursor": str(start + 2) if start + 2 < len(state["rows"]) else None})
            self._reply({"spans": [{"parentSpanId": None, "input": state["input"]}, {"parentSpanId": "root", "input": json.dumps([{"role": "user", "content": "refund ord_0"}, {"role": "assistant", "content": "Done"}, {"role": "user", "content": state["newest"]}])}, {"spanId": "s1", "parentSpanId": "root", "type": state["step_type"], "input": state["step_input"], "errorMessage": state["step_error"]}]} if "/spans" in self.path else {"run": {"status": "failed", "name": "refund"}, "failure": {"stepId": "s1", "stepName": "issue_refund"}})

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


def test_does_not_pass_when_the_agent_refunds_something_else_than_what_failed(uncoil_server, tmp_path):
    target = write_agent(tmp_path, "rerun_other_target", "issue_refund(50)")
    assert main(["rerun", "run_old", target, "--yes"]) == 1
    uncoil_server["rows"] = [row('["ord_1"]', None, "run_old")]
    assert run_rerun_set("Refund checks", target, None)[0]["status"] == "other_input"
    # What a model is sent may change with the fix, and a model call acts on nothing by itself.
    uncoil_server["step_type"] = "llm_call"
    assert main(["rerun", "run_old", target, "--yes"]) == 0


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
    assert f"\"refund ord_1\"\nIf that is what your function takes, run this:\nuncoil rerun run_old {target} --newest-message --yes\n" in capsys.readouterr().err
    assert run_rerun("run_old", target, lambda question: True)["status"] == "passed"
    assert main(["rerun", "run_old", target, "--newest-message", "--yes"]) == 0
    assert __import__("rerun_no_request").calls == [("refund ord_1", "USD")] * 2
    capsys.readouterr()
    uncoil_server["newest"] = "refund for [REDACTED_EMAIL]"
    assert main(["rerun", "run_old", target, "--newest-message", "--yes"]) == 1
    assert f'hidden or cut. Say what to call your agent with:\n"refund for [REDACTED_EMAIL]"\nuncoil rerun run_old {target} --input "the request"' in capsys.readouterr().err


def test_does_not_pass_when_the_step_answers_with_the_old_error_and_shows_what_was_answered(uncoil_server, tmp_path, monkeypatch):
    monkeypatch.syspath_prepend(str(tmp_path))
    (tmp_path / "rerun_answers.py").write_text("""import uncoil
answer, final = None, "All done"

@uncoil.observe(type="tool")
def issue_refund(amount):
    return answer

def refund(request, currency):
    issue_refund(49)
    return final
""")
    def verdict(answer):
        __import__("rerun_answers").answer = answer
        return run_rerun("run_old", "rerun_answers.py:refund", None)
    hidden = verdict({"ok": False, "error": uncoil_server["step_error"]})
    assert hidden["status"] == "hidden_error" and "issue_refund answered: {" in hidden["message"]
    passed = verdict({"refunded": 0})
    assert passed["status"] == "passed"
    assert 'issue_refund answered: {"refunded": 0}\nYour agent answered: All done\nThis shows that the error is gone, not that the result is right.' in passed["message"]
    assert "issue_refund answered nothing" in verdict(None)["message"]
    # The answer is the recorded one, masked like any step, and on one line.
    agent = __import__("rerun_answers")
    agent.final = {"to": "ann@example.com", "text": "a\x1b[2J"}
    message = verdict("ok")["message"]
    assert "Your agent answered: " in message and "ann@example" not in message and "\x1b" not in message
    agent.final = {(1, 2): 3}
    agent.final["self"] = agent.final
    assert verdict("ok")["status"] == "passed"
    # Too short to tell it from a good answer.
    uncoil_server["step_error"] = "not found"
    assert verdict({"not found": []})["status"] == "passed"


def row(text, expected=None, run_id=None):
    return {"input": text, "expectedOutput": expected, "runId": run_id}


SET_AGENT = """
import uncoil

@uncoil.observe(type="tool")
def issue_refund(amount):
    if amount is None:
        raise ValueError("no amount")

def refund(request):
    if request == "ord_1":
        issue_refund(49)
    if request == "hides an error":
        try:
            issue_refund(None)
        except ValueError:
            pass
    if request == "crashes":
        raise TypeError("boom")
    return "which order?"
"""


def test_runs_every_row_of_a_saved_set_and_judges_each_by_what_is_known_about_it(uncoil_server, tmp_path):
    (tmp_path / "rerun_set.py").write_text(SET_AGENT)
    uncoil_server["rows"] = [row('["ord_1"]', None, "run_old"), row("skips", None, "run_old"), row("hides an error"), row("asks", "Which  order?"), row("asks", "Done"), row("crashes", None, "run_gone"), row("mail [REDACTED_EMAIL]")]
    uncoil_server["busy"] = 1
    results = run_rerun_set("Refund checks", "rerun_set.py:refund", None)
    assert [r["status"] for r in results] == ["passed", "not_reached", "failed", "passed", "other_answer", "failed", "not_run"]
    assert [r["answerChecked"] for r in results] == [False, False, False, True, True, False, False]
    assert "Expected: Done\nGot: which order?" in results[4]["message"]
    roots = [s for s in uncoil_server["sent"] if not s.get("parentSpanId")]
    assert [(s.get("metadata") or {}).get("rerunOf") for s in roots] == ["run_old", "run_old", None, None, None, None]


def test_never_calls_a_row_passed_when_it_cannot_know_what_to_check(uncoil_server, tmp_path):
    (tmp_path / "rerun_set_unknown.py").write_text("calls = []\ndef refund(request):\n    calls.append(request)\n    return False\n")
    uncoil_server["rows"] = [row("a", None, "run_unread"), row("b", "Sent to [REDACTED_EMAIL]"), row("c", None, "run_gone"), row("d", "0"), row("e", "false", "run_gone")]
    results = run_rerun_set("Refund checks", "rerun_set_unknown.py:refund", None)
    assert [r["status"] for r in results] == ["not_run", "not_run", "no_evidence", "other_answer", "passed"]
    assert "no longer stored" in results[2]["message"]
    assert __import__("rerun_set_unknown").calls == ["c", "d", "e"]


def test_counts_a_failed_step_that_every_row_records_under_the_same_run_id(uncoil_server, tmp_path):
    (tmp_path / "rerun_set_job.py").write_text("""import uncoil
def refund(request):
    uncoil._client(None).ingest(runId="job-1", spanType="tool", toolName="pay", errorType="Error", errorMessage="declined", latencyMs=1)
""")
    uncoil_server["rows"] = [row("a"), row("b")]
    results = run_rerun_set("Refund checks", "rerun_set_job.py:refund", None)
    assert ["pay failed" in r["message"] for r in results] == [True, True]


def test_an_async_agent_keeps_one_event_loop_for_the_whole_set(uncoil_server, tmp_path):
    (tmp_path / "rerun_set_loop.py").write_text("import asyncio\nloops = []\nasync def refund(request):\n    loops.append(asyncio.get_running_loop())\n")
    uncoil_server["rows"] = [row("a"), row("b")]
    run_rerun_set("Refund checks", "rerun_set_loop.py:refund", None)
    first, second = __import__("rerun_set_loop").loops
    assert first is second


def test_options_may_stand_between_the_run_and_the_agent(uncoil_server, tmp_path):
    assert main(["rerun", "run_old", "--yes", write_agent(tmp_path, "rerun_between", "issue_refund(49)")]) == 0


def test_the_set_command_asks_once_and_passes_only_when_every_row_did(uncoil_server, tmp_path, capsys, monkeypatch):
    (tmp_path / "rerun_set_cli.py").write_text(SET_AGENT)
    uncoil_server["rows"] = [row("one"), row("two"), row("three")]
    questions = []
    assert run_rerun_set("Refund checks", "rerun_set_cli.py:refund", lambda question: bool(questions.append(question))) is None
    assert len(questions) == 1 and "3 times" in questions[0] and "rerun_set_cli" not in sys.modules
    command = ["rerun", "--set", "Refund checks", "rerun_set_cli.py:refund", "--yes"]
    assert main(command) == 0
    assert "3 of 3 passed." in capsys.readouterr().out
    uncoil_server["rows"].append(row("crashes"))
    assert main(command) == 1
    assert main(["rerun", "--set", "Secret", "rerun_set_cli.py:refund", "--yes"]) == 1
    assert 'No test set called "Secret"' in capsys.readouterr().err
