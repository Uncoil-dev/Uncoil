import os

import pytest


@pytest.fixture(autouse=True)
def isolate_local_config(monkeypatch, tmp_path_factory):
    for name in tuple(os.environ):
        if name.startswith(("UNCOIL_", "TRACIFY_")):
            monkeypatch.delenv(name)

    home = tmp_path_factory.mktemp("uncoil-home")
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("USERPROFILE", str(home))
    monkeypatch.setenv("UNCOIL_SPOOL", "off")
    monkeypatch.chdir(home)
