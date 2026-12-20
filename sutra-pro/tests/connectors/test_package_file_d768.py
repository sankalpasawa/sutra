"""D768: a Windows builder, which has no shell, can put a font into its folder (`package_file`): data files of one published npm package, checked against the
registry's checksum, inside the call's folder and nowhere else. No test asks the internet: the registry is a function here."""
from __future__ import annotations

import base64
import gzip
import hashlib
import io
import json
import os
import sys
import tarfile

import pytest

from sutra_app import oslayer
from sutra_app.connectors.tools import fetch_tools, page_tools
from sutra_app.connectors.tools.mcp_server import McpServer
from sutra_app.connectors.tools.profiles import ToolError
from test_claude_library_skills_d745 import builder_argv, library      # noqa: F401  (library is a fixture)

FONT = b"wOF2" + bytes(range(256))
PLAIN = {"package/LICENSE.txt": b"OFL", "package/fonts/Geist.woff2": FONT, "package/index.js": b"run()", "package/LICENSE.exe": b"MZ"}


def package(files=PLAIN, link=None):
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w:gz") as tar:
        for name, data in files.items():
            info = tarfile.TarInfo(name)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
        if link:
            info = tarfile.TarInfo(link)
            info.type, info.linkname = tarfile.SYMTYPE, "/etc/passwd"
            tar.addfile(info)
    return out.getvalue()


def registry(data, integrity=None, asked=None):
    stated = "sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode() if integrity is None else integrity

    def get(url, limit):
        if asked is not None:
            asked.append(url)
        return data if url.endswith(".tgz") else json.dumps({"version": "1.10.0", "license": "OFL-1.1", "dist": {"integrity": stated}}).encode()
    return get


def ask(root, *files, get=None, **over):
    return fetch_tools.fetch(str(root), {"package": "geist", "version": "1.10.0", "files": list(files), **over}, get or registry(package()))


def refused(code, *a, **kw):
    with pytest.raises(ToolError) as e:
        ask(*a, **kw)
    assert e.value.code == code, e.value.message


def test_named_files_are_written_byte_for_byte_and_the_list_shows_what_can_be_taken(tmp_path):
    asked = []
    got = ask(tmp_path, "package/fonts/Geist.woff2 -> web/fonts/Geist.woff2", "package/LICENSE.txt -> web/LICENSE.txt", get=registry(package(), asked=asked))
    assert (tmp_path / "web/fonts/Geist.woff2").read_bytes() == FONT and (tmp_path / "web/LICENSE.txt").read_bytes() == b"OFL"
    assert got["written"][0]["sha256"] == hashlib.sha256(FONT).hexdigest() and got["licence"] == "OFL-1.1"
    assert asked == ["https://registry.npmjs.org/geist/1.10.0", "https://registry.npmjs.org/geist/-/geist-1.10.0.tgz"], "one host, two addresses the tool made itself"
    assert [x["file"] for x in ask(tmp_path)["files_you_can_take"]] == ["package/LICENSE.txt", "package/fonts/Geist.woff2"], "no script, no program"
    assert not [p for p in tmp_path.rglob(".fetch-*")]


def test_a_scoped_package_is_asked_for_by_its_own_address(tmp_path):
    asked = []
    ask(tmp_path, package="@fontsource/inter", get=registry(package(), asked=asked))
    assert asked[1] == "https://registry.npmjs.org/@fontsource/inter/-/inter-1.10.0.tgz"


# mutation: drop the realpath test of _target -> red
@pytest.mark.parametrize("name", ["../x.woff2", "a/../../x.woff2", "/tmp/x.woff2", "C:/x.woff2", "C:x.woff2", r"..\x.woff2", "x.txt:y.woff2", "", ".",
                                  "LICENSE.bat.", "a./x.woff2", "NUL", "com1.woff2", "con/x.woff2"])
def test_nothing_is_written_outside_the_folder_and_nothing_is_asked_for_it(tmp_path, name):
    (tmp_path / "in").mkdir()
    asked = []
    refused("outside", tmp_path / "in", f"package/fonts/Geist.woff2 -> {name}", get=registry(package(), asked=asked))
    assert asked == [] and [p.name for p in tmp_path.iterdir()] == ["in"] and not list((tmp_path / "in").iterdir())


