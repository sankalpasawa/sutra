"""The vendored srt (D462): scripts/vendor_srt.py extracts safely, patches by anchor (S1, S2, S3) and checks offline."""
import io
import sys
import tarfile
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO / "scripts"))
import vendor_srt  # noqa: E402
from vendor_j2 import VendorError  # noqa: E402


def tgz(members):
    """An in-memory .tgz: members are (name, bytes) for a file, (name, None, linkname) for a symlink."""
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as t:
        for m in members:
            info = tarfile.TarInfo(m[0])
            if m[1] is None:
                info.type, info.linkname = tarfile.SYMTYPE, m[2]
                t.addfile(info)
            else:
                info.size, info.mode = len(m[1]), (m[2] if len(m) > 2 else 0o644)
                t.addfile(info, io.BytesIO(m[1]))
    return buf.getvalue()


HTTP = b"a\n            upstream.on('close', () => socket.destroy());\nb\n"
SOCKS = b"c\n            upstream.on('close', () => conn.socket.destroy());\nd\n"
WFP = b"e\n" + vendor_srt.S3_OLD.encode() + b"f\n"
CLI = b"main()\n" + vendor_srt.S4_OLD.encode() + b"g\n"
UTILS = b"h\n" + b"i\n".join(getattr(vendor_srt, f"S{n}_OLD").encode() for n in range(5, 10)) + b"j\n"


def fake_registry(monkeypatch, http=HTTP):
    srt = tgz([("package/LICENSE", b"Apache-2.0\n"), ("package/dist/cli.js", CLI, 0o755),
               ("package/dist/sandbox/http-proxy.js", http), ("package/dist/sandbox/socks-proxy.js", SOCKS),
               ("package/dist/sandbox/windows-sandbox-utils.js", WFP), ("package/dist/sandbox/sandbox-utils.js", UTILS)])
    dep = tgz([("package/index.js", b"x\n"), ("package/.github/ci.yml", b"y\n")])
    blobs = {"u:srt": srt, "u:dep": dep}
    monkeypatch.setattr(vendor_srt, "PINS", ((vendor_srt.SRT, "0.0.83", "u:srt", vendor_srt.integrity(srt)),
                                             ("dep", "1.0.0", "u:dep", vendor_srt.integrity(dep))))
    monkeypatch.setattr(vendor_srt, "fetch", blobs.__getitem__)


def test_extract_refuses_dotdot_and_links_and_drops_dot_paths():
    with pytest.raises(VendorError, match=r"\.\."):
        vendor_srt.extract(tgz([("package/../evil", b"x")]), "t")
    with pytest.raises(VendorError, match="not a regular file"):
        vendor_srt.extract(tgz([("package/link", None, "/etc/passwd")]), "t")
    with pytest.raises(VendorError, match="absolute"):
        vendor_srt.extract(tgz([("/package/x", b"x")]), "t")
    files, dropped = vendor_srt.extract(tgz([("package/a.js", b"1", 0o755), ("package/.github/x", b"2")]), "t")
    assert files == {"a.js": (b"1", 0o755)} and dropped == [".github/x"]


def test_write_then_check_is_clean_and_names_what_changes(tmp_path, monkeypatch):
    fake_registry(monkeypatch)
    dest = tmp_path / "srt"
    vendor_srt.write(dest)
    assert vendor_srt.check(dest) == []
    md = (dest / "VENDORED.md").read_text()
    assert "`node_modules/dep/.github/ci.yml`" in md and "Home paths in upstream bytes" in md
    assert "if (!upstream.readableEnded) socket.destroy()" in (dest / vendor_srt.HTTP_PROXY).read_text()
    assert "const attempts = Math.max(5, hi - lo + 2);" in (dest / vendor_srt.WFP_UTILS).read_text()
    assert "windowsHide: true, // Modified by Sutra (patch S4" in (dest / vendor_srt.CLI).read_text(), "D774: no terminal window for each sandboxed command in the desktop app"
    assert "${proxyHost}:${httpProxyPort}" in (dest / vendor_srt.SANDBOX_UTILS).read_text(), "D780: the proxy's own address, not localhost"
    # a changed byte, an extra file, a missing one
    (dest / "node_modules/dep/index.js").write_bytes(b"z\n")
    (dest / "node_modules/dep/extra.js").write_bytes(b"")
    (dest / "NOTICE").unlink()
    problems = vendor_srt.check(dest)
    assert any(p.startswith("node_modules/dep/index.js: sha256 differs") for p in problems)
    assert "node_modules/dep/extra.js: extra file" in problems
    assert any(p.startswith("NOTICE:") for p in problems)


def test_check_names_the_patch_when_its_text_is_gone(tmp_path, monkeypatch):
    fake_registry(monkeypatch)
    dest = tmp_path / "srt"
    vendor_srt.write(dest)
    f = dest / vendor_srt.SOCKS_PROXY
    f.write_text(f.read_text().replace("readableEnded", "destroyed"))
    assert any(vendor_srt.SOCKS_PROXY in p and "S2" in p for p in vendor_srt.check(dest))


