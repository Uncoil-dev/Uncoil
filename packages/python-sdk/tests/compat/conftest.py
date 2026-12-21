"""Fixtures for the framework compatibility suites: a mock model provider and a validating ingest server."""
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

import uncoil
from uncoil import UncoilClient

from mock_provider import MockProvider
from test_ingest_wire import problem

KEY = "uncoil_sk_live_xxxxxxxxxxxx"


class Ingest:
    """A local ingest route that applies the same field checks as the real one and keeps every span."""

    def __init__(self):
        self.received, self.rejected = [], []
        ingest = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                error = problem(body) if self.headers.get("Authorization") == f"Bearer {KEY}" else "unauthorized"
                (ingest.rejected if error else ingest.received).append({"error": error, **body} if error else body)
                payload = json.dumps({"error": error} if error else {"ok": True}).encode()
                self.send_response(400 if error else 200)
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.host = f"http://127.0.0.1:{self.server.server_port}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def of_type(self, kind):
        return [s for s in self.received if s["spanType"] == kind]

    def runs(self):
        grouped = {}
        for span in self.received:
            grouped.setdefault(span["runId"], []).append(span)
        return grouped

    def single_run(self):
        runs = self.runs()
        assert len(runs) == 1, f"expected one run, got {len(runs)}: {[[s['spanType'] for s in r] for r in runs.values()]}"
        return next(iter(runs.values()))

    def check_tree(self, spans):
        """Every span has a unique id, and every parent id points at a span of the same run."""
        ids = [s["spanId"] for s in spans]
        assert len(ids) == len(set(ids)), "duplicate span ids"
        for span in spans:
            if span.get("parentSpanId"):
                assert span["parentSpanId"] in ids, f"orphan span {span.get('toolName') or span.get('modelId')}"


@pytest.fixture
def ingest():
    ingest = Ingest()
    yield ingest
    ingest.server.shutdown()
    ingest.server.server_close()


@pytest.fixture
def provider():
    with MockProvider() as mock:
        yield mock


@pytest.fixture
def client(ingest):
    problems = []
    client = UncoilClient(api_key=KEY, host=ingest.host, capture_content=True, on_error=lambda e: problems.append(e.code))
    client.problems = problems
    yield client
    client.flush(10)


@pytest.fixture(autouse=True)
def clean_auto_patches():
    yield
    uncoil.uninit()
