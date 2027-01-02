import pytest
from uncoil import UncoilClient

KEY = "uncoil_sk_live_eu_abcdefghijklmnop"


@pytest.fixture
def posts(monkeypatch):
    """Record every feedback request sent through the requests fallback."""
    sent = []

    def fake_post(url, **kwargs):
        sent.append({"url": url, **kwargs})

    monkeypatch.setattr("uncoil._requests_fallback.post", fake_post)
    return sent


def make_client(project_id="proj_123", **options):
    client = UncoilClient(api_key=KEY, project_id=project_id, **options)
    client._http = None
    return client


@pytest.mark.parametrize(
    "value, kind",
    [(True, "thumb"), (False, "thumb"), (4, "star"), (3.5, "star"), ("too slow", "text")],
)
def test_feedback_infers_kind_from_value(posts, value, kind):
    make_client().feedback("trace_1", value)
    body = posts[0]["json"]
    assert body["kind"] == kind
    assert body["value"] == value
    assert body["traceId"] == "trace_1"


def test_score_posts_name_value_and_data_type(posts):
    make_client().score("trace_1", "accuracy", 0.9, data_type="numeric")
    call = posts[0]
    assert call["url"].endswith("/api/feedback")
    body = call["json"]
    assert body["projectId"] == "proj_123"
    assert body["name"] == "accuracy"
    assert body["value"] == 0.9
    assert body["dataType"] == "numeric"


def test_text_is_masked_like_prompts_and_answers_and_categories_are_not(posts):
    client = make_client(redact={"patterns": ["ACME-7788"]})
    text = "ACME-7788 of bob@example.com is wrong"
    client.feedback("trace_1", text, reason=text, comment=text)
    client.score("trace_1", "note", text, comment=text)
    client.score("trace_1", "customer", "ACME-7788", data_type="categorical")
    assert client.flush(5)
    masked = "[redacted] of [redacted] is wrong"
    assert {body.get("name"): (body["value"], body.get("reason"), body.get("comment")) for body in (call["json"] for call in posts)} == {
        None: (masked, masked, masked), "note": (masked, None, masked), "customer": ("ACME-7788", None, None)}


def test_feedback_is_still_sent_when_the_redact_function_removes_all_of_its_text(posts):
    make_client(redact={"fn": lambda text: ""}).feedback("trace_1", "too slow", comment="too slow")
    assert (posts[0]["json"]["value"], posts[0]["json"]["comment"]) == ("[not recorded]", "")  # the server refuses an empty value


def test_missing_project_id_warns_and_sends_nothing(posts, capsys):
    client = make_client(project_id=None)
    client.feedback("trace_1", True)
    client.score("trace_1", "accuracy", 1)
    assert posts == []
    assert "project_id is required" in capsys.readouterr().err


def test_failed_request_warns_without_raising(monkeypatch, capsys):
    def boom(*a, **k):
        raise OSError("offline")

    monkeypatch.setattr("uncoil._requests_fallback.post", boom)
    make_client().score("trace_1", "accuracy", 1)
    assert "Failed to record evaluation signal: OSError" in capsys.readouterr().err


@pytest.mark.parametrize("bad", [float("nan"), float("inf"), float("-inf")])
def test_non_finite_value_is_reported_once_and_not_sent(posts, bad):
    errors = []
    client = UncoilClient(api_key=KEY, project_id="proj_123", on_error=errors.append)
    client._http = None
    client.feedback("trace_1", bad)
    client.score("trace_1", "accuracy", bad)
    assert posts == []
    assert [e.code for e in errors] == ["bad_score_value"]


@pytest.mark.parametrize("ok", [0, -1, True, "fine"])
def test_finite_numbers_booleans_and_strings_are_sent(posts, ok):
    make_client().score("trace_1", "accuracy", ok)
    assert posts[0]["json"]["value"] == ok
    assert posts[0]["json"]["dataType"] == {bool: "boolean", int: "numeric", str: "text"}[type(ok)]


def test_optional_fields_are_omitted_without_losing_zero_or_false(posts):
    client = make_client()
    client.score("t", "accuracy", 0)
    client.feedback("t", False)
    assert [post["json"]["value"] for post in posts] == [0, False]
    assert all(None not in post["json"].values() for post in posts)


@pytest.mark.parametrize("status", [201, 403, 422, 500])
def test_feedback_status_is_reported(status):
    from types import SimpleNamespace
    errors = []
    client = UncoilClient(api_key=KEY, project_id="p", on_error=errors.append)
    client._http = SimpleNamespace(post=lambda *a, **kw: SimpleNamespace(status_code=status))
    client.score("t", "accuracy", 0)
    client.feedback("t", False)
    expected = [] if status == 201 else [("score_failed", status), ("feedback_failed", status)]
    assert [(e.code, e.status) for e in errors] == expected

