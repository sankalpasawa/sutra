"""The server a page check is loaded from (engine/page_origin.py; D612, P143, review round 7): what it hands to a page, and what it never does. No Chrome here."""
from __future__ import annotations

import os
import threading
import urllib.error
import urllib.request

import pytest

from sutra_app.engine import page_origin


def get(origin, name, *, token=None):
    """(status, body) of one request to the server, by its loopback address (what Chrome's host rule maps the page's name to)."""
    url = f"http://127.0.0.1:{origin.port}/{origin.token if token is None else token}/{name}"
    try:
        with urllib.request.urlopen(url, timeout=10) as answer:
            return answer.status, answer.read()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read()


@pytest.fixture()
def folder(tmp_path):
    root = tmp_path / "site"
    (root / "sub").mkdir(parents=True)
    (root / "app.js").write_text("var a = 1;", encoding="utf-8")
    (root / "sub" / "x.css").write_text("h1{}", encoding="utf-8")
    (tmp_path / "owner.js").write_text("var OWNER = 'secret';", encoding="utf-8")
    return root


def test_it_serves_what_was_put_and_the_files_of_the_folder_and_nothing_else(folder):
    with page_origin.serving(str(folder), 1000) as origin:
        origin.put("wrap.html", "<p>wrap</p>")
        assert get(origin, "wrap.html") == (200, b"<p>wrap</p>")
        assert get(origin, "site/app.js") == (200, b"var a = 1;")
        assert get(origin, "site/sub/x.css") == (200, b"h1{}")
        assert get(origin, "nothing.html")[0] == 404
        assert get(origin, "site/")[0] == 404 and get(origin, "site/sub")[0] == 404, "no listing of a folder"
        assert get(origin, "wrap.html", token="not-the-token")[0] == 404, "another program on this machine cannot guess the path"


def test_a_name_that_leaves_the_folder_is_not_found(folder):
    with page_origin.serving(str(folder), 1000) as origin:
        for name in ("site/../owner.js", "site/%2e%2e/owner.js", "site/sub/../../owner.js", "site/sub/%2e%2e/%2e%2e/owner.js", "site//app.js", "site/./app.js", "site/%5c..%5cowner.js", "site/app.js%00.png"):
            assert get(origin, name)[0] == 404, name
        raw = f"GET /{origin.token}/site/../owner.js HTTP/1.0\r\n\r\n".encode()      # as a client that does not tidy the path sends it
        import socket
        with socket.create_connection(("127.0.0.1", origin.port), timeout=10) as sock:
            sock.sendall(raw)
            answer = b""
            while chunk := sock.recv(4096):
                answer += chunk
        assert answer.startswith(b"HTTP/1.0 404") and b"secret" not in answer


def test_a_link_in_the_folder_is_never_followed(folder, tmp_path):
    """A builder's shell can make a link; a file or a folder in the page's folder that is a link is `not found`, never the file or the folder it names."""
    os.symlink(tmp_path / "owner.js", folder / "linked.js")
    os.symlink(tmp_path, folder / "linkdir")
    with page_origin.serving(str(folder), 1000) as origin:
        assert get(origin, "site/linked.js")[0] == 404
        assert get(origin, "site/linkdir/owner.js")[0] == 404
        assert get(origin, "site/app.js")[0] == 200


def test_a_named_pipe_is_not_waited_on(folder):
    os.mkfifo(folder / "pipe.js")
    with page_origin.serving(str(folder), 1000) as origin:
        done: list = []
        thread = threading.Thread(target=lambda: done.append(get(origin, "site/pipe.js")), daemon=True)
        thread.start()
        thread.join(10)
        assert done and done[0][0] == 404, "a pipe is refused at the open, so the answer comes at once"


def test_a_file_over_the_byte_limit_is_not_served(folder):
    """A shell can make a sparse file of any size: the page is given no file over the step's byte limit (the cap is the limit's value, not a number of this module)."""
    (folder / "big.bin").write_bytes(b"x" * 11)
    with page_origin.serving(str(folder), 10) as origin:
        assert get(origin, "site/big.bin")[0] == 413
        (folder / "ok.bin").write_bytes(b"x" * 10)
        assert get(origin, "site/ok.bin") == (200, b"x" * 10)
    with page_origin.serving(str(folder), None) as origin:
        assert get(origin, "site/big.bin")[0] == 200, "no limit given: none applied"


def test_a_sparse_file_far_over_the_limit_is_refused_before_any_read(folder):
    with open(folder / "sparse.bin", "wb") as handle:
        handle.truncate(1 << 40)      # 1 TiB of nothing
    with page_origin.serving(str(folder), 5_000_000) as origin:
        assert get(origin, "site/sparse.bin")[0] == 413


def test_with_no_folder_nothing_of_the_disk_is_served(folder):
    with page_origin.serving(None, 1000) as origin:
        origin.put("site.html", "x")
        assert get(origin, "site.html")[0] == 200
        assert get(origin, "site/app.js")[0] == 404


def test_a_base_that_names_a_file_folder_names_the_served_one_and_other_bases_stay():
    with page_origin.serving("/nowhere", 1) as origin:
        site = f'<base href="{origin.site}">'
        assert origin.localize('<head><base href="file:///Users/x/site/"><title>t</title>') == f"<head>{site}<title>t</title>"
        assert origin.localize("<head><BASE target=_top HREF='file:///x/'>") == f"<head>{site}"
        assert origin.localize("<head><base href=file:///x/ >") == f"<head>{site}"
        assert origin.localize('<head><base href="https://example.com/">') == '<head><base href="https://example.com/">'
        assert origin.localize("<head><title>t</title>") == "<head><title>t</title>"
    with page_origin.serving(None, 1) as bare:
        assert bare.localize('<head><base href="file:///Users/x/site/"><title>t</title>') == "<head><title>t</title>", "no folder was given: the page's own choice of folder is dropped"


def test_the_flags_close_every_name_but_the_pages_own_the_proxy_and_udp():
    with page_origin.serving(None, 1) as origin:
        assert origin.flags == [f"--host-resolver-rules=MAP {page_origin.HOST} 127.0.0.1:{origin.port}, MAP * ~NOTFOUND", "--no-proxy-server",
                                "--webrtc-ip-handling-policy=disable_non_proxied_udp"]
        assert origin.url("a.html") == f"http://{page_origin.HOST}/{origin.token}/a.html"


def test_the_server_stops_with_the_check():
    with page_origin.serving(None, 1) as origin:
        port = origin.port
    with pytest.raises(OSError):
        urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=2)
