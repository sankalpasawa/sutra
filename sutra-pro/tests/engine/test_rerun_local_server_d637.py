"""D637 (P160): a test rerun may open a server on this computer. Run j2-20261214-044915-c99f: the Slack, Gmail and
Google sign-in tests each started a stand-in server on 127.0.0.1, and the sandbox refused the bind ("PermissionError:
[Errno 1] Operation not permitted"), so W-5 and W-7 failed all 3 attempts for code that passes outside it."""
import os
import sys

from sutra_app.engine import j2
from test_sandbox_runtime import needs_bundled_srt

LOCAL_SERVER_TEST = '''import http.server, threading, urllib.request
class H(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200); self.end_headers(); self.wfile.write(b"pong")
    def log_message(self, *a):
        pass
s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
threading.Thread(target=s.serve_forever, daemon=True).start()
assert urllib.request.urlopen("http://127.0.0.1:%d/" % s.server_address[1], timeout=10).read() == b"pong"
s.shutdown()
print("served")
'''


def test_p160_a_rerun_may_open_a_local_server_and_nothing_beyond():
    net = j2.sandbox_settings("/x")["network"]
    assert net["allowLocalBinding"] is True
    assert net["allowedDomains"] == [], "the network beyond this computer stays closed"


@needs_bundled_srt
def test_p160_real_srt_reruns_a_test_that_serves_on_127_0_0_1(tmp_path, monkeypatch):
    home = tmp_path / "home"      # srt denies reads under ~; a temp HOME keeps this interpreter readable
    home.mkdir()
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("J2_SANDBOX", "1")
    monkeypatch.delenv("J2_SANDBOX_CMD", raising=False)      # the bundled srt (D462)
    folder = tmp_path / "app"
    folder.mkdir()
    (folder / "test_local.py").write_text(LOCAL_SERVER_TEST)
    res = j2.sandbox_rerun(str(folder), [sys.executable, "{target}"], "test_local.py", 60)
    assert res["pass"] is True and "served" in res["output"], res
    assert not os.path.exists(folder / "served"), "the folder itself is never changed"