def test_immediate_signals_wait_for_ingest(monkeypatch):
    import threading
    from types import SimpleNamespace
    from uncoil import flush
    entered, release = threading.Event(), threading.Event()
    signals = []
    class Transport:
        def post(self, url, **kw):
            if url.endswith("/api/ingest"):
                entered.set()
                assert release.wait(5)
            else:
                signals.append(kw["json"])
            return SimpleNamespace(status_code=201)
    client = UncoilClient(api_key=KEY, project_id="p", spool=False)
    client._http = Transport()
    client.ingest(runId="ordering-test", spanId="root", spanType="run_end")
    try:
        assert entered.wait(2)
        client.score("ordering-test", "correct", False)
        client.score("ordering-test", "correct", True)
        client.feedback("ordering-test", 0)
        assert signals == []
        assert not client.flush(0.01)
    finally:
        release.set()
    assert flush(3)
    assert [s["value"] for s in signals if "name" in s] == [False, True]
    assert [s["value"] for s in signals if "name" not in s] == [0]

def test_targeted_span_waits_and_unrelated_scopes_do_not():
    import threading
    from types import SimpleNamespace
    entered, release = threading.Event(), threading.Event()
    sent = []
    class Transport:
        def post(self, url, **kw):
            body = kw["json"]
            if url.endswith("/api/ingest"):
                if body["spanId"] == "child":
                    entered.set()
                    assert release.wait(5)
            else:
                sent.append(body)
            return SimpleNamespace(status_code=201)
    writer = UncoilClient(api_key=KEY, project_id="p", spool=False)
    scorer = UncoilClient(api_key=KEY, project_id="p", spool=False)
    other = UncoilClient(api_key=KEY + "x", project_id="p", spool=False)
    project = UncoilClient(api_key=KEY, project_id="other", spool=False)
    for c in (writer, scorer, other, project):
        c._http = Transport()
    writer.ingest(runId="targeted", spanId="root", spanType="run_end")
    writer.ingest(runId="targeted", spanId="child", parentSpanId="root", spanType="tool")
    try:
        assert entered.wait(2)
        scorer.feedback("targeted", False, span_id="child")
        scorer.feedback("historical", True)
        other.feedback("targeted", True)
        project.feedback("targeted", True)
        assert len(sent) == 3
        assert not scorer.flush(0.01)
    finally:
        release.set()
    assert scorer.flush(3) and writer.flush(3)
    assert sent[-1]["spanId"] == "child"


@pytest.mark.parametrize("status", [403, 422, 500, None])
def test_failed_ingest_releases_waiting_signal_once(status):
    import threading
    from types import SimpleNamespace
    entered, release = threading.Event(), threading.Event()
    errors, sent = [], []
    class Transport:
        def post(self, url, **kw):
            if url.endswith("/api/ingest"):
                entered.set()
                assert release.wait(5)
                if status is None:
                    raise TimeoutError()
                return SimpleNamespace(status_code=status)
            sent.append(kw)
            return SimpleNamespace(status_code=201)
    sdk = UncoilClient(api_key=KEY, project_id="p", spool=False, on_error=errors.append)
    sdk._http = Transport()
    sdk.MAX_OUTAGE_WAIT_SECONDS = 0  # give up after the first timeout
    sdk.ingest(runId="failed", spanId="root", spanType="run_end")
    try:
        assert entered.wait(2)
        sdk.score("failed", "ok", False)
        sdk.score("failed", "ok", True)
    finally:
        release.set()
    assert sdk.flush(3)
    assert not sent
    assert [e.code for e in errors].count("score_failed") == 2

def test_ingest_retry_and_feedback_rejections_do_not_repeat(monkeypatch):
    import threading
    from types import SimpleNamespace
    entered, release = threading.Event(), threading.Event()
    attempts, errors = [], []
    class Transport:
        def post(self, url, **kw):
            attempts.append((url, kw["json"]))
            if url.endswith("/api/ingest"):
                entered.set()
                assert release.wait(5)
                return SimpleNamespace(status_code=503 if len(attempts) == 1 else 201, headers={})
            return SimpleNamespace(status_code=422 if kw["json"]["value"] is False else 429)
    monkeypatch.setattr("uncoil._retry_after_seconds", lambda *args: 0)
    sdk = UncoilClient(api_key=KEY, project_id="p", spool=False, on_error=errors.append)
    sdk._http = Transport()
    sdk.ingest(runId="retry", spanId="root", spanType="run_end")
    try:
        assert entered.wait(2)
        sdk.score("retry", "ok", False)
        sdk.score("retry", "ok", True)
    finally:
        release.set()
    assert sdk.flush(3)
    assert [url.rsplit("/", 1)[-1] for url, _ in attempts] == ["ingest", "ingest", "feedback", "feedback"]
    assert [body["value"] for url, body in attempts if url.endswith("/api/feedback")] == [False, True]
    assert any(e.code == "score_failed" and e.status == 422 for e in errors)


