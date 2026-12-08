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
            status = statuses.pop(0) if statuses else (400 if problem(body) or self.headers.get("Authorization") != f"Bearer {KEY}" else 200)
            received.append(body)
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
    rows = import_cmd.parse_csv_file(usage_csv)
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


def test_other_formats_point_to_the_typescript_cli(usage_csv, capsys):
    assert main(["import", usage_csv, "--format", "otlp-json"]) == 2
    assert "not supported yet in Python" in capsys.readouterr().err
