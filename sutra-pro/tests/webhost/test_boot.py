"""The boot injector and the Content-Security-Policy of the web host (`sutra_app/webhost/boot.py`, D584): the id rule, `BootContext`, `render_page`, `inline_script_hashes`, `csp_header`.

These tests moved here from `tests/ui/test_serve.py` with the code, unchanged: they test the host, and the old UI's test file goes when D532 is executed. The sample pages below are
stand-ins with inline scripts (they are not the old UI's real page files).
"""
from __future__ import annotations

import base64
import hashlib
import json
import re
import time

import pytest
from pydantic import ValidationError

from sutra_app.webhost import BootContext, BootMarkerError, csp_header, inline_script_hashes, render_page
from sutra_app.webhost import boot as boot_mod

TOKEN = "k3-" + "t" * 29  # 32 characters, like secrets.token_urlsafe(24)
VERSION = "0.1.0"
MARKER = "<!--SUTRA-BOOT-->"

THEME_JS = 'document.documentElement.setAttribute("data-theme", "dark");'
MAIN_JS = '\n  window.pageRan = "j2";\n'
HOME_JS = 'document.documentElement.setAttribute("data-theme", "light");'

J2_PAGE = f"""<!doctype html>
<html><head><meta charset="utf-8"><title>Team</title>
{MARKER}
<script src="/ui/js/sutra_ctx.js"></script>
<script>{THEME_JS}</script>
</head><body><div id="app"></div>
<script>{MAIN_JS}</script>
<script src="/ui/js/dept_ext.js"></script>
</body></html>
"""
HOME_PAGE = f"""<!doctype html>
<html><head><meta charset="utf-8"><title>Home</title>
{MARKER}
<script src="/ui/js/sutra_ctx.js"></script>
<script>{HOME_JS}</script>
</head><body><div id="chat"></div><script src="/ui/js/home.js"></script></body></html>
"""


def source_hash(text: str) -> str:
    """The CSP source of an inline script, computed here from the definition and not by the code under test."""
    return "'sha256-" + base64.b64encode(hashlib.sha256(text.encode("utf-8")).digest()).decode("ascii") + "'"


J2_HASHES = [source_hash(THEME_JS), source_hash(MAIN_JS)]
HOME_HASHES = [source_hash(HOME_JS)]


def expected_csp(hashes=()) -> str:
    script_src = " ".join(["'self'", *hashes])
    return (
        f"default-src 'self'; script-src {script_src}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
        "frame-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; "
        "frame-ancestors 'self'"
    )


def directives(csp: str) -> dict[str, list[str]]:
    out = {}
    for part in csp.split(";"):
        tokens = part.split()
        if tokens:
            out[tokens[0]] = tokens[1:]
    return out


BOOT_BLOCK = re.compile(r'<script type="application/json" id="sutra-boot">(.*?)</script>', re.S)


def boot_of(html: str) -> dict:
    found = BOOT_BLOCK.findall(html)
    assert len(found) == 1, f"expected one boot block, found {len(found)}"
    return json.loads(found[0])


# ------------------------------------------------------------------------------------------------------------------
# The id rule and BootContext
# ------------------------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("value", ["web", "a", "7up", "A_b.c:d-e", "x" * 120, "web.identity", "j2-20261104-100004-7f3a"])
def test_url_id_accepts_the_generic_rule(value):
    assert boot_mod.is_url_id(value)


@pytest.mark.parametrize(
    "value",
    ["", "x" * 121, "a b", "a/b", "a\\b", "web\n", "\nweb", "..", ".", "caf\u00e9", "a%20b", "a\x00b", "<b>", None, 7],
)
def test_url_id_refuses_everything_else(value):
    assert not boot_mod.is_url_id(value)


def test_boot_context_has_exactly_the_documented_fields():
    ctx = BootContext(page="home", token=TOKEN, version=VERSION)
    assert ctx.model_dump() == {
        "page": "home",
        "token": TOKEN,
        "dept": "",
        "dept_label": "",
        "archived": False,
        "note": "",
        "version": VERSION,
        "avatars": "classic",
    }


def test_boot_context_token_needs_sixteen_characters_and_is_not_echoed():
    BootContext(page="home", token="a" * 16, version=VERSION)
    with pytest.raises(ValidationError) as caught:
        BootContext(page="home", token="b" * 15, version=VERSION)
    assert "b" * 15 not in str(caught.value)  # a refused token must not land in a log


def test_boot_context_home_has_no_department():
    with pytest.raises(ValidationError):
        BootContext(page="home", token=TOKEN, dept="web", version=VERSION)


