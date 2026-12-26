import hashlib
import json
import os
import subprocess
import sys

AGENT = """
import os, sys, uncoil
from uncoil.recent_runs import remember_run
os.chdir(sys.argv[1])
for run in sys.argv[2:]: remember_run(run)
"""
READ = "import json; from uncoil.recent_runs import recent_runs; print(json.dumps(recent_runs()))"


def test_keeps_each_agents_runs_apart_and_stays_small(tmp_path):
    root = os.path.realpath(tmp_path)
    for app in ("support", "billing"):
        os.makedirs(os.path.join(root, app, "src"))
        open(os.path.join(root, app, "pyproject.toml"), "w").close()

    def python(folder, *args):
        env = {**os.environ, "HOME": root, "USERPROFILE": root}
        return subprocess.run([sys.executable, "-c", *args], cwd=os.path.join(root, folder), env=env, capture_output=True, text=True, check=True).stdout
    # The agent changes directory before its first step.
    python("support", AGENT, os.path.join(root, "billing"), "run_1", "run_2", "run_1")
    assert json.loads(python("support/src", READ)) == [["run_2", "run_1"], False]
    assert json.loads(python("billing", READ)) == [[], False]
    # The TypeScript SDK's test holds the same file name, so either SDK's setup check finds the other's runs.
    path = os.path.join(root, ".uncoil", "runs", hashlib.sha256(os.path.join(root, "support").encode()).hexdigest()[:16] + ".txt")
    with open(path) as file:
        assert file.read() == "run_1\nrun_2\n"
    python("support", "from uncoil.recent_runs import remember_run\nfor i in range(3000): remember_run(f\"run_{i}_{'x' * 60}\")")
    newest = json.loads(python("support", READ))[0]
    assert len(newest) == 50 and newest[0].startswith("run_2999_")
    assert os.path.getsize(path) < 120_000


def test_leaves_out_the_runs_from_before_the_sdk_last_started(tmp_path):
    env = {**os.environ, "HOME": str(tmp_path), "USERPROFILE": str(tmp_path), "UNCOIL_SPOOL": ""}

    def python(code):
        return subprocess.run([sys.executable, "-W", "ignore", "-c", code], cwd=tmp_path, env=env, capture_output=True, text=True, check=True).stdout
    python("import uncoil; from uncoil.recent_runs import remember_run; uncoil.init(); remember_run('old_run')")
    python("import uncoil; uncoil.init()")
    assert json.loads(python(READ)) == [[], True]
    python("import uncoil; from uncoil.recent_runs import remember_run; uncoil.init(); remember_run('new_run')")
    assert json.loads(python(READ)) == [["new_run"], False]


def test_a_client_notes_the_run_unless_notes_on_disk_are_off(monkeypatch):
    import uncoil
    noted = []
    monkeypatch.setattr(uncoil, "note_start", lambda: None)
    monkeypatch.setattr(uncoil, "remember_run", noted.append)
    for run_id, spool, env in (("off", False, ""), ("env_off", None, "off"), ("on", None, "")):
        monkeypatch.setenv("UNCOIL_SPOOL", env)
        client = uncoil.UncoilClient(api_key="uncoil_sk_live_eu_test", host="http://127.0.0.1:9", spool=spool)
        monkeypatch.setattr(client, "_send_span", lambda span: None)
        client.ingest(runId=run_id, spanType="tool")
    assert noted == ["on"]