def test_queue_full_and_shutdown_drain_without_orphaning_signals(monkeypatch):
    import threading
    from types import SimpleNamespace
    from uncoil import _flush_at_exit
    entered, release = threading.Event(), threading.Event()
    signals, errors = [], []
    class Transport:
        def post(self, url, **kw):
            if url.endswith("/api/ingest"):
                entered.set()
                assert release.wait(5)
            else:
                signals.append(kw["json"])
            return SimpleNamespace(status_code=201)
    monkeypatch.setattr(UncoilClient, "MAX_QUEUED_SPANS", 1)
    monkeypatch.setattr(UncoilClient, "MAX_EXTRA_RUN_ENDS", 0)
    sdk = UncoilClient(api_key=KEY, project_id="p", spool=False, on_error=errors.append)
    sdk._http = Transport()
    sdk.ingest(runId="one", spanId="one", spanType="run_end")
    try:
        assert entered.wait(2)
        sdk.ingest(runId="two", spanId="two", spanType="run_end")
        sdk.ingest(runId="three", spanId="three", spanType="run_end")
        sdk.feedback("one", False)
        assert not sdk.flush(0.01)
    finally:
        release.set()
    _flush_at_exit(3)
    assert sdk.flush(0)
    assert len(signals) == 1
    assert any(e.code == "queue_full" for e in errors)


def test_many_runs_and_disabled_client():
    from types import SimpleNamespace
    sent = []
    class Transport:
        def post(self, url, **kw):
            sent.append((url, kw["json"]))
            return SimpleNamespace(status_code=201)
    sdk = UncoilClient(api_key=KEY, project_id="p", spool=False)
    sdk._http = Transport()
    for i in range(100):
        sdk.ingest(runId=str(i), spanId=str(i), spanType="run_end")
        sdk.score(str(i), "ok", True)
    assert sdk.flush(5)
    assert len(sent) == 200
    assert len({body["traceId"] for url, body in sent if url.endswith("/api/feedback")}) == 100
    disabled = UncoilClient(api_key=KEY, project_id="p", enabled=False, spool=False)
    disabled._http = Transport()
    disabled.ingest(runId="disabled", spanType="run_end")
    disabled.score("disabled", "ok", True)
    assert disabled.flush(0) and len(sent) == 200

@pytest.mark.parametrize("delay", [0.2, 2.0])
def test_flush_deadline_includes_feedback_after_ingest(delay):
    import threading
    from types import SimpleNamespace
    ingest_release, signal_entered, signal_release = threading.Event(), threading.Event(), threading.Event()
    class Transport:
        def post(self, url, **kw):
            if url.endswith("/api/ingest"):
                assert ingest_release.wait(5)
            else:
                signal_entered.set()
                assert signal_release.wait(5)
            return SimpleNamespace(status_code=201)
    sdk = UncoilClient(api_key=KEY, project_id="p", spool=False)
    sdk._http = Transport()
    timer = threading.Timer(delay, ingest_release.set)
    timer.start()
    sdk.ingest(runId="delay", spanId="root", spanType="run_end")
    sdk.feedback("delay", False)
    try:
        assert not sdk.flush(0.01)
        assert signal_entered.wait(4)
        assert not sdk.flush(0.01)
    finally:
        ingest_release.set()
        signal_release.set()
        timer.join()
    assert sdk.flush(3)
    from uncoil import flush
    assert flush(3)

def test_replayed_span_gates_feedback_without_spooling_signals(tmp_path, monkeypatch):
    import json
    import os
    import threading
    from types import SimpleNamespace
    from uncoil.spool import Spool
    entered, release = threading.Event(), threading.Event()
    spool = Spool.create(KEY, str(tmp_path))
    span = {"runId": "replay", "spanId": "root", "spanType": "run_end"}
    spool.write("root", json.dumps(span))
    os.rename(spool.file, spool.file.replace(f".{os.getpid()}.", ".999999999."))
    calls = []
    class Transport:
        def post(self, url, **kw):
            if url.endswith("/api/ingest"):
                entered.set()
                assert release.wait(5)
            calls.append(url.rsplit("/", 1)[-1])
            return SimpleNamespace(status_code=201)
    monkeypatch.setattr("uncoil.httpx.Client", lambda **kw: Transport())
    sdk = UncoilClient(api_key=KEY, project_id="p", spool=str(tmp_path))
    try:
        assert entered.wait(2)
        sdk.feedback("replay", False)
        assert not sdk.flush(0.01)
    finally:
        release.set()
    assert sdk.flush(3)
    assert calls == ["ingest", "feedback"]
    assert list(tmp_path.iterdir()) == []