@pytest.mark.parametrize(
    "kwargs",
    [
        {"dept": "", "dept_label": "Web"},  # no id
        {"dept": "web", "dept_label": ""},  # no label
        {"dept": "a b", "dept_label": "Web"},  # id outside the rule
        {"dept": "..", "dept_label": "Web"},
        {"dept": "x" * 121, "dept_label": "Web"},
        {"dept": "web\n", "dept_label": "Web"},
    ],
)
def test_boot_context_department_page_needs_a_valid_id_and_a_label(kwargs):
    with pytest.raises(ValidationError) as caught:
        BootContext(page="dept", token=TOKEN, version=VERSION, **kwargs)
    assert TOKEN not in str(caught.value)  # a refusal by the page rules does not echo the token either
    BootContext(page="dept", token=TOKEN, version=VERSION, dept="web", dept_label="Web")


def test_boot_context_is_closed_frozen_and_strict():
    ok = dict(page="home", token=TOKEN, version=VERSION)
    with pytest.raises(ValidationError):
        BootContext(**ok, extra="x")
    with pytest.raises(ValidationError):
        BootContext(**{**ok, "page": "admin"})
    with pytest.raises(ValidationError):  # a page name outside the two, whatever else is right about the context
        BootContext(page="admin", token=TOKEN, dept="web", dept_label="Web", version=VERSION)
    with pytest.raises(ValidationError):
        BootContext(**ok, archived="yes")  # strict: no coercion of a flag
    with pytest.raises(ValidationError):
        BootContext(**{**ok, "version": 1})
    ctx = BootContext(**ok)
    with pytest.raises(ValidationError):
        ctx.token = "z" * 20


# ------------------------------------------------------------------------------------------------------------------
# render_page
# ------------------------------------------------------------------------------------------------------------------
def test_render_page_replaces_the_one_marker_with_the_boot_block():
    boot = BootContext(page="dept", token=TOKEN, dept="web", dept_label="Web", version=VERSION)
    out = render_page(J2_PAGE, boot)
    assert MARKER not in out
    assert boot_of(out) == boot.model_dump()
    assert BOOT_BLOCK.sub(MARKER, out) == J2_PAGE  # nothing else in the page changed
    assert out.index("sutra-boot") < out.index("/ui/js/sutra_ctx.js")  # the block comes where the marker was


@pytest.mark.parametrize("html,found", [("<p>no marker</p>", 0), (f"{MARKER}<p></p>{MARKER}", 2)])
def test_render_page_fails_unless_the_marker_occurs_exactly_once(html, found):
    with pytest.raises(BootMarkerError, match=f"found {found}"):
        render_page(html, BootContext(page="home", token=TOKEN, version=VERSION))


def test_boot_marker_error_is_a_value_error():
    assert issubclass(BootMarkerError, ValueError)


def test_render_page_escapes_a_script_end_in_labels():
    hostile = '</script><script>alert(1)</script><!-- <script> " \\ \u2028 \u00e9 </SCRIPT >'
    boot = BootContext(page="dept", token=TOKEN, dept="web", dept_label=hostile, note=hostile, version=VERSION)
    out = render_page(J2_PAGE, boot)
    block = BOOT_BLOCK.search(out)
    assert block is not None
    assert "<" not in block.group(1) and "\u2028" not in block.group(1)  # every '<' is \u003c, the separator escaped
    assert "\\u003c/script" in block.group(1)
    assert json.loads(block.group(1))["dept_label"] == hostile  # and it round-trips
    # the page has the same scripts as before plus the one block: nothing closed or opened a script element
    assert out.lower().count("<script") == J2_PAGE.lower().count("<script") + 1
    assert out.lower().count("</script") == J2_PAGE.lower().count("</script") + 1


def test_render_page_block_is_not_executable_and_not_hashed():
    out = render_page(J2_PAGE, BootContext(page="home", token=TOKEN, version=VERSION))
    assert 'type="application/json"' in out
    assert inline_script_hashes(out) == J2_HASHES  # the block has attributes, so it adds no hash


# ------------------------------------------------------------------------------------------------------------------
# inline_script_hashes and csp_header
# ------------------------------------------------------------------------------------------------------------------
def test_inline_script_hash_matches_the_published_example():
    # the example of the MDN page on script-src: <script>doSomething();</script>
    assert inline_script_hashes("<script>doSomething();</script>") == [
        "'sha256-RFWPLDbv2BY+rCkDzsE+0fr8ylGr2R2faWMhq4lfEQc='"
    ]


def test_inline_script_hashes_of_the_test_pages():
    assert inline_script_hashes(J2_PAGE) == J2_HASHES  # two, in document order; the two src scripts are not inline
    assert inline_script_hashes(HOME_PAGE) == HOME_HASHES
    assert inline_script_hashes("<p>no scripts</p>") == []


@pytest.mark.parametrize(
    "tag",
    [
        '<script src="/x.js">',
        '<script type="application/json">',
        '<script type="module">',
        '<script nonce="abc">',
        "<script async>",
        "<script defer src=x>",
        "<scripts>",
        "<script-x>",
        "<xscript>",
        "<script/>",
    ],
)
def test_only_attribute_less_scripts_are_hashed(tag):
    assert inline_script_hashes(f"{tag}alert(1)</script>") == []


