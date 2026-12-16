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


def make_client(project_id="proj_123"):
    client = UncoilClient(api_key=KEY, project_id=project_id)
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


def test_missing_project_id_warns_and_sends_nothing(posts, capsys):
    client = make_client(project_id=None)
    client.feedback("trace_1", True)
    client.score("trace_1", "accuracy", 1)
    assert posts == []
    assert "project_id is required" in capsys.readouterr().out


def test_failed_request_warns_without_raising(monkeypatch, capsys):
    def boom(*a, **k):
        raise OSError("offline")

    monkeypatch.setattr("uncoil._requests_fallback.post", boom)
    make_client().score("trace_1", "accuracy", 1)
    assert "Failed to record evaluation signal: OSError" in capsys.readouterr().out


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