@pytest.mark.parametrize("scenario", ["first", "partial", "sender", "submit"])
def test_thread_start_failure_recovers_without_stranded_work(scenario):
    import subprocess
    import sys
    import textwrap

    script = textwrap.dedent("""
        import sys
        import threading
        from types import SimpleNamespace
        from unittest.mock import patch
        import uncoil
        from uncoil import _signals

        scenario = sys.argv[1]
        errors, posts = [], []
        entered, release = threading.Event(), threading.Event()

        class Transport:
            def post(self, url, **kwargs):
                if url.endswith("/api/ingest"):
                    entered.set()
                    assert release.wait(5)
                posts.append(url.rsplit("/", 1)[-1])
                return SimpleNamespace(status_code=201)

        c = uncoil.UncoilClient(
            api_key="uncoil_sk_live_eu_abcdefghijklmnop",
            project_id="proj_test", host="http://127.0.0.1:1",
            spool=False, flush_on_exit=False, on_error=errors.append,
        )
        c._http = Transport()
        start = threading.Thread.start
        started = []
        def fail_start(thread):
            if scenario == "partial" and len(started) < 2:
                start(thread)
                started.append(thread)
                return
            raise RuntimeError("cannot start thread")

        if scenario in ("first", "partial"):
            key = _signals.scope(c.host, c.project_id, c.api_key, "run")
            ticket = _signals.register(key, "root", True)
            try:
                with patch.object(threading.Thread, "start", fail_start):
                    for _ in range(3):
                        c.score("run", "ok", False)
                assert c.flush(.05)
                assert not c._signals
                assert not _signals._scores
                assert len(started) == (2 if scenario == "partial" else 0)
                assert _signals._worker_count == len(started)
                assert len(errors) == 3
                assert all(e.code == "score_failed" for e in errors)
                assert not posts
            finally:
                _signals.settle(key, ticket, True)
            assert not _signals._runs
            key = _signals.scope(c.host, c.project_id, c.api_key, "recovery")
            ticket = _signals.register(key, "root", True)
            c.score("recovery", "ok", True)
            _signals.settle(key, ticket, True)
            assert c.flush(3)
            assert posts == ["feedback"]
            assert not c._signals and not _signals._scores and not _signals._runs
        elif scenario == "submit":
            key = _signals.scope(c.host, c.project_id, c.api_key, "run")
            ticket = _signals.register(key, "root", True)
            try:
                with patch.object(_signals, "submit", side_effect=RuntimeError("submission failed")):
                    c.score("run", "ok", False)
                assert c.flush(.05)
                assert not c._signals and not _signals._scores
                assert len(errors) == 1 and errors[0].code == "score_failed"
                assert not posts
            finally:
                _signals.settle(key, ticket, True)
            c.score("historical", "ok", True)
            assert c.flush(3) and posts == ["feedback"]
        else:
            with patch.object(threading.Thread, "start", fail_start):
                for _ in range(3):
                    c.ingest(runId="run", spanId="root", spanType="run_end")
            assert c.flush(.05)
            assert not _signals._runs and not c._signals
            assert len(errors) == 1
            assert not posts
            try:
                c.ingest(runId="recovery", spanId="root", spanType="run_end")
                assert entered.wait(2)
                c.score("recovery", "ok", True)
                assert not c.flush(.01)
            finally:
                release.set()
            assert c.flush(3)
            assert posts == ["ingest", "feedback"]
            assert not _signals._runs and not _signals._scores and not c._signals
    """)
    result = subprocess.run([sys.executable, "-c", script, scenario], capture_output=True, text=True, timeout=15)
    assert result.returncode == 0, result.stdout + result.stderr


def test_scope_uses_process_local_credential_identity():
    import weakref
    from uncoil import _signals
    args = ("host", "project", "fixture", "run")
    first = _signals.scope(*args)
    assert first == _signals.scope(*args)
    assert first != _signals.scope("host", "project", "other", "run")
    assert "fixture" not in repr(first)
    handle = weakref.ref(first[2])
    del first
    assert handle() is None
    assert "fixture" not in _signals._identities