@pytest.mark.parametrize("open_tag,close_tag", [("<script>", "</script>"), ("<SCRIPT>", "</SCRIPT>"), ("<script >", "</script >"),
                                                ("<script\n\t>", "</script\n>"), ("<ScRiPt>", "</sCrIpT/>")])
def test_script_tags_are_found_as_the_html_parser_reads_them(open_tag, close_tag):
    assert inline_script_hashes(f"{open_tag}x(){close_tag}") == [source_hash("x()")]


def test_a_start_tag_inside_a_script_is_text_not_a_second_script():
    page = '<script>var t = "<script>"; var u = "x";</script><script>second</script>'
    assert inline_script_hashes(page) == [source_hash('var t = "<script>"; var u = "x";'), source_hash("second")]


def test_a_script_end_needs_a_delimiter_after_the_name():
    # </scripts> does not end a script element, so the text goes on to the real end tag
    assert inline_script_hashes('<script>var s = "</scripts>";</script>') == [source_hash('var s = "</scripts>";')]


def test_line_endings_are_normalised_like_the_html_parser():
    lf = source_hash("a\nb\nc")
    assert inline_script_hashes("<script>a\nb\nc</script>") == [lf]
    assert inline_script_hashes("<script>a\r\nb\r\nc</script>") == [lf]
    assert inline_script_hashes("<script>a\rb\rc</script>") == [lf]  # a lone CR becomes LF too
    assert inline_script_hashes("<script>a\r\n\rb</script>") == [source_hash("a\n\nb")]  # CRLF is one break, CR another


def test_whitespace_and_non_ascii_text_count():
    assert inline_script_hashes("<script> x </script>") == [source_hash(" x ")]
    assert inline_script_hashes("<script> x </script>") != inline_script_hashes("<script>x</script>")
    assert inline_script_hashes("<script>\u00e9\u20ac</script>") == [source_hash("\u00e9\u20ac")]  # UTF-8 bytes
    assert inline_script_hashes("<script></script>") == [source_hash("")]


def test_equal_scripts_are_each_listed_and_order_is_document_order():
    page = "<script>b</script><script>a</script><script>b</script>"
    assert inline_script_hashes(page) == [source_hash("b"), source_hash("a"), source_hash("b")]


def test_an_unclosed_script_is_ignored_and_scanning_is_linear():
    assert inline_script_hashes("<script>ok</script><script>never closed") == [source_hash("ok")]
    started = time.monotonic()
    assert inline_script_hashes("<script>" * 40000) == []
    assert time.monotonic() - started < 2


def test_csp_header_is_the_documented_policy():
    assert csp_header([]) == expected_csp()
    assert csp_header(J2_HASHES) == expected_csp(J2_HASHES)
    assert csp_header(tuple(HOME_HASHES)) == expected_csp(HOME_HASHES)  # any sequence


def test_unsafe_inline_is_in_style_src_and_never_in_script_src():
    policy = directives(csp_header(J2_HASHES))
    assert "'unsafe-inline'" not in policy["script-src"]
    assert "'unsafe-inline'" in policy["style-src"]
    assert policy["script-src"] == ["'self'", *J2_HASHES]
    for name in ("default-src", "frame-src", "connect-src", "base-uri", "form-action", "frame-ancestors"):
        assert policy[name] == ["'self'"]
    assert policy["object-src"] == ["'none'"]
    assert policy["img-src"] == ["'self'", "data:", "blob:"]
    assert "*" not in csp_header(J2_HASHES) and "unsafe-eval" not in csp_header(J2_HASHES)


def test_csp_header_lists_a_hash_once_in_first_seen_order():
    a, b = source_hash("a"), source_hash("b")
    assert directives(csp_header([b, a, b, a]))["script-src"] == ["'self'", b, a]


@pytest.mark.parametrize(
    "source",
    [
        "'unsafe-inline'",
        "'self'",
        "*",
        "sha256-" + "A" * 43 + "=",  # not quoted
        "'sha256-short'",
        "'sha256-" + "A" * 43 + "'",  # no padding
        "'sha256-" + "A" * 44 + "='",  # too long
        "'sha384-" + "A" * 43 + "='",
        "'sha256-" + "A" * 43 + "=' https://evil.example",  # a second source smuggled in
        "'sha256-" + "A" * 43 + "='; script-src *",
        "'sha256-" + "A" * 43 + "='\n",
        "",
    ],
)
def test_csp_header_refuses_anything_but_a_sha256_source(source):
    with pytest.raises(ValueError, match="not a CSP sha256 source"):
        csp_header([source])


def test_the_signatures_are_the_documented_ones():
    import inspect

    assert list(inspect.signature(render_page).parameters) == ["html", "boot"]
    assert list(inspect.signature(inline_script_hashes).parameters) == ["html"]
    assert list(inspect.signature(csp_header).parameters) == ["hashes"]