def test_a_link_out_of_the_folder_is_refused(tmp_path):
    (tmp_path / "in").mkdir(), (tmp_path / "out").mkdir()
    try:
        os.symlink(tmp_path / "out", tmp_path / "in" / "way", target_is_directory=True)
    except OSError:
        pytest.skip("this account may not make links")
    refused("outside", tmp_path / "in", "package/fonts/Geist.woff2 -> way/x.woff2")


@pytest.mark.parametrize("line, code", [("package/index.js -> x.js", "kind"), ("package/index.js -> x.css", "not_found"), ("package/none.woff2 -> x.woff2", "not_found"),
                                        ("package/LICENSE.exe -> LICENSE", "not_found"), ("package/link.txt -> x.txt", "not_found"), ("package/LICENSE.txt", "invalid_arguments")])
def test_scripts_programs_links_and_files_it_does_not_hold_are_refused(tmp_path, line, code):
    refused(code, tmp_path, line, get=registry(package(link="package/link.txt")))
    assert not list(tmp_path.iterdir())


# mutation: return True from _matches -> red
@pytest.mark.parametrize("integrity", ["sha512-" + base64.b64encode(b"x" * 64).decode(), "", "sha1-abc", "sha512-%%%"])
def test_a_package_that_is_not_the_one_the_registry_states_writes_nothing(tmp_path, integrity):
    refused("checksum", tmp_path, "package/fonts/Geist.woff2 -> x.woff2", get=registry(package(), integrity))
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize("over", [{"package": "../geist"}, {"package": "https://evil.example/x"}, {"package": "geist?x=1"}, {"package": "Geist/.."}, {"version": "latest"},
                                  {"version": "1.10.0/../../x"}, {"files": "x -> y"}, {"files": ["a -> b"] * 21}])
def test_only_a_package_name_and_an_exact_version_are_taken_never_an_address(tmp_path, over):
    refused("invalid_arguments", tmp_path, **over)


def test_a_large_package_and_one_that_grows_when_unpacked_are_refused(tmp_path, monkeypatch):
    monkeypatch.setattr(fetch_tools, "MAX_FILE", 10)
    refused("too_large", tmp_path, "package/fonts/Geist.woff2 -> x.woff2")
    monkeypatch.setattr(fetch_tools, "MAX_UNPACKED", 100)
    refused("too_large", tmp_path)
    refused("package", tmp_path, get=registry(gzip.compress(b"not a tar" * 200)[:-9]))


def test_a_redirect_is_not_followed():
    assert fetch_tools._NoRedirect().redirect_request(None, None, 302, "x", {}, "https://elsewhere.example") is None


# ---- who gets it -----------------------------------------------------------------------------------------------------------------------

def server_args(argv):
    return json.loads(argv[argv.index("--mcp-config") + 1])["mcpServers"][page_tools.SERVER_NAME]["args"]


@pytest.mark.parametrize("windows", [True, False])
def test_only_a_windows_builder_without_a_shell_gets_it(fake, tmp_path, library, monkeypatch, windows):      # noqa: F811
    monkeypatch.setattr(oslayer, "IS_WINDOWS", windows)
    argv = builder_argv(fake, tmp_path)
    tools, allow = argv[argv.index("--tools") + 1].split(","), argv[argv.index("--allowedTools") + 1].split(" ")
    expected = windows and "Write" in tools and "Bash" not in tools
    assert (page_tools.FETCH_TOOL in allow) is expected and ("--fetch" in server_args(argv)) is expected
    assert page_tools.TOOL in allow


def test_the_server_offers_it_only_when_asked(tmp_path):
    names = [t["name"] for t in McpServer(page_tools.tool_specs(str(tmp_path)) + fetch_tools.tool_specs(str(tmp_path))).handle(
        {"jsonrpc": "2.0", "id": 1, "method": "tools/list"})["result"]["tools"]]
    assert names == ["page_check", "package_file"] and len(page_tools.tool_specs(str(tmp_path))) == 1


def test_on_windows_the_page_tool_says_how_a_tests_own_browser_starts(tmp_path, monkeypatch):
    from sutra_app.engine import winwrap
    for platform, said in (("win32", True), ("darwin", False)):
        monkeypatch.setattr(sys, "platform", platform)
        assert ("--no-sandbox" in page_tools.tool_specs(str(tmp_path))[0].description) is said
    assert winwrap.MARK in page_tools.BROWSER_NOTE
