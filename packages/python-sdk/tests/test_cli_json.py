import json

import pytest

from uncoil.__main__ import main as cli_main
from uncoil.init_cmd import detect_project

KEY = "uncoil_sk_live_eu_xxxxxxxxxxxx"


def run(capsys, *argv):
    code = cli_main(list(argv))
    captured = capsys.readouterr()
    return code, captured.out, captured.err


@pytest.fixture
def offline(monkeypatch):
    """Every request answers 401, so each command fails the same way."""
    monkeypatch.setattr("uncoil.doctor._request", lambda *a, **k: 401)
    monkeypatch.setattr("uncoil.doctor._get_json", lambda *a, **k: None)
    monkeypatch.setattr("uncoil.status._request", lambda *a, **k: (401, ""), raising=False)


def test_usage_mistakes_print_one_error_object_and_exit_2(capsys):
    for argv in (["status", "--json", "--nope"], ["topics", "--json", "--region", "mars"], ["tail", "--json", "--key"]):
        with pytest.raises(SystemExit) as exited:
            cli_main(argv)
        out = capsys.readouterr()
        assert exited.value.code == 2, argv
        assert out.err == ""
        assert json.loads(out.out)["error"]["code"] == "usage"


def test_usage_mistakes_without_json_stay_on_stderr(capsys):
    with pytest.raises(SystemExit) as exited:
        cli_main(["status", "--nope"])
    out = capsys.readouterr()
    assert exited.value.code == 2 and out.out == "" and "--nope" in out.err


def test_failed_commands_keep_stdout_to_one_json_document(offline, capsys):
    for argv in (["status"], ["test-trace"], ["doctor"]):
        code, out, _ = run(capsys, *argv, "--json", "--key", KEY)
        body = json.loads(out)
        assert code == 1, argv
        assert body["ok"] is False and body["error"]["message"], argv


def test_failed_fetch_commands_use_the_shared_error_shape(monkeypatch, capsys):
    def boom(*a, **k):
        raise RuntimeError("Could not reach the host.")

    monkeypatch.setattr("uncoil.topics.fetch_topics", boom)
    code, out, err = run(capsys, "topics", "--json")
    assert code == 1 and err == ""
    assert json.loads(out) == {"ok": False, "error": {"code": "topics_failed", "message": "Could not reach the host."}}


def test_init_json_prints_the_detected_project_or_the_error_shape(tmp_path, capsys):
    code, out, err = run(capsys, "init", str(tmp_path), "--json")
    assert code == 1 and err == ""
    assert json.loads(out)["error"]["code"] == "no_project"

    (tmp_path / "requirements.txt").write_text("openai\n")
    code, out, err = run(capsys, "init", str(tmp_path), "--json")
    assert code == 0 and err == ""
    assert json.loads(out) == {"ok": True, **detect_project(tmp_path)}


def test_login_json_keeps_progress_off_stdout(monkeypatch, tmp_path, capsys):
    pytest.importorskip("cryptography")
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr("uncoil.login.time.sleep", lambda s: None)

    def post(url, body):
        if url.endswith("/start"):
            return 200, {"deviceCode": "d", "userCode": "ABCD", "verificationUrl": "https://example.test/cli", "expiresAt": 9e15, "interval": 0}, None
        return 200, {"status": "denied"}, None

    monkeypatch.setattr("uncoil.login._post", post)
    code, out, err = run(capsys, "login", "--json", "--no-browser")
    assert code == 1
    assert json.loads(out)["error"]["code"] == "login_failed"
    assert json.loads(err.splitlines()[0])["event"] == "waiting"
