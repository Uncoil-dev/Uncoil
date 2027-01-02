import os
import socket

import pytest

LOCAL = ("localhost", "127.0.0.1", "::1", "0.0.0.0", "")


@pytest.fixture(autouse=True)
def only_this_machine(monkeypatch):
    """No test may reach the live site, or anything else outside. A test that needs an answer starts a server of its own."""
    for name in ("http_proxy", "https_proxy", "all_proxy", "no_proxy"):
        monkeypatch.delenv(name, raising=False)
        monkeypatch.delenv(name.upper(), raising=False)
    # The programs that tests start get a proxy that is not there.
    for name in ("https_proxy", "HTTPS_PROXY"): monkeypatch.setenv(name, "http://127.0.0.1:9")
    for name in ("no_proxy", "NO_PROXY"): monkeypatch.setenv(name, "127.0.0.1,localhost")
    connect, connect_ex, look_up = socket.socket.connect, socket.socket.connect_ex, socket.getaddrinfo

    def check(host):
        host = host.decode() if isinstance(host, bytes) else host
        if host is not None and host not in LOCAL: raise OSError(f"this test tried to reach {host}")

    def checked(original):
        def call(self, address):
            if isinstance(address, tuple): check(address[0])
            return original(self, address)
        return call

    def looked_up(host, *args, **kwargs):
        check(host)
        return look_up(host, *args, **kwargs)
    monkeypatch.setattr(socket.socket, "connect", checked(connect))
    monkeypatch.setattr(socket.socket, "connect_ex", checked(connect_ex))
    monkeypatch.setattr(socket, "getaddrinfo", looked_up)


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
