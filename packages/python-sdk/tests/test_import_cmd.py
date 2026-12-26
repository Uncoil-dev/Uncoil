import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest
from test_ingest_wire import KEY, problem

from uncoil import import_cmd
from uncoil.__main__ import main

CSV = "﻿timestamp,model,input_tokens,output_tokens,cost\n2026-12-01T10:00:00Z,gpt-4o,10,5,0.001\n,gpt-4o-mini,3,1,\n2026-12-01,,7,2,0.5\n"


@pytest.fixture
def usage_csv(tmp_path):
    (tmp_path / "usage.csv").write_text(CSV, encoding="utf-8")
    return str(tmp_path / "usage.csv")


@pytest.fixture
def server():
    received, statuses = [], []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            invalid = self.path == "/api/ingest" and problem(body)
            status = statuses.pop(0) if statuses else (400 if invalid or self.headers.get("Authorization") != f"Bearer {KEY}" else 200)
            received.append(body if self.path == "/api/ingest" else (self.path, body))
            self.send_response(status)
            self.send_header("Content-Length", "2")
            self.end_headers()
            self.wfile.write(b"{}")

    httpd = HTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    yield f"http://127.0.0.1:{httpd.server_port}", received, statuses
    httpd.shutdown()
    thread.join()


def test_maps_usage_rows_like_the_typescript_cli(usage_csv):
    rows = import_cmd.parse_gateway_export(open(usage_csv, encoding="utf-8").read())
    spans = [import_cmd.map_usage_row(row, i) for i, row in enumerate(rows)]
    first = spans[0]
    # Same id as the TypeScript CLI for this row, so importing a file with either CLI does not duplicate runs.
    assert first["spanId"] == first["runId"] == "import_usage_d4bc6964fd7f5a21"
    assert first["modelId"] == "gpt-4o" and first["inputTokens"] == 10 and first["outputTokens"] == 5 and first["costUsd"] == 0.001
    assert first["createdAt"] == "2026-12-01T10:00:00.000Z"
    assert "costUsd" not in spans[1] and "createdAt" not in spans[1]
    assert spans[2] is None


def test_dry_run_counts_without_a_key(usage_csv, monkeypatch, capsys):
    monkeypatch.delenv("UNCOIL_API_KEY", raising=False)
    assert main(["import", usage_csv, "--format", "usage-csv", "--dry-run"]) == 0
    assert capsys.readouterr().out.strip() == "Dry run: 2 of 3 rows would be imported, 1 skipped (no request id or model)."


def test_sends_rows_that_pass_the_ingest_checks(usage_csv, server, capsys):
    host, received, _ = server
    assert main(["import", usage_csv, "--format", "usage-csv", "--key", KEY, "--host", host]) == 0
    assert capsys.readouterr().out.strip() == "Imported 2 of 3 rows, 1 skipped (no request id or model)."
    assert [s["modelId"] for s in received] == ["gpt-4o", "gpt-4o-mini"]
    assert received[1]["latencyMs"] == 0 and received[1]["input"] == ""


@pytest.mark.parametrize("status,message", [(401, "rejected the API key (HTTP 401)"), (429, "rate limiting this key (HTTP 429). Stopped after 0 rows")])
def test_stops_on_a_rejected_or_rate_limited_key(usage_csv, server, capsys, status, message):
    host, received, statuses = server
    statuses.append(status)
    assert main(["import", usage_csv, "--format", "usage-csv", "--key", KEY, "--host", host]) == 1
    assert message in capsys.readouterr().err
    assert len(received) == 1


def test_unknown_formats_are_refused(usage_csv, capsys):
    assert main(["import", usage_csv, "--format", "parquet"]) == 2
    assert "--format parquet is not supported" in capsys.readouterr().err


GATEWAY_ROWS = [
    {"request_id": "req_1", "model": "gpt-4o", "prompt_tokens": 12, "completion_tokens": 4, "latency": 830, "cost": 0.002, "status": 500,
     "created_at": "2026-12-01T10:00:00Z", "user_id": "u_9", "properties": {"Session-Id": "s_1", "team": "search"},
     "request_body": {"messages": [{"role": "user", "content": "hi"}]}, "response_body": {"error": "boom"}},
    {"id": "req_2", "request_body": '{"model": "gpt-4o-mini"}', "response_body": "ok", "prompt_tokens": "3"},
    {"model": "gpt-4o", "prompt_tokens": 1},
]


