import asyncio
import codecs
import json
import os
import signal
import subprocess
import sys
import threading
import time
import tracemalloc
import httpx
import pytest
import uncoil
from uncoil import UncoilClient, UncoilError, build_redactor, sample_bucket, trace_tools

KEY = "uncoil_sk_live_eu_abcdefghijklmnop"


class Recorder(UncoilClient):
    def __init__(self, **options):
        super().__init__(api_key=KEY, **options)
        self.sent = []

    def _send_span(self, span):
        self.sent.append(span)


class FakeResponse:
    def __init__(self, status_code):
        self.status_code = status_code


def test_missing_key_explains_the_fix(monkeypatch):
    monkeypatch.delenv("UNCOIL_API_KEY", raising=False)
    seen = []
    UncoilClient(on_error=seen.append)
    assert seen[0].code == "missing_key"
    assert "UNCOIL_API_KEY" in str(seen[0])
    assert isinstance(seen[0], ValueError)  # older code catching ValueError keeps working


FILE_KEY = "uncoil_sk_live_" + "f" * 32
ENV_KEY = "uncoil_sk_live_" + "e" * 32


def test_key_is_read_from_env_files(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("UNCOIL_API_KEY", "")
    monkeypatch.delenv("UNCOIL_API_KEY", raising=False)
    (tmp_path / ".env").write_text(f"OTHER=1\nUNCOIL_API_KEY={ENV_KEY}\n")
    seen = []
    assert UncoilClient(on_error=seen.append).api_key == ENV_KEY
    assert seen == []
    (tmp_path / ".env").write_text(f"UNCOIL_API_KEY={ENV_KEY} # my key\n")
    monkeypatch.setenv("UNCOIL_API_KEY", "")
    assert UncoilClient(on_error=seen.append).api_key == ENV_KEY
    (tmp_path / ".env.local").write_text(f'export UNCOIL_API_KEY="{FILE_KEY}"\n')
    monkeypatch.setenv("UNCOIL_API_KEY", "")
    assert UncoilClient(on_error=seen.append).api_key == FILE_KEY


def test_quoted_env_file_values_drop_trailing_comments(monkeypatch, tmp_path):
    lines = {
        "UNCOIL_API_KEY": f'"{FILE_KEY}" # prod',
        "UNCOIL_HOST": "'https://eu.uncoil.dev' # region",
        "UNCOIL_PROJECT": "demo # comment",
        "UNCOIL_NAME": '"a # b"',
    }
    for name in lines:
        monkeypatch.setenv(name, "")  # empty counts as unset; restored after the test
    (tmp_path / ".env").write_text("".join(f"{k}={v}\n" for k, v in lines.items()))
    uncoil.load_uncoil_env(str(tmp_path))
    assert os.environ["UNCOIL_API_KEY"] == FILE_KEY
    assert os.environ["UNCOIL_HOST"] == "https://eu.uncoil.dev"
    assert os.environ["UNCOIL_PROJECT"] == "demo"
    assert os.environ["UNCOIL_NAME"] == "a # b"


@pytest.mark.parametrize("encoding", ["utf-8-sig", "utf-16", "utf-16-be", "cp1252"])
def test_env_file_saved_by_windows_is_read(monkeypatch, tmp_path, encoding):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("UNCOIL_API_KEY", "")
    text = f"UNCOIL_API_KEY={FILE_KEY}\r\n# \u00e9t\u00e9\r\n"
    (tmp_path / ".env").write_bytes((codecs.BOM_UTF16_BE if encoding == "utf-16-be" else b"") + text.encode(encoding))
    assert UncoilClient(on_error=pytest.fail).api_key == FILE_KEY


def test_odd_bytes_in_an_env_file_never_start_a_line_or_raise(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("UNCOIL_API_KEY", "")
    (tmp_path / ".env").write_bytes(b"# old\x85UNCOIL_API_KEY=commented\nUNCOIL_API_KEY=" + FILE_KEY.encode() + b"\0\n")
    assert UncoilClient(on_error=pytest.fail).api_key == FILE_KEY


def test_missing_key_names_the_folder_and_a_misnamed_file(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("UNCOIL_API_KEY", "")
    seen = []
    UncoilClient(on_error=seen.append)
    assert f"Looked for .env.local and .env in {tmp_path}." in str(seen[0]) and "rename" not in str(seen[0])
    (tmp_path / ".env.txt").write_text(f"UNCOIL_API_KEY={FILE_KEY}\n")
    UncoilClient(on_error=seen.append)
    assert "Found .env.txt there: rename it to .env." in str(seen[1])
    (tmp_path / ".env.local.txt").write_text(f"UNCOIL_API_KEY={FILE_KEY}\n")
    UncoilClient(on_error=seen.append)
    assert "Found .env.local.txt there: rename it to .env.local." in str(seen[2])


@pytest.mark.parametrize("middle", ["\u2022" * 8, "*" * 12, "...", "\u2026"])
def test_a_shortened_key_is_named_as_one_and_never_sent(middle):
    seen = []
    client = UncoilClient(api_key=f"uncoil_sk_live_eu_{middle}82ce", on_error=seen.append)
    assert [e.code for e in seen] == ["masked_key"]
    assert client.api_key == "" and "82ce" not in str(seen[0])


def test_environment_key_wins_over_env_files(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("UNCOIL_API_KEY", ENV_KEY)
    (tmp_path / ".env.local").write_text(f"UNCOIL_API_KEY={FILE_KEY}\n")
    assert UncoilClient(on_error=lambda e: None).api_key == ENV_KEY


def test_traced_function_runs_without_a_key(monkeypatch, capsys):
    monkeypatch.delenv("UNCOIL_API_KEY", raising=False)
    posts = []
    # Clients from earlier tests may still be sending from their own threads.
    earlier = set(threading.enumerate()) - {threading.current_thread()}

    def post(self, *args, **kwargs):
        if threading.current_thread() not in earlier:
            posts.append(args)

    monkeypatch.setattr("httpx.Client.post", post)

    @uncoil.trace_agent()
    def agent(question):
        uncoil.llm_call("hi", "hello", "gpt-4o", 0, 5)
        return f"answer to {question}"

    assert agent("a") == "answer to a"
    assert agent("b") == "answer to b"
    assert posts == []
    assert capsys.readouterr().err.count("No Uncoil API key") == 1


@pytest.mark.parametrize("prefix", ["uncoil_sk_live_", "earlier_sk_live_eu_"])
def test_missing_key_names_the_setting_that_holds_one(monkeypatch, prefix):
    monkeypatch.setenv("UNCOIL_API_KEY", "")
    monkeypatch.setenv("OTHER_VENDOR_KEY", "sk_live_" + "a" * 32)
    seen = []
    UncoilClient(on_error=seen.append)
    assert "OTHER_VENDOR_KEY" not in str(seen[0])
    monkeypatch.setenv("AGENT_TRACE_KEY", prefix + "b" * 32)
    UncoilClient(on_error=seen.append)
    assert "AGENT_TRACE_KEY looks like it holds an Uncoil key" in str(seen[1]) and "b" * 32 not in str(seen[1])


def test_odd_key_is_flagged_without_failing():
    seen = []
    UncoilClient(api_key="sk-openai-123", on_error=seen.append)
    assert seen[0].code == "odd_key"
    assert "quote" not in seen[0].hint and "`uncoil login`" in seen[0].hint


@pytest.mark.parametrize("value", ['"uncoil_sk_live_abc"', "'uncoil_sk_live_abc'", "Bearer uncoil_sk_live_abc"])
def test_odd_key_with_quotes_or_bearer_prefix_says_to_paste_only_the_key(value):
    seen = []
    UncoilClient(api_key=value, on_error=seen.append)
    assert seen[0].code == "odd_key"
    assert "paste only the key itself" in seen[0].hint


def test_a_sample_rate_outside_0_to_1_is_rejected_clearly():
    with pytest.raises(UncoilError, match="0 to 1"):
        UncoilClient(api_key=KEY, sample_rate=2)


def test_rejected_key_is_reported_once():
    seen = []
    client = UncoilClient(api_key=KEY, on_error=seen.append)
    client._check_response(401)
    client._check_response(401)
    client._check_response(200)
    assert [e.code for e in seen] == ["bad_key"]
    assert seen[0].status == 401


def test_network_failure_does_not_raise(monkeypatch):
    seen = []
    client = UncoilClient(api_key=KEY, on_error=seen.append)

    def boom(*a, **k):
        raise OSError("offline")

    client._http = None
    monkeypatch.setattr("uncoil._requests_fallback.post", boom)
    client.ingest(spanType="llm_call", runId="r1")
    client.flush()
    assert seen[0].code == "network"


def test_us_key_without_region_sends_to_the_us_host(monkeypatch):
    for name in ("UNCOIL_REGION", "UNCOIL_HOST"):
        monkeypatch.delenv(name, raising=False)
    urls = []
    monkeypatch.setattr("uncoil._requests_fallback.post", lambda url, **k: urls.append(url) or FakeResponse(200))
    client = UncoilClient(api_key="uncoil_sk_live_us_abcdefghijklmnop", on_error=lambda e: None)
    client._http = None
    client.ingest(spanType="llm_call", runId="r1")
    client.flush()
    assert urls == ["https://us.cloud.uncoil.dev/api/ingest"]


def test_host_from_the_environment_ignores_surrounding_whitespace(monkeypatch):
    monkeypatch.setenv("UNCOIL_HOST", " https://ingest.example.com/ \n")
    client = UncoilClient(api_key=KEY, on_error=lambda e: None)
    assert client.ingest_url == "https://ingest.example.com/api/ingest"
    monkeypatch.setenv("UNCOIL_HOST", "   ")
    assert UncoilClient(api_key=KEY, on_error=lambda e: None).host == UncoilClient.REGION_HOSTS["eu"]


BAD_SETUPS = [
    ({"UNCOIL_HOST": "not a url"}, "bad_host"),
    ({"UNCOIL_HOST": "localhost:3000"}, "bad_host"),
    ({"UNCOIL_REGION": "us"}, "region_mismatch"),
    ({"UNCOIL_HOST": "https://US.cloud.uncoil.dev"}, "region_mismatch"),
    ({"UNCOIL_HOST": "https://us.cloud.uncoil.dev:443"}, "region_mismatch"),
    ({"UNCOIL_HOST": "https://us.cloud.uncoil.dev./api"}, "region_mismatch"),
    ({"UNCOIL_REGION": "mars"}, "bad_region"),
]


@pytest.fixture
def bad_setup(monkeypatch, request):
    for name in ("UNCOIL_REGION", "UNCOIL_HOST", "UNCOIL_DISABLED"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("UNCOIL_API_KEY", KEY)
    env, code = request.param
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    return code


@pytest.mark.parametrize("bad_setup", BAD_SETUPS, indirect=True)
def test_a_wrong_address_or_region_never_stops_the_agent(bad_setup, monkeypatch, capsys):
    requests = []

    # Only clients made here are watched: one from an earlier test may still be sending in the background.
    class Watched(httpx.Client):
        def request(self, *args, **kwargs):
            requests.append(args)

    monkeypatch.setattr("httpx.Client", Watched)

    @uncoil.trace_agent(name="support")
    def agent(question):
        with uncoil.span("lookup", type="tool"):
            return f"answer to {question}"

    assert agent("a") == "answer to a"
    assert agent("b") == "answer to b"
    assert uncoil.flush(5)
    out = capsys.readouterr().err
    assert out.count("Uncoil Warning:") >= 1 and "nothing will be recorded" in out and KEY not in out
    assert requests == []

    seen = []
    client = UncoilClient(on_error=seen.append)
    assert [error.code for error in seen] == [bad_setup]
    # A prompt fallback still works, and a run that asked for the kill switch stops instead of running unchecked.
    assert client.get_prompt("greeting", fallback={"content": "hi"}) == {"content": "hi"}
    for ask in (lambda: client.guard_halt("run-1"), lambda: client.get_prompt("greeting")):
        with pytest.raises(UncoilError) as caught:
            ask()
        assert caught.value.code == bad_setup
    assert requests == []


@pytest.mark.parametrize("bad_setup", BAD_SETUPS, indirect=True)
def test_a_disabled_client_says_nothing_about_a_wrong_setup(bad_setup):
    seen = []
    assert UncoilClient(enabled=False, on_error=seen.append).guard_halt("run-1") == {"halted": False}
    assert seen == []


def test_blank_host_env_falls_back_to_the_region_host(monkeypatch):
    monkeypatch.setenv("UNCOIL_HOST", "   ")
    client = UncoilClient(api_key=KEY)
    assert client.host == "https://eu.cloud.uncoil.dev"


def test_padded_host_is_trimmed(monkeypatch):
    monkeypatch.setenv("UNCOIL_HOST", " https://eu.cloud.uncoil.dev/ \n")
    assert UncoilClient(api_key=KEY).host == "https://eu.cloud.uncoil.dev"


def test_status_codes_map_to_helpful_messages():
    seen = []
    client = UncoilClient(api_key=KEY, on_error=seen.append)
    for status in (403, 429, 503, 422):
        client._check_response(status)
    assert [e.code for e in seen] == ["forbidden", "rate_limited", "server_error", "rejected"]


def test_oversized_span_says_to_send_less_instead_of_updating_the_sdk():
    seen = []
    client = UncoilClient(api_key=KEY, on_error=seen.append)
    client._check_response(413)
    client._check_response(413)
    assert [e.code for e in seen] == ["payload_too_large"]
    assert "capture_content=False" in seen[0].hint
    assert "Update the SDK" not in seen[0].hint
    assert seen[0].status == 413


def test_payment_required_is_reported_once_as_a_plan_limit():
    seen = []
    client = UncoilClient(api_key=KEY, on_error=seen.append)
    client._check_response(402)
    assert [(e.code, e.status) for e in seen] == [("plan_limit", 402)]
    assert "billing page" in seen[0].hint


def test_paused_key_says_how_to_turn_it_back_on_and_other_rejections_pass_the_reason():
    class Body:
        def __init__(self, body):
            self.body = body

        def json(self):
            return self.body

    seen = []
    client = UncoilClient(api_key=KEY, on_error=seen.append)
    client._check_response(403, Body({"error": "This API key was paused.", "code": "key_paused"}))
    client._check_response(422, Body({"error": "spanType is required"}))
    assert seen[0].code == "key_paused"
    assert "Turn it back on" in seen[0].hint
    assert "spanType is required" in str(seen[1])


def test_plan_limit_explains_the_reset_and_upgrade_link(monkeypatch):
    body = {"error": "This project has used its 10,000 free spans for the month.", "code": "plan_limit_reached", "limit": 10000, "retryAfterSeconds": 86400, "upgradeUrl": "https://www.uncoil.dev/pricing"}

    class LimitResponse:
        status_code = 429

        def json(self):
            return body

    seen = []
    client = UncoilClient(api_key=KEY, on_error=seen.append)
    client._http = None
    monkeypatch.setattr("uncoil._requests_fallback.post", lambda *a, **k: LimitResponse())
    monkeypatch.setattr("uncoil.time.time", lambda: 1795176000.0)  # 2026-11-20 12:00 UTC
    client.ingest(spanType="llm_call", runId="r1")
    client.flush()
    assert seen[0].code == "plan_limit_reached"
    assert "10,000 spans" in str(seen[0])
    assert "2026-11-21 12:00 UTC" in seen[0].hint
    assert "https://www.uncoil.dev/pricing" in seen[0].hint
    assert "sample_rate" not in seen[0].hint


def test_sampling_is_stable_and_proportional():
    assert sample_bucket("run-a") == sample_bucket("run-a")
    kept = sum(1 for i in range(2000) if sample_bucket(f"run-{i}") < 0.25)
    assert 0.2 < kept / 2000 < 0.3


def test_sampling_drops_whole_runs_but_keeps_errors():
    dropped = next(r for r in (f"run-{i}" for i in range(100)) if sample_bucket(r) >= 0.5)
    client = Recorder(sample_rate=0.5)
    client.ingest(spanType="llm_call", runId=dropped)
    client.ingest(spanType="llm_call", runId=dropped)
    client.ingest(spanType="error", runId=dropped, errorType="Boom")
    assert [s["spanType"] for s in client.sent] == ["error"]


def test_sample_rate_extremes():
    zero = Recorder(sample_rate=0)
    zero.ingest(spanType="llm_call", runId="x")
    assert zero.sent == []
    full = Recorder()
    full.ingest(spanType="llm_call", runId="x")
    assert len(full.sent) == 1


def test_pii_redaction():
    redact = build_redactor(pii=True)
    out = redact("Mail jane.doe@example.com or call +44 20 7946 0958, card 4242 4242 4242 4242.")
    assert "jane.doe" not in out and "4242" not in out and "7946" not in out


def test_custom_redaction():
    import re
    redact = build_redactor(patterns=[re.compile(r"ACME-\d+"), "secret.word"], fn=str.upper, replacement="X")
    assert redact("ACME-99 and secret.word") == "X AND X"
    assert build_redactor(pii=False) is None


def test_masking_is_on_by_default():
    client = Recorder()
    client.ingest(spanType="llm_call", runId="r", input="bob@example.com paid with 4242 4242 4242 4242")
    assert client.sent[0]["input"] == "[redacted] paid with [redacted]"


def test_card_masking_keeps_the_space_after_the_number():
    redact = build_redactor()
    assert redact("card 4111 1111 1111 1111 expires") == "card [redacted] expires"
    assert redact("card 4111-1111-1111-1111 - ok") == "card [redacted] - ok"
    assert redact("card 4111 1111 1111 1111") == "card [redacted]"


def test_long_numbers_that_are_not_cards_are_kept():
    assert build_redactor()("order 1761400000000 shipped") == "order 1761400000000 shipped"


def test_masking_can_be_turned_off():
    client = Recorder(redact={"pii": False})
    client.ingest(spanType="llm_call", runId="r", input="bob@example.com")
    assert client.sent[0]["input"] == "bob@example.com"


def test_redaction_applies_to_error_messages():
    client = Recorder(redact={"pii": True})
    message = "no account for jane.doe@example.com"
    client.ingest(spanType="error", runId="x", errorType="ValueError", errorMessage=message, stackTrace=f"ValueError: {message}")
    assert client.sent[0]["errorMessage"] == "no account for [redacted]"
    assert client.sent[0]["stackTrace"] == "ValueError: no account for [redacted]"


def test_redaction_applies_to_what_is_sent():
    client = Recorder(redact={"pii": True})
    client.ingest(spanType="llm_call", runId="r", input="hi from bob@example.com", output={"to": "bob@example.com"})
    assert client.sent[0]["input"] == "hi from [redacted]"
    assert "bob@" not in client.sent[0]["output"]


def test_trace_tools_sync_async_and_failures():
    client = Recorder()
    tools = trace_tools({
        "add": lambda a, b: a + b,
        "lookup": None,
    }, client=client)
    assert tools["add"](1, 2) == 3
    assert tools["lookup"] is None

    async def fetch(q):
        return f"found {q}"

    def broken():
        raise RuntimeError("nope")

    traced = trace_tools({"fetch": fetch, "broken": broken}, client=client)
    assert asyncio.run(traced["fetch"]("cats")) == "found cats"
    with pytest.raises(RuntimeError):
        traced["broken"]()
    names = [(s["toolName"], s.get("errorMessage")) for s in client.sent]
    assert ("add", None) in names and ("fetch", None) in names and ("broken", "nope") in names
    # Outside a run every call is a run of its own, closed right after it.
    calls, endings = client.sent[::2], client.sent[1::2]
    assert [s["spanType"] for s in calls] == ["tool_call"] * 3
    assert [s["spanType"] for s in endings] == ["run_end", "run_end", "error"]
    assert [s["runId"] for s in calls] == [s["runId"] for s in endings] and len({s["runId"] for s in calls}) == 3


def test_templates_are_valid_python():
    import pathlib
    import py_compile
    folder = pathlib.Path(__file__).resolve().parent.parent / "templates"
    files = sorted(folder.glob("*.py"))
    assert files, "templates are missing"
    for file in files:
        py_compile.compile(str(file), doraise=True)


def test_templates_import_only_names_the_package_exports():
    import ast
    import pathlib
    import uncoil
    folder = pathlib.Path(__file__).resolve().parent.parent / "templates"
    problems = []
    for file in sorted(folder.glob("*.py")):
        tree = ast.parse(file.read_text())
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom) and node.module and node.module.split(".")[0] == "uncoil":
                problems += [f"{file.name}: from {node.module} import {a.name}" for a in node.names if not hasattr(uncoil, a.name)]
            if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and node.value.id == "uncoil":
                if not hasattr(uncoil, node.attr):
                    problems.append(f"{file.name}: uncoil.{node.attr}")
    assert not problems, problems


def test_templates_are_listed_in_the_readme():
    import pathlib
    folder = pathlib.Path(__file__).resolve().parent.parent / "templates"
    readme = (folder / "README.md").read_text()
    missing = [f.name for f in sorted(folder.glob("*.py")) if f"`{f.name}`" not in readme]
    assert not missing, f"templates missing from templates/README.md: {missing}"


def test_feedback_uses_the_project_id_from_the_environment(monkeypatch):
    import json
    import httpx

    monkeypatch.setenv("UNCOIL_PROJECT_ID", "proj_from_env")
    sent = []
    client = UncoilClient(api_key=KEY)
    client._http = httpx.Client(transport=httpx.MockTransport(lambda request: sent.append(json.loads(request.content)) or httpx.Response(200)))
    client.feedback("trace-1", True)
    assert sent[0]["projectId"] == "proj_from_env"
    assert UncoilClient(api_key=KEY, project_id="proj_given").project_id == "proj_given"


def test_span_timestamps_are_utc_without_deprecation_warnings():
    import re
    import warnings

    client = Recorder()
    with warnings.catch_warnings():
        warnings.simplefilter("error", DeprecationWarning)
        client.ingest(spanType="llm_call", runId="r1")
    assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z", client.sent[0]["createdAt"])


def test_prompt_and_feedback_errors_say_how_to_fix_them(capsys):
    class NotFound:
        status_code = 404
        text = "not found"

    class Http:
        def get(self, *a, **k):
            return NotFound()

    client = UncoilClient(api_key=KEY)
    client._http = Http()
    with pytest.raises(UncoilError) as caught:
        client.get_prompt("support-reply", environment="staging")
    assert "404" in str(caught.value)
    assert "'support-reply'" in str(caught.value) and "'staging'" in str(caught.value)
    assert "Prompts page" in str(caught.value)

    client.feedback("trace-1", True)
    warning = capsys.readouterr().err
    assert "project_id=" in warning and "UncoilClient" in warning
    assert "dashboard URL" in warning and "project settings" in warning


class _StubHttp:
    def __init__(self, statuses):
        self.statuses = list(statuses)
        self.posts = 0
        self.retry_after = "9"

    def post(self, url, headers=None, json=None):
        self.posts += 1
        response = FakeResponse(self.statuses.pop(0))
        response.headers = {"Retry-After": self.retry_after}
        return response


def _client_with(statuses, monkeypatch):
    seen, waits = [], []
    monkeypatch.setattr(uncoil.time, "sleep", waits.append)
    client = UncoilClient(api_key=KEY, on_error=seen.append)
    client._http = _StubHttp(statuses)
    return client, seen, waits


def test_span_is_retried_once_after_a_503(monkeypatch):
    client, seen, waits = _client_with([503, 202], monkeypatch)
    client._post_span({"spanId": "s1"})
    assert client._http.posts == 2
    assert seen == []
    assert waits == [5.0]


def test_two_503s_report_one_server_error_and_stop(monkeypatch):
    client, seen, waits = _client_with([503, 503, 202], monkeypatch)
    client._post_span({"spanId": "s1"})
    assert client._http.posts == 2
    assert [e.code for e in seen] == ["server_error"]
    assert len(waits) == 1


def test_next_span_waits_out_a_429_retry_after(monkeypatch):
    client, seen, waits = _client_with([429, 202], monkeypatch)
    client._post_span({"spanId": "s1"})
    assert client._http.posts == 1 and waits == []
    client._post_span({"spanId": "s2"})
    assert client._http.posts == 2
    assert len(waits) == 1 and 0 < waits[0] <= 9


def test_429_retry_after_can_be_an_http_date(monkeypatch):
    from email.utils import formatdate
    import time as real_time
    client, seen, waits = _client_with([429, 202], monkeypatch)
    client._http.retry_after = formatdate(real_time.time() + 8, usegmt=True)
    client._post_span({"spanId": "s1"})
    client._post_span({"spanId": "s2"})
    assert len(waits) == 1 and 5 < waits[0] <= 8


def test_negative_or_non_finite_numbers_are_cleaned_before_sending():
    seen = []
    client = Recorder(on_error=seen.append)
    client.ingest(runId="r1", name="a", latencyMs=-5, costUsd=float("nan"))
    client.ingest(runId="r1", name="b", latencyMs=float("inf"), costUsd=-1)
    client.ingest(runId="r1", name="c", latencyMs=120, costUsd=0.5)
    a, b, c = client.sent
    assert a["latencyMs"] == 0 and "costUsd" not in a and a["metadata"]["costUnknown"] is True
    assert b["latencyMs"] == 0 and "costUsd" not in b
    assert c["latencyMs"] == 120 and c["costUsd"] == 0.5 and "costUnknown" not in c["metadata"]
    assert [e.code for e in seen] == ["bad_number"]


def test_negative_token_and_timing_counts_are_dropped_before_sending():
    seen = []
    client = Recorder(on_error=seen.append)
    client.ingest(runId="r1", name="a", latencyMs=10, inputTokens=-3, outputTokens=float("nan"), ttftMs=-1, retryCount=2)
    a = client.sent[0]
    assert "inputTokens" not in a and "outputTokens" not in a and "ttftMs" not in a
    assert a["retryCount"] == 2 and a["latencyMs"] == 10
    assert [e.code for e in seen] == ["bad_number"]


class Wire:
    """Real client with only the network call replaced, so nothing can leave the process."""
    def __init__(self, monkeypatch):
        self.sent = []
        monkeypatch.setattr("uncoil._requests_fallback.post", lambda url, **kw: self.sent.append(url))


@pytest.mark.parametrize("env,option,disabled", [("1", None, True), ("TRUE", None, True), (None, False, True), ("1", True, False), ("maybe", None, False)])
def test_disabled_switch_sends_nothing_but_still_runs_the_code(monkeypatch, env, option, disabled):
    wire = Wire(monkeypatch)
    monkeypatch.delenv("UNCOIL_DISABLED", raising=False)
    if env is not None:
        monkeypatch.setenv("UNCOIL_DISABLED", env)
    errors = []
    client = UncoilClient(api_key=KEY, project_id="p", on_error=errors.append, **({} if option is None else {"enabled": option}))
    client._http = None
    with uncoil.span("agent", client=client):
        result = 42
    client.feedback("trace_1", True)
    client.score("trace_1", "quality", 0.9)
    assert client.flush(30)
    assert result == 42
    assert (wire.sent == []) is disabled
    assert errors == []


def test_disabled_client_without_a_key_does_not_warn(monkeypatch):
    wire = Wire(monkeypatch)
    monkeypatch.delenv("UNCOIL_API_KEY", raising=False)
    errors = []
    client = UncoilClient(enabled=False, on_error=errors.append)
    with uncoil.span("agent", client=client):
        pass
    assert wire.sent == [] and errors == []


class PostingClient(UncoilClient):
    def __init__(self, status, **options):
        super().__init__(api_key=KEY, **options)
        self.status = status
        self._http = None

    def _post_span(self, span):
        self._http = type("Http", (), {"post": lambda _s, *a, **k: FakeResponse(self.status)})()
        super()._post_span(span)


def test_debug_prints_sent_dropped_and_status_without_the_key(monkeypatch, capsys):
    monkeypatch.delenv("UNCOIL_DEBUG", raising=False)
    quiet = PostingClient(200, on_error=lambda e: None)
    quiet._post_span({"spanType": "tool", "toolName": "search", "input": "secret text"})
    assert capsys.readouterr().err == ""

    monkeypatch.setenv("UNCOIL_DEBUG", "1")
    client = PostingClient(200, sample_rate=0.0, keep_errors=False, on_error=lambda e: None)
    client._post_span({"spanType": "tool", "toolName": "search", "input": "secret text"})
    client.ingest(spanType="tool", toolName="lookup", runId="r1", input="secret text")
    err = capsys.readouterr().err
    assert "dropped span 'lookup': run not kept by sampling" in err
    assert 'Uncoil debug: ingest responded with status 200' in err
    assert KEY not in err and "secret text" not in err


def test_debug_option_overrides_the_environment(monkeypatch, capsys):
    monkeypatch.setenv("UNCOIL_DEBUG", "1")
    off = PostingClient(200, debug=False, on_error=lambda e: None)
    off._post_span({"spanType": "tool", "toolName": "search"})
    assert capsys.readouterr().err == ""


def test_memory_stays_bounded_when_the_host_never_answers():
    release = threading.Event()
    posts = []

    class Hanging:
        def post(self, *a, **k):
            posts.append(1)
            release.wait(180)
            return FakeResponse(200)

    seen = []
    client = UncoilClient(api_key=KEY, on_error=seen.append)
    client._http = Hanging()
    threads_before = threading.active_count()
    tracemalloc.start()
    before = tracemalloc.get_traced_memory()[0]
    try:
        for _ in range(200_000):
            client.ingest(spanType="llm_call", runId="r", input="x")
        grown = tracemalloc.get_traced_memory()[0] - before
        assert client._queue.qsize() <= client.MAX_QUEUED_SPANS
        assert len(posts) <= client.MAX_SENDERS
        assert any(e.code == "queue_full" for e in seen)
        assert grown < 50 * 1024 * 1024
    finally:
        tracemalloc.stop()
        release.set()
    assert client.flush(timeout=30)
    assert threading.active_count() <= threads_before + client.MAX_SENDERS

@pytest.mark.parametrize("env", [
    {"UNCOIL_HOST": "not a url"},
    {"UNCOIL_REGION": "us"},
    {"UNCOIL_REGION": "mars"},
])
def test_shared_client_with_a_bad_setup_keeps_the_app_running_and_warns_once(monkeypatch, capsys, env):
    monkeypatch.setattr(uncoil, "_default_client", None)
    monkeypatch.delenv("UNCOIL_REGION", raising=False)
    monkeypatch.delenv("UNCOIL_HOST", raising=False)
    monkeypatch.setenv("UNCOIL_API_KEY", KEY)
    for name, value in env.items():
        monkeypatch.setenv(name, value)
    sent = []
    monkeypatch.setattr(UncoilClient, "_send_span", lambda self, span: sent.append(span))

    @uncoil.observe(name="a")
    def work():
        return 7

    assert work() == 7
    assert work() == 7
    warnings = [line for line in capsys.readouterr().err.splitlines() if line.startswith("Uncoil Warning:")]
    assert len(warnings) == 1
    assert KEY not in warnings[0]
    assert "nothing will be recorded" in warnings[0]
    assert sent == []


ABANDONED = """
import gc, sys, threading
import uncoil

class Client(uncoil.UncoilClient):
    sent = []

    def _post_span(self, span):
        self.sent.append(span)
        return True

client = Client(api_key="uncoil_sk_live_eu_abcdefghijklmnop", spool=False, failure_links=False)

def step():
    with uncoil.span("left", client=client):
        yield

@uncoil.trace_agent(client=client, name="left")
def agent_stream():
    yield

@uncoil.trace_agent(client=client, name="left")
def returned_stream():
    return (letter for letter in "ab")

steps, read = step, True

def abandon():
    # The error and this frame refer to each other, so only the garbage collector can end the step.
    stream = steps()
    if read:
        next(stream)
    try:
        raise ValueError
    except ValueError as error:
        kept = error
"""


def run_script(code, first=""):
    env = {**os.environ, "PYTHONPATH": os.pathsep.join(path for path in sys.path if path)}
    done = subprocess.run([sys.executable, "-c", first + ABANDONED + code], env=env, capture_output=True, text=True, timeout=60)
    assert done.returncode == 0, f"exit code {done.returncode}: {done.stderr[-2000:]}"
    return done.stdout.split()


@pytest.mark.parametrize("left", ["step, True", "agent_stream, True", "returned_stream, True", "returned_stream, False"])
@pytest.mark.parametrize("threshold", [50, 97])
def test_a_step_ended_by_the_garbage_collector_does_not_crash_python(threshold, left):
    # Up to Python 3.11 this ended the whole process: the collector ran in the middle of setting a context variable.
    assert run_script(f"""
@uncoil.trace_agent(client=client)
def agent():
    return "x"

steps, read = {left}
gc.set_threshold({threshold})
for _ in range(400):
    abandon()
    agent()
gc.collect()
print(client.flush(), sum(span["toolName"] == "left" for span in client.sent))
""") == ["True", "400"]


def test_reading_a_variable_in_the_garbage_collector_does_not_bring_back_a_freed_value():
    # Up to Python 3.11 a read in the middle of a reset kept the old value in the variable's cache after it was freed.
    assert run_script("""
import contextvars, weakref
from uncoil._collecting import Var

var, others = Var("var", default=None), [Var(f"other-{number}", default=None) for number in range(6)]

class Garbage:
    pass

def use():
    for other in others:
        other.set(1)
    left_over = 0
    for threshold in (31, 53, 97, 211):
        gc.set_threshold(threshold)
        for _ in range(10_000):
            garbage = Garbage()
            garbage.me = garbage
            weakref.finalize(garbage, var.get)
            undo = var.set(Garbage())
            var.reset(undo)
            del undo
            left_over += var.get() is not None
    print(left_over)

contextvars.Context().run(use)
""") == ["0"]


def test_a_step_ended_by_the_garbage_collector_never_waits_for_a_lock_its_thread_holds():
    assert run_script("""
def work():
    abandon()
    with client._sender_lock:
        gc.collect()

gc.disable()
thread = threading.Thread(target=work, daemon=True)
thread.start()
thread.join(10)
print(thread.is_alive())
sys.stdout.flush()
if not thread.is_alive():
    print(client.flush(), len(client.sent))
""") == ["False", "True", "1"]


def test_a_step_ended_by_the_garbage_collector_leaves_the_open_step_alone():
    assert run_script("""
gc.disable()
abandon()
with uncoil.span("open", client=client):
    before = uncoil.current_run_id(), uncoil.current_span_id()
    gc.collect()
    print(before == (uncoil.current_run_id(), uncoil.current_span_id()))
print(uncoil.current_run_id(), uncoil.current_span_id())
""") == ["True", "unknown", "None"]

def test_a_step_ended_by_the_garbage_collector_stays_with_its_own_client_and_run():
    # The interrupted code belongs to somebody else: its client may record text that this one keeps out.
    assert run_script("""
gc.disable()
private = Client(api_key="uncoil_sk_live_eu_abcdefghijklmnop", failure_links=False, capture_content=False)
private.sent = []

@uncoil.trace_agent(client=private, end_user_id="ann")
def first():
    stream = lookup("private words")
    next(stream)
    kept.append(stream)

def lookup(question):
    with uncoil.span("lookup", input=question):
        yield

@uncoil.trace_agent(client=client, end_user_id="bob")
def second():
    kept[0] = [kept[0], kept]
    kept.append(kept[0])
    kept[0].append(kept[0])
    del kept[:]
    gc.collect()

kept = []
first()
second()
uncoil.flush()
print([span["toolName"] for span in client.sent], *[(span["toolName"], span["endUserId"], span.get("input")) for span in private.sent if span["toolName"] == "lookup"], sep="|")
""") == "['second']|('lookup',|'ann',|'')".replace(",|", ", ").split()


def test_a_task_keeps_its_step_limit_when_the_garbage_collector_ends_the_agent_that_started_it():
    assert run_script("""
import asyncio

@uncoil.trace_agent(client=client, max_steps=3)
async def agent(go, started):
    started.append(asyncio.ensure_future(child(go)))
    waiting = asyncio.get_running_loop().create_future()
    waiting.itself = [waiting]
    await waiting

async def child(go):
    await go.wait()
    for number in range(9):
        try:
            with uncoil.span("work"):
                pass
        except uncoil.StepLimitError:
            return print("stopped", number)

async def main():
    go, started = asyncio.Event(), []
    asyncio.ensure_future(agent(go, started))
    await asyncio.sleep(0)
    await asyncio.sleep(0)
    gc.collect()
    go.set()
    await started[0]

gc.disable()
asyncio.run(main())
""") == ["stopped", "3"]


def test_overlapping_generators_leave_no_run_behind():
    assert run_script("""
@uncoil.observe(name="numbers", client=client)
def numbers():
    with uncoil.span("inner", client=client):
        yield from range(2)

def plain():
    with uncoil.span("plain", client=client):
        yield from range(2)

list(zip(plain(), plain()))
list(zip(numbers(), numbers()))
gc.collect()
print(uncoil.current_run_id(), uncoil.current_span_id())
""") == ["unknown", "None"]

def test_a_finished_agent_is_not_current_any_more_while_a_stream_it_opened_is_still_open():
    assert run_script("""
def words():
    with uncoil.span("words"):
        yield from "ab"

@uncoil.trace_agent(client=client)
def agent():
    stream = words()
    next(stream)
    return stream

stream = agent()
print(uncoil.current_run_id(), uncoil.current_span_id())
other = Client(api_key="uncoil_sk_live_eu_abcdefghijklmnop", failure_links=False)
other.sent = []

@uncoil.trace_agent(client=other)
def next_agent():
    list(stream)
    with uncoil.span("own"):
        pass

next_agent()
print(uncoil.current_run_id(), uncoil.current_span_id(), uncoil.flush())
print(*sorted(span["toolName"] for span in client.sent), "-", *sorted(span["toolName"] for span in other.sent))
print(len({span["runId"] for span in client.sent}), next(span for span in other.sent if span["toolName"] == "next_agent").get("parentSpanId"))
""") == "unknown None unknown None True agent words - next_agent own 1 None".split()


def test_an_error_handler_can_wait_for_a_thread_that_records_steps():
    assert run_script("""
def handler(error):
    thread = threading.Thread(target=lambda: client.ingest(spanType="tool", toolName="from handler"))
    thread.start()
    thread.join(5)
    print(error.code, thread.is_alive())

client.on_error = handler
client._put_in_queue = lambda span, put=client._put_in_queue: uncoil.UncoilError("queue_full", "", "") if span["toolName"] == "left" else put(span)
gc.disable()
abandon()
with client._sender_lock:
    gc.collect()
print(client.flush(5))
""") in (["queue_full", "False", "True"], ["True", "queue_full", "False"])


def test_many_agent_calls_in_one_thread_keep_nothing_from_earlier_calls():
    # A worker or notebook calls agents for days without leaving the context they started in.
    assert run_script("""
from uncoil._collecting import _Entry

@uncoil.trace_agent(client=client, session_id="s")
def agent():
    with uncoil.span("inner"):
        return other()

@uncoil.trace_agent(client=client)
def other():
    return "x"

@uncoil.trace_agent(client=client)
async def waits():
    return agent()

@uncoil.trace_agent(client=client)
async def streams():
    yield agent()

async def main():
    await waits()
    async for _ in streams():
        pass

uncoil.kill_agent("killed")

@uncoil.trace_agent(client=client, name="killed", guard="safe")
def killed():
    pass

def kept(times):
    for _ in range(times):
        agent()
        try: killed()
        except uncoil.GuardStopError: pass
        asyncio.run(main())
    gc.collect()
    return sum(type(thing) is _Entry for thing in gc.get_objects())

few = kept(5)
print(kept(50) <= few + 3)  # the sender has a few of its own, which come and go
""", first="import asyncio, gc") == ["True"]


@pytest.mark.parametrize("read", ["stream = words(); next(stream)", "stream = returned(); next(stream)", "stream = returned()", "stream = words(); next(stream); os.fork() and os.wait()", "list(words())"])
def test_a_stream_still_half_read_when_the_program_ends_gets_one_end(read):
    if "fork" in read and not hasattr(os, "fork"): pytest.skip("Windows cannot fork")
    assert run_script(f"""
client._post_span = lambda span, write=os.write: write(1, (span["spanType"] + " ").encode()) or True

@uncoil.trace_agent(client=client)
def words():
    yield 1
    yield 2

@uncoil.trace_agent(client=client)
def returned():
    return (word for word in "ab")

{read}
""", first="import os") == ["run_end"]


def test_flush_works_when_gevent_has_replaced_the_queue():
    assert run_script("""
@uncoil.trace_agent(client=client)
def agent():
    return "x"

agent()
print(uncoil.flush(), len(client.sent))
""", first="from gevent import monkey; monkey.patch_all()") == ["True", "1"]


def test_the_user_name_and_password_in_an_address_are_masked():
    login = ":".join(("app", "pw-1"))
    assert uncoil._payload({"db": f"postgres://{login}@db.example.com:5432/x"}) == '{"db": "postgres://[redacted]@db.example.com:5432/x"}'
    for text in ("http://localhost:3000/a", "https://example.com:8080/@user", "https://example.com/a:b@c"):
        assert uncoil._payload(text) == text


class _Outage:
    """A local Uncoil that answers 503 until ``up`` is set, and always for the span named ``broken``. With ``up`` None it does not answer yet."""

    def __init__(self, monkeypatch, wait=30.0):
        import http.server
        outage = self
        self.up, self.requests, self.stored, self.errors = False, 0, set(), []

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_POST(self):
                name = json.loads(self.rfile.read(int(self.headers["Content-Length"]))).get("toolName")
                outage.requests += 1
                while outage.up is None:
                    time.sleep(0.01)
                taken = outage.up and name != "broken"
                if taken:
                    outage.stored.add(name)
                self.send_response(202 if taken else 503)
                self.send_header("Retry-After", "0")
                self.send_header("Content-Length", "0")
                self.end_headers()

            def log_message(self, *args):
                pass

        self.server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        monkeypatch.setattr(UncoilClient, "FIRST_OUTAGE_PAUSE_SECONDS", 0.1)
        monkeypatch.setattr(UncoilClient, "MAX_OUTAGE_PAUSE_SECONDS", 0.4)
        monkeypatch.setattr(UncoilClient, "MAX_OUTAGE_WAIT_SECONDS", wait)
        self.client = UncoilClient(api_key=KEY, host=f"http://127.0.0.1:{self.server.server_port}", on_error=self.errors.append, spool=False)

    def step(self, name, **fields):
        self.client.ingest(**{"spanType": "tool_call", "runId": "r1", "toolName": name, **fields})


@pytest.fixture
def outage(monkeypatch):
    made = []

    def make(**options):
        made.append(_Outage(monkeypatch, **options))
        return made[-1]

    yield make
    for one in made:
        one.server.shutdown()
        one.server.server_close()


def test_steps_are_kept_through_an_outage_with_few_requests(outage):
    down = outage()
    for i in range(200):
        down.step(f"s{i}")
        time.sleep(0.01)
    assert down.stored == set() and down.requests < 100
    down.up = True
    assert down.client.flush(20)
    assert len(down.stored) == 200
    assert [e.code for e in down.errors] == ["server_error"] and "tried again" in down.errors[0].hint


def test_an_outage_that_lasts_too_long_is_given_up_on(outage, monkeypatch):
    down = outage(wait=1.0)
    for i in range(50):
        down.step(f"old{i}")
    assert down.client.flush(20)
    assert [e.code for e in down.errors] == ["server_error", "outage"]
    monkeypatch.setattr(UncoilClient, "OUTAGE_FLUSH_WAIT_SECONDS", 0.2)
    down.step("old")
    started = time.monotonic()
    assert not down.client.flush(None) and time.monotonic() - started < 1  # it does not wait out a long outage
    down.up = True
    down.step("new")
    monkeypatch.setattr(UncoilClient, "OUTAGE_FLUSH_WAIT_SECONDS", 60.0)
    assert down.client.flush(20)
    assert "new" in down.stored and not any(name[3:].isdigit() for name in down.stored)


def test_one_step_that_always_fails_does_not_hold_back_the_others(outage):
    down = outage()
    down.up = True
    down.step("broken")
    for i in range(100):
        down.step(f"s{i}")
        time.sleep(0.02)
    assert down.client.flush(20)
    assert len(down.stored) == 100


def test_good_steps_arrive_on_time_when_one_in_ten_always_fails(outage, monkeypatch):
    down = outage()
    monkeypatch.setattr(UncoilClient, "FIRST_OUTAGE_PAUSE_SECONDS", 20.0)
    monkeypatch.setattr(UncoilClient, "MAX_OUTAGE_PAUSE_SECONDS", 20.0)
    down.up = True
    for i in range(200):
        down.step("broken" if i % 10 == 7 else f"s{i}")
        time.sleep(0.01)
    deadline = time.monotonic() + 5
    while len(down.stored) < 180 and time.monotonic() < deadline:
        time.sleep(0.05)
    assert len(down.stored) == 180


def test_a_web_request_that_flushes_does_not_wait_for_the_next_try(outage, monkeypatch):
    down = outage()
    monkeypatch.setattr(UncoilClient, "FIRST_OUTAGE_PAUSE_SECONDS", 3.0)
    for i in range(3):
        down.step(f"s{i}")
        started = time.monotonic()
        assert not down.client.flush()
        assert time.monotonic() - started < 1
    down.up = True
    assert down.client.flush(20) and len(down.stored) == 3


def test_an_outage_keeps_a_limited_amount_of_text_in_memory(outage, monkeypatch):
    monkeypatch.setattr(UncoilClient, "MAX_WAITING_CHARS", 100_000)
    down = outage()
    down.step("first")
    down.step("second")
    while not down.client._outage_tries:
        time.sleep(0.01)
    for i in range(50):
        down.step(f"s{i}", input="x" * 9_000)
    assert down.client._unsent_chars <= 100_000
    assert "queue_full" in [e.code for e in down.errors]
    down.up = True
    assert down.client.flush(20) and len(down.stored) >= 10
    assert down.client._unsent_chars == 0


@pytest.mark.parametrize("limit", ["MAX_QUEUED_SPANS", "MAX_WAITING_CHARS"])
def test_a_burst_keeps_the_end_of_the_run_and_says_how_many_steps_it_lost(outage, monkeypatch, limit):
    monkeypatch.setattr(UncoilClient, limit, 10 if limit == "MAX_QUEUED_SPANS" else 100_000)
    monkeypatch.setattr(UncoilClient, "MIN_LIMITED_SPANS", 5)
    down = outage()
    down.up = None  # answers once it is set
    for i in range(50):
        down.step(f"s{i}", input="x" * 9_000)
    down.step("end", spanType="run_end", parentSpanId=None)
    assert [e.code for e in down.errors] == ["queue_full"] and "very many steps" in down.errors[0].hint
    down.up = True
    assert down.client.flush(20)
    lost = 51 - len(down.stored)
    assert "end" in down.stored and lost > 20
    assert [e.code for e in down.errors] == ["queue_full"] * 2 and f"{lost} spans were not sent" in str(down.errors[1])


def test_the_exit_tries_once_more_and_does_not_wait_out_an_outage(outage, monkeypatch):
    down = outage()
    monkeypatch.setattr(UncoilClient, "FIRST_OUTAGE_PAUSE_SECONDS", 20.0)
    monkeypatch.setattr(UncoilClient, "MAX_OUTAGE_PAUSE_SECONDS", 20.0)
    monkeypatch.setattr(uncoil, "_live_clients", lambda: [down.client])
    down.step("s1")
    down.step("second")
    while not down.client._outage_tries:
        time.sleep(0.01)
    started = time.monotonic()
    uncoil._flush_at_exit()
    assert time.monotonic() - started < 2 and down.stored == set()
    assert down.errors[-1].code == "unsent_at_exit"
    down.up = True
    uncoil._flush_at_exit()
    assert down.stored == {"s1", "second"}


class AgentError(Exception):
    pass


def test_a_broken_stderr_leaves_the_agents_own_error_and_its_step_alone(monkeypatch):
    class Broken:
        def write(self, text): raise BrokenPipeError("nobody reads this")
        def isatty(self): return True

    client = Recorder(project_id="p1")
    monkeypatch.setattr(sys, "stderr", Broken())

    @uncoil.trace_agent(client)
    def agent(fails):
        if fails: raise AgentError("handled by the app")
        return "done"

    with pytest.raises(AgentError):
        agent(True)
    assert agent(False) == "done"
    client.feedback("run", float("nan"))
    monkeypatch.setattr(sys, "stderr", None)
    UncoilClient(api_key="", host="not an address")
    assert [step["spanType"] for step in client.sent] == ["error", "run_end"]


def test_an_error_or_value_that_cannot_be_read_does_not_replace_the_apps_own():
    class Unreadable(Exception):
        def __str__(self): raise KeyError("no text")
        def __getattr__(self, name): raise LookupError(name)

    class Odd:
        def __str__(self): raise KeyError("no text")
        __repr__ = __str__

    client = Recorder(keep_errors=True)

    @uncoil.observe(type="tool", client=client)
    def tool(value, error=None):
        if error: raise error
        return value

    @uncoil.trace_agent(client, guard=uncoil.GuardPolicy(max_steps=50))
    def agent(error):
        assert type(tool(Odd())) is Odd
        tool("x", error)

    error = Unreadable()
    with pytest.raises(Unreadable) as caught:
        agent(error)
    assert caught.value is error
    assert [(step["spanType"], step.get("errorMessage")) for step in client.sent] == [("tool", None), ("tool", "Unreadable"), ("error", "Unreadable")]

    def call(model, token): raise error
    with pytest.raises(Unreadable):
        client.orchestrate(uncoil.RuntimePolicy(), call, "m")


@pytest.mark.skipif(not hasattr(signal, "SIGALRM"), reason="needs signals")
def test_a_time_limit_that_ends_in_the_sdks_own_code_still_reaches_the_app():
    def too_late(number, frame): raise TimeoutError("the app's own limit")

    client = Recorder(redact={"fn": lambda text: signal.raise_signal(signal.SIGALRM) or text}, on_error=lambda error: signal.raise_signal(signal.SIGALRM))
    before = signal.signal(signal.SIGALRM, too_late)
    try:
        with pytest.raises(TimeoutError):
            with uncoil.span("lookup", client=client, input="question"):
                pass
        with pytest.raises(TimeoutError):
            client._report(UncoilError("x", "x", "x"))
    finally:
        signal.signal(signal.SIGALRM, before)
    assert uncoil.current_run_id() == "unknown"


def test_a_few_large_steps_at_once_are_all_sent_when_uncoil_answers(outage, monkeypatch):
    monkeypatch.setattr(UncoilClient, "MAX_WAITING_CHARS", 100_000)
    down = outage()
    down.up = None
    for i in range(50): down.step(f"s{i}", input="x" * 9_000)
    down.up = True
    assert down.client.flush(20) and len(down.stored) == 50 and not down.errors


@pytest.mark.parametrize("patch", ["from gevent import monkey; monkey.patch_all()", "import eventlet; eventlet.monkey_patch()"])
def test_the_end_of_a_program_with_green_threads_prints_nothing_of_ours(patch):
    pytest.importorskip(patch.split()[1].rstrip(";"))
    env = {**os.environ, "PYTHONPATH": os.pathsep.join(path for path in sys.path if path), "UNCOIL_DISABLED": "1"}
    done = subprocess.run([sys.executable, "-W", "ignore", "-c", f"{patch}; import uncoil"], env=env, capture_output=True, text=True, timeout=60)
    assert done.returncode == 0 and "uncoil" not in done.stderr


def test_no_test_can_reach_the_live_site():
    import socket
    with pytest.raises(OSError, match="tried to reach"): socket.create_connection(("eu.cloud.uncoil.dev", 443), timeout=1)