def test_a_moved_anchor_stops_the_write(tmp_path, monkeypatch):
    fake_registry(monkeypatch, http=b"a\n  upstream.on('close', () => socket.destroy());\n")
    with pytest.raises(VendorError, match="S1 expects its anchor"):
        vendor_srt.write(tmp_path / "srt")


def test_a_tarball_with_another_sha512_is_refused(tmp_path, monkeypatch):
    fake_registry(monkeypatch)
    pins = list(vendor_srt.PINS)
    pins[1] = pins[1][:3] + ("sha512-AAAA",)
    monkeypatch.setattr(vendor_srt, "PINS", tuple(pins))
    with pytest.raises(VendorError, match="sha512"):
        vendor_srt.write(tmp_path / "srt")


# ---- the real tree in this checkout (T2) ------------------------------------------------------------------------------------
BUNDLE = REPO / vendor_srt.DEST


def test_the_bundle_is_upstream_plus_s1_s2_and_s3():
    assert vendor_srt.check(BUNDLE) == []


def test_the_license_ships_unchanged_and_the_changes_are_noticed():
    rows = {m[1]: (m[2], m[3]) for m in vendor_srt.ROW.finditer((BUNDLE / "VENDORED.md").read_text())}
    up, vend = rows[f"node_modules/{vendor_srt.SRT}/LICENSE"]
    assert up == vend
    for e in vendor_srt.EDITS:
        assert f"Modified by Sutra (patch {e.patch}" in (BUNDLE / e.file).read_text()
    notice = (BUNDLE / "NOTICE").read_text()
    assert vendor_srt.HTTP_PROXY in notice and vendor_srt.SOCKS_PROXY in notice and vendor_srt.WFP_UTILS in notice


def test_the_launcher_drops_the_electron_flag_and_imports_the_cli():
    text = (BUNDLE / "srt.mjs").read_text()
    assert "delete process.env.ELECTRON_RUN_AS_NODE;" in text and f"import('./{vendor_srt.CLI}')" in text
    assert (BUNDLE / vendor_srt.CLI).is_file()


def test_the_launcher_marks_electrons_node_as_a_default_app_before_srt_starts():
    """D589: without the guard, commander on Electron's node reads srt.mjs itself as srt's first argument and `windows-install` never runs."""
    text = (BUNDLE / "srt.mjs").read_text()
    assert vendor_srt.GUARD == "if (process.versions.electron && !process.defaultApp) process.defaultApp = true;"
    lines = text.splitlines()
    assert vendor_srt.GUARD in lines, "srt.mjs lost the Electron argv guard"
    assert lines.index(vendor_srt.GUARD) < next(i for i, x in enumerate(lines) if "import(" in x), "the guard must run before cli.js is imported"


def test_vendored_md_states_the_home_path_exemption():
    assert "## Home paths in upstream bytes" in (BUNDLE / "VENDORED.md").read_text()


# mutation: drop S4, or start one more program without windowsHide -> red
def test_every_program_the_bundled_srt_starts_on_windows_is_started_without_a_window():
    """D774: the desktop app's node is a window program, so a console program it starts plainly gets a terminal window over whatever the owner is doing."""
    import re
    utils = (vendor_srt.REPO / vendor_srt.DEST / vendor_srt.WFP_UTILS).read_text(encoding="utf-8")
    starts = [utils[m.start():m.start() + 400] for m in re.finditer(r"\bspawn(?:Sync)?\(exe, ", utils)]
    assert len(starts) == 3 and all("windowsHide: true" in x for x in starts)
    cli = (vendor_srt.REPO / vendor_srt.DEST / vendor_srt.CLI).read_text(encoding="utf-8")
    at = cli.index("process.platform === 'win32'")
    at = cli.index("wrapWithSandboxArgv", at)
    assert "windowsHide: true" in cli[at:at + 1200]


# mutation: drop one of S5 to S9, or leave one proxy address on `localhost` -> red
def test_on_windows_a_sandboxed_program_is_told_the_address_the_proxy_listens_on():
    """D780: srt's proxy listens on 127.0.0.1; `localhost` is ::1 first on Windows, where each connection then waited about two seconds for a refusal."""
    utils = (vendor_srt.REPO / vendor_srt.DEST / vendor_srt.SANDBOX_UTILS).read_text(encoding="utf-8")
    start = utils.index("export function generateProxyEnvVars")
    body = utils[start:utils.index("\nexport function", start + 1)]
    assert "const proxyHost = process.platform === 'win32' ? '127.0.0.1' : 'localhost';" in body
    assert body.count("${proxyHost}") == 12      # HTTP(S)_PROXY x4, ALL/GRPC x2, FTP x2, RSYNC, DOCKER x2, CLOUDSDK
    left = [x for x in (line.strip() for line in body.splitlines()) if "localhost" in x and "proxyHost" not in x and not x.startswith("//")]
    # what stays: the NO_PROXY list, and the macOS and Linux ssh commands (no Windows path)
    assert len(left) == 3 and left[0] == "'localhost'," and "nc -X 5 -x localhost" in left[1] and "socat - PROXY:localhost" in left[2], left