@pytest.mark.parametrize("text", [
    json.dumps(GATEWAY_ROWS),
    json.dumps({"data": GATEWAY_ROWS}),
    json.dumps({"rows": GATEWAY_ROWS}),
    "\n".join(json.dumps(row) for row in GATEWAY_ROWS) + "\n",
])
def test_reads_every_gateway_json_shape(text):
    assert import_cmd.parse_gateway_export("\ufeff" + text) == GATEWAY_ROWS


def test_reads_a_gateway_csv_with_bodies_as_json_text():
    text = 'request_id,model,prompt_tokens,request_body\nreq_3,gpt-4o,7,"{""messages"": []}"\n'
    span = import_cmd.map_gateway_row(import_cmd.parse_gateway_export(text)[0])
    assert span["spanId"] == "import_req_3" and span["inputTokens"] == 7 and span["input"] == {"messages": []}


def test_maps_langfuse_and_langsmith_steps_like_the_typescript_cli():
    root = import_cmd.map_langfuse_row({"id": "o1", "traceId": "t1", "type": "SPAN", "name": "agent", "startTime": "2026-12-01T10:00:00.000Z", "endTime": "2026-12-01T10:00:02.000Z", "sessionId": "s1"})
    llm = import_cmd.map_langfuse_row({"id": "o2", "trace_id": "t1", "parent_observation_id": "o1", "type": "GENERATION", "model": "gpt-4o", "usage_details": {"input": 30, "output": 7},
                                       "cost_details": {"total": 0.0004}, "level": "ERROR", "status_message": "rate limited"})
    assert root["runId"] == llm["runId"] == "import_langfuse_t1" and root["traceName"] == "agent" and root["latencyMs"] == 2000 and root["sessionId"] == "s1"
    assert llm["parentSpanId"] == root["spanId"] and llm["spanType"] == "llm_call" and llm["inputTokens"] == 30 and llm["costUsd"] == 0.0004 and llm["errorMessage"] == "rate limited"
    tool = import_cmd.map_langsmith_row({"id": "r2", "trace_id": "r1", "parent_run_id": "r1", "run_type": "tool", "name": "search", "session_id": "project-1", "start_time": "2026-12-01T10:00:00.250",
                                         "end_time": "2026-12-01T10:00:01", "error": "Timeout", "extra": {"metadata": {"thread_id": "th-1", "ls_provider": "openai"}}})
    assert tool["spanId"] == "import_langsmith_r2" and tool["parentSpanId"] == "import_langsmith_r1" and tool["toolName"] == "search" and tool["createdAt"] == "2026-12-01T10:00:00.250Z"
    assert tool["latencyMs"] == 750 and tool["sessionId"] == "th-1" and tool["metadata"] == {"thread_id": "th-1", "step": "search", "source": "langsmith-import"}
    unnamed = import_cmd.map_langfuse_row({"id": "o3", "name": None, "type": None, "startTime": "2026-12-01 10:00:00"})
    assert "traceName" not in unnamed and unnamed["createdAt"] == "2026-12-01T10:00:00.000Z" and unnamed["metadata"] == {"source": "langfuse-import"}
    assert import_cmd.map_langsmith_row({"run_type": "llm"}) is None and len(import_cmd.parse_gateway_export('{"runs": [{"id": "a"}, {"id": "b"}]}')) == 2


@pytest.mark.parametrize("raw", ["2026-12-01T10:00:00Z", "2026-12-01T10:00:00+0000", "2026-12-01T10:00:00+00:00", "2026-12-01T12:00:00+02:00",
                                 "2026-12-01T12:00:00+0200", "2026-12-01T12:00:00+02", "2026-12-01T10:00:00.0000000Z", "2026-12-01T10:00:00.1234567891+0000", "2026-12-01t10:00:00z"])
