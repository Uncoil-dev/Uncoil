"""A step that hangs is named while it is still open, because a killed process never gets to send it."""
import threading
import time

import pytest
import uncoil
from uncoil import UncoilClient, _unfinished
from uncoil.integrations import Observation


class Recorder(UncoilClient):
    def __init__(self, **options):
        super().__init__(api_key="uncoil_sk_live_eu_test", **options)
        self.sent = []

    def _send_span(self, span):
        self.sent.append(span)

    def notes(self):
        return [span for span in self.sent if span["spanType"] == "unfinished"]


@pytest.fixture(autouse=True)
def quick(monkeypatch):
    monkeypatch.setattr(_unfinished, "NOTE_AFTER_SECONDS", 0.2)
    monkeypatch.setattr(_unfinished, "CHECK_EVERY_SECONDS", 0.02)
    _unfinished.reset_after_fork()


def wait_for(check):
    until = time.monotonic() + 5
    while not check() and time.monotonic() < until:
        time.sleep(0.01)
    assert check()


def test_the_innermost_open_step_is_named_once_and_its_input_is_not_sent():
    client = Recorder(session_id="s1")

    @uncoil.trace_agent(client=client, name="agent")
    def agent():
        with uncoil.span("write_report", type="tool", input="private words"):
            wait_for(client.notes)
            time.sleep(0.3)

    agent()
    (note,), (step, root) = client.notes(), client.sent[1:]
    assert note["toolName"] == "write_report (not finished)" and note["metadata"]["stepType"] == "tool"
    assert note["spanId"] == step["spanId"] + ":unfinished"
    assert (note["runId"], note["parentSpanId"], note["traceName"], note["sessionId"]) == (step["runId"], root["spanId"], "agent", "s1")
    assert "private words" not in str(note)


def test_an_agent_that_keeps_finishing_steps_is_not_noted():
    client = Recorder()

    @uncoil.trace_agent(client=client)
    def agent():
        for _ in range(10):
            with uncoil.span("quick", client=client):
                time.sleep(0.05)

    agent()
    assert client.notes() == []


def test_an_agent_stuck_in_its_own_code_does_not_look_ended():
    client = Recorder()

    @uncoil.trace_agent(client=client, name="agent")
    def agent():
        wait_for(client.notes)

    agent()
    note, root = client.sent
    assert note["parentSpanId"] == root["spanId"]  # a step without a parent would end the run


def test_a_model_call_that_hangs_is_named_and_an_abandoned_one_is_forgotten():
    client = Recorder()
    call = Observation("openai", "gpt-x", "private words", {"client": client})
    wait_for(client.notes)
    assert client.notes()[0]["toolName"] == "openai.gpt-x (not finished)" and "private words" not in str(client.notes())
    del call
    wait_for(lambda: not _unfinished._open)
    wait_for(lambda: not [thread for thread in threading.enumerate() if thread.name == "uncoil-unfinished"])
