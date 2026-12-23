"""D768: on Windows the app answers only programs of the user who started it: the sandbox, an account of its own, can connect to 127.0.0.1 there and must not get the page's token."""
from __future__ import annotations

import os
import socket
import sys

import pytest
from fastapi.testclient import TestClient

from sutra_app import peer

ON_WINDOWS = pytest.mark.skipif(not sys.platform.startswith("win"), reason="asks Windows")


async def page(scope, receive, send):
    await send({"type": "http.response.start", "status": 200, "headers": []})
    await send({"type": "http.response.body", "body": b"token"})


@pytest.mark.parametrize("ours, status", [(True, 200), (False, 403)])
def test_another_users_program_gets_no_page(monkeypatch, ours, status):
    monkeypatch.setattr(peer, "is_own_user", lambda client, server: ours)
    got = TestClient(peer.SameUserMiddleware(page)).get("/")
    assert got.status_code == status and ("token" in got.text) is ours
    if not ours:
        assert got.json()["error"]["code"] == "other_user"


def test_the_app_asks_before_anything_else(tmp_path):
    from sutra_app.config import Settings
    from sutra_app.main import create_app
    app = create_app(Settings.load({}, data_dir=tmp_path / "data", token="t" * 20, env_file=tmp_path / "none.env", engine="fake"))
    assert app.user_middleware[0].cls is peer.SameUserMiddleware, "the outermost: no route, page or error page is reached first"


# mutation: let a process whose owner is not named in -> red
@pytest.mark.parametrize("pid, owner, allowed", [(7, "S-1-5-21-me", True), (7, "S-1-5-21-sandbox", False), (7, "", False), (None, "", False)])
def test_only_a_process_windows_names_as_ours_is_let_in(monkeypatch, pid, owner, allowed):
    monkeypatch.setattr(peer.sys, "platform", "win32")
    monkeypatch.setattr(peer, "_own", lambda: "S-1-5-21-me")
    monkeypatch.setattr(peer, "process_at", lambda client, port: pid)
    monkeypatch.setattr(peer, "owner_of", lambda pid=None: owner)
    assert peer.is_own_user(("127.0.0.1", 5000), ("127.0.0.1", 8780)) is allowed
    assert peer.is_own_user(("::1", 5000), ("::1", 8780)) is False and peer.is_own_user(("testclient", 50000), ("testserver", 80)) is True


def test_elsewhere_nothing_is_asked(monkeypatch):
    monkeypatch.setattr(peer.sys, "platform", "darwin")
    monkeypatch.setattr(peer, "process_at", lambda *a: pytest.fail("asked"))
    assert peer.is_own_user(("127.0.0.1", 5000), ("127.0.0.1", 8780)) is True


@ON_WINDOWS
def test_for_real_windows_names_the_process_at_the_other_end():
    with socket.create_server(("127.0.0.1", 0)) as server, socket.create_connection(server.getsockname()):
        held, client = server.accept()
        with held:
            port = server.getsockname()[1]
            assert peer.process_at(client, port) == os.getpid() and peer.is_own_user(client, ("127.0.0.1", port))
            assert peer.process_at(("127.0.0.1", 1), port) is None and peer.owner_of().startswith("S-1-")
            assert peer.owner_of(4) == "", "the system's own process is not named to a user"