def test_timestamps_with_any_offset_or_fraction_keep_their_time(raw):
    assert import_cmd._iso(raw) == ("2026-12-01T10:00:00.123Z" if ".1234" in raw else "2026-12-01T10:00:00.000Z")
    span = import_cmd.map_langfuse_row({"id": "o", "startTime": raw, "endTime": "2026-12-01T10:00:01.5+0000"})
    assert span["createdAt"] == import_cmd._iso(raw)


def test_date_only_timestamps_are_not_read_as_offsets():
    assert import_cmd._iso("2026-12-01") == "2026-12-01T00:00:00.000Z"


def test_maps_portkey_logs_like_the_typescript_cli():
    log = {"id": "log-1", "trace_id": "tr-1", "ai_org": "openai", "ai_model": "gpt-4o", "req_units": 40, "res_units": 8,
           "cost": 0.25, "response_time": 912, "response_status_code": 500, "metadata": {"_user": "user-3", "feature": "search"}}
    span = import_cmd.map_portkey_row(log)
    assert span["spanId"] == "import_portkey_log-1" and span["runId"] == "import_portkey_tr-1" and span["costUsd"] == 0.0025
    assert span["inputTokens"] == 40 and span["outputTokens"] == 8 and span["latencyMs"] == 912 and span["endUserId"] == "user-3"
    assert span["errorType"] == "http_error" and span["tags"] == ["portkey-import"]
    assert span["metadata"] == {"feature": "search", "provider": "openai", "source": "portkey-import"}
    assert import_cmd.map_portkey_row({"ai_model": "gpt-4o"}) is None


def test_reads_a_helicone_csv_keyed_by_response_id_with_its_session_property():
    text = 'response_id,request_properties,request_user_id,model,latency\n"resp-1","{""Helicone-Session-Id"":""sess-4"",""team"":""x""}","u-1","gpt-4o","300"\n'
    span = import_cmd.map_gateway_row(import_cmd.parse_gateway_export(text)[0])
    assert span["runId"] == "import_resp-1" and span["sessionId"] == "sess-4" and span["endUserId"] == "u-1"
    assert span["metadata"] == {"team": "x", "source": "gateway-import"}


def test_maps_gateway_rows_like_the_typescript_cli():
    first, second, third = (import_cmd.map_gateway_row(row) for row in GATEWAY_ROWS)
    assert first["runId"] == "import_req_1" and first["modelId"] == "gpt-4o" and first["latencyMs"] == 830
    assert first["sessionId"] == "s_1" and first["endUserId"] == "u_9" and first["createdAt"] == "2026-12-01T10:00:00.000Z"
    assert first["metadata"] == {"team": "search", "source": "gateway-import"}
    assert first["errorType"] == "http_error" and first["errorMessage"] == "Request failed with status 500"
    assert second["modelId"] == "gpt-4o-mini" and second["inputTokens"] == 3 and "errorType" not in second
    assert third is None


def test_gateway_json_is_the_default_format(tmp_path, server, capsys):
    host, received, _ = server
    (tmp_path / "export.json").write_text(json.dumps(GATEWAY_ROWS), encoding="utf-8")
    assert main(["import", str(tmp_path / "export.json"), "--key", KEY, "--host", host]) == 0
    assert capsys.readouterr().out.strip() == "Imported 2 of 3 rows, 1 skipped (no request id or model)."
    assert [s["spanId"] for s in received] == ["import_req_1", "import_req_2"]


@pytest.fixture
def content_off(tmp_path, monkeypatch):
    """The switch saved in the working folder's env file. Set first, so that what the command reads from the file is undone after the test."""
    monkeypatch.setenv("UNCOIL_CAPTURE_CONTENT", "")
    (tmp_path / ".env.local").write_text("UNCOIL_CAPTURE_CONTENT=false\n")
    monkeypatch.chdir(tmp_path)


