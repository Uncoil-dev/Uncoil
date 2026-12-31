import os

import pytest


@pytest.fixture(autouse=True)
def isolate_local_config(monkeypatch, tmp_path_factory):
    for name in tuple(os.environ):
        if name.startswith("UNCOIL_"):
            monkeypatch.delenv(name)

    home = tmp_path_factory.mktemp("uncoil-home")
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("USERPROFILE", str(home))
    monkeypatch.setenv("UNCOIL_SPOOL", "off")
    monkeypatch.chdir(home)


@pytest.fixture(autouse=True)
def drop_unsent_spans():
    """A client keeps trying to send after an outage, so without this it would go on during the next tests."""
    yield
    import uncoil

    for live in uncoil._live_clients():
        if live._outage_tries or live._held:
            live._plan_used_up_until = float("inf")
            live._end_outage_pause()