@pytest.mark.parametrize("fmt, row", [
    ("gateway-json", {"id": "g1", "model": "gpt-4o", "request": {"messages": [{"role": "user", "content": "PRIVATE"}]}, "response": "PRIVATE", "prompt_tokens": 12}),
    ("portkey-json", {"id": "p1", "ai_model": "gpt-4o", "request": "PRIVATE", "response": "PRIVATE", "req_units": 12}),
    ("langfuse-json", {"id": "o1", "type": "GENERATION", "input": "PRIVATE", "output": "PRIVATE", "level": "ERROR", "statusMessage": "PRIVATE", "usage": {"input": 12}}),
    ("langsmith-json", {"id": "r1", "run_type": "llm", "inputs": {"q": "PRIVATE"}, "outputs": {"a": "PRIVATE"}, "error": "PRIVATE", "prompt_tokens": 12}),
])
def test_rows_are_sent_without_their_text_when_content_is_off(tmp_path, server, content_off, fmt, row):
    host, received, _ = server
    (tmp_path / "export.json").write_text(json.dumps([row]), encoding="utf-8")
    assert main(["import", str(tmp_path / "export.json"), "--format", fmt, "--key", KEY, "--host", host]) == 0
    assert [(s["inputTokens"], s["input"], s["output"], s["metadata"]["contentRecorded"]) for s in received] == [(12, "", "", False)]
    assert "PRIVATE" not in json.dumps(received)


def _otlp(spans_per_trace):
    spans = [{"traceId": f"t{t}", "spanId": f"s{t}_{i}", "name": "step"} for t, n in enumerate(spans_per_trace) for i in range(n)]
    return {"resourceSpans": [{"resource": {"attributes": []}, "scopeSpans": [{"scope": {"name": "app"}, "spans": spans}]}]}


@pytest.fixture
def otlp_file(tmp_path):
    (tmp_path / "traces.json").write_text(json.dumps(_otlp([150, 3])), encoding="utf-8")
    return str(tmp_path / "traces.json")


def test_counts_and_batches_otlp_like_the_typescript_cli():
    doc = _otlp([150, 3])
    assert import_cmd.count_otlp(doc) == (153, 2)
    batches = import_cmd.batch_otlp(doc)
    assert [import_cmd.count_otlp(b)[0] for b in batches] == [100, 53]
    assert batches[1]["resourceSpans"][0]["scopeSpans"][0]["scope"] == {"name": "app"}


def test_otlp_dry_run_counts_spans_and_traces(otlp_file, monkeypatch, capsys):
    monkeypatch.delenv("UNCOIL_API_KEY", raising=False)
    assert main(["import", otlp_file, "--format", "otlp-json", "--dry-run"]) == 0
    assert capsys.readouterr().out.strip() == "Dry run: 153 spans in 2 traces would be imported."


def test_otlp_posts_batches_to_the_otel_endpoint(otlp_file, server, capsys):
    host, received, _ = server
    assert main(["import", otlp_file, "--format", "otlp-json", "--key", KEY, "--host", host]) == 0
    assert capsys.readouterr().out.strip() == "Imported 153 of 153 spans (2 traces)."
    assert [(path, import_cmd.count_otlp(body)[0]) for path, body in received] == [("/api/otel", 100), ("/api/otel", 53)]


@pytest.mark.parametrize("extra", [[], ["--dry-run"]])
def test_otlp_files_are_refused_when_content_is_off(otlp_file, server, capsys, content_off, extra):
    host, received, _ = server
    assert main(["import", otlp_file, "--format", "otlp-json", "--key", KEY, "--host", host, *extra]) == 1
    assert "UNCOIL_CAPTURE_CONTENT=true" in capsys.readouterr().err
    assert received == []


def test_otlp_stops_on_a_rejected_key(otlp_file, server, capsys):
    host, received, statuses = server
    statuses.append(403)
    assert main(["import", otlp_file, "--format", "otlp-json", "--key", KEY, "--host", host]) == 1
    assert "rejected the API key (HTTP 403)" in capsys.readouterr().err
    assert len(received) == 1


def test_otlp_protobuf_files_get_a_clear_error(tmp_path, capsys):
    (tmp_path / "traces.pb").write_bytes(b"\x0a\x8f\x01\xff\xfe")
    assert main(["import", str(tmp_path / "traces.pb"), "--format", "otlp-json", "--dry-run"]) == 1
    assert "protobuf files are not supported" in capsys.readouterr().err
