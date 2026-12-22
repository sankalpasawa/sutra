"""D785 (P274): the guard of the one flow. Every engine source a run reads (the Python under sutra_app/engine, the role files and data of
agents/j2, templates/ and conditions/) is scanned, and the test fails when

  (a) a prompt or post string, or a role, template or condition file, names a website, a page, a site or visitors as the thing built, or
  (b) code branches on a form or an output name (`== "website"`, `form == "page"`, "agent" as a form, `is_page(`, `LEGACY_PAGE`,
      `PAGE_FILE`, `rates_agent`, `templates/agent`, ...).

Comments and docstrings are not read: they may explain history. A short allowlist names the few places that may still say such a word, each
with why. Two more tests plant a form branch and page words in a copy of an engine file and prove the scanner reports each (review F4: a
synonym in a prompt, a branch on another output name, an .html default file).

What it does NOT cover (it is a word and pattern scan, not a proof):
  - meaning: a prompt that steers toward a page without any listed word ("a screen with a header and a footer"), a word in another
    language, or a word built at run time ("web" + "site", a name read from a file) passes;
  - indirection: a branch on a variable holding the output name (`name = self.output; if name == "x"`), a lookup table keyed by output
    names, getattr tricks, or a default .html file reached through a constant defined elsewhere;
  - data outside the scanned folders: files the engine reads from the host, the library or a run folder, and the web UI;
  - Python only for code rules: a branch written in a template, a condition expression or JavaScript is read as text by rule (a) only;
  - comments and docstrings, which are left out on purpose."""
import ast
import io
import os
import re
import tokenize

ENGINE = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "..", "sutra_app", "engine"))

# (a) words that name a page, a site or its visitors as the output: the phrases the old page flow used for what a run builds, and (review
# F3) a bare "page", "homepage" or "landing" in any prompt string or role file, since every run reads them; the allowlist names the few
# places where the word is the browser's or the app's own.
OUTPUT_WORDS = re.compile(r"\b(?:web ?sites?|web ?pages?|landing(?: pages?)?|home ?pages?|one-page sites?|the site|the page|site visitors?|"
                          r"visitors?|on the page|your site|your page|site's|page's|pages?(?!-parses)|caf(?:e|\u00e9)s?)\b", re.I)      # page-parses: the id of an HTML file check
# (b) code that branches on a form or an output name, or a name that carries an old form
FORM_CODE = re.compile(r"""==\s*["'](?:website|page|agent)["']|["'](?:website|page|agent)["']\s*[!=]=|"""
                       r"""\bform\s*(?:==|!=|in)\s*[\(\["']|\bis_page\s*\(|\bLEGACY_PAGE\b|\bPAGE_FILE\b|\brates_agent\b|\brates_prd\b|"""
                       r"""templates/agent\b|\bagent_file\b|\bsite_name\b|["']index\.html["']|"""
                       # review F4: any comparison of the run's output name with a string literal, whatever the name
                       r"""\bself\s*\.\s*output\s*[!=]=\s*[rbfu]*["']|["']\s*[!=]=\s*self\s*\.\s*output\b|"""
                       r"""\bout\s*(?:\[\s*["']output["']\s*\]|\.\s*get\s*\(\s*["']output["']\s*\))\s*[!=]=\s*[rbfu]*["']|"""
                       # any test of a form, whatever it is compared with (a variable too), and the form read from a dict
                       r"""\bform\s*(?:==|!=)|\bform\s+(?:not\s+)?in\s*[\(\[\{]|["']form["']\s*(?:\]|\))\s*(?:==|!=|in\b)|"""
                       # a default deliverable file that is an HTML file: assigned, a default argument, `or "x.html"`, .get(k, "x.html")
                       # (a file name, not a bare extension such as endswith((".html", ".htm")))
                       r"""(?<![=!<>])=\s*[rbfu]*["'][\w-][^"'\s]*\.html?["']|\bor\s+[rbfu]*["'][\w-][^"'\s]*\.html?["']|"""
                       r""",\s*[rbfu]*["'][\w-][^"'\s]*\.html?["']\s*\)""")

# The allowlist: (the file relative to the engine folder, as a regular expression; the rule; a regular expression the flagged text must
# match). Keep it short; each entry says why.
ALLOW = (
    # history reader: runs saved before D780 called their folder form "agent"; the library's catalog still tells a program by it (views.is_program_form)
    (r"views\.py", "b", r"form in \("),
    # a folder run's preview shows the folder as a browser would, by its own index.html when it holds one; nothing writes or asks for it
    (r"views\.py", "b", r"index\.html"),
    # older charters held their name in site_name; it is read as a title only (j2_types.TITLE_KEYS and title_of, the saved charter's
    # model, its views and the run list's output node)
    (r"j2_types\.py|j2_agent_models\.py|j2_agent_views\.py|fnodes/output\.py", "b", r"site_name"),
    # the host project capability keeps its own path (owner, 21 Dec): its charter names the project in site_name and its prompt tells
    # Identity the work is not a website
    (r"capabilities/project\.py", "b", r"site_name"),
    (r"capabilities/project\.py", "a", r"website|visitors|pages?"),
    # the template library's own data, restored at main's version with the library (the owner, 22 Dec 2026): its settings file and its
    # website preset describe the templates of a page as data; no rule of a run reads them by a deliverable's name (j2_types.template_artifact
    # gives a run's builders the goal generic, or a host output its own)
    (r"templates/library-settings\.json|templates/website/generic\.json", "a", r"website|page"),
    (r"templates/library-settings\.json", "b", r"site_name"),
    # ... and the library's module reads the name older charters held (site_name) when it names a business in a template's need
    (r"j2_template_lib\.py", "b", r"site_name"),
    # the app's own pages, not a run's output: the start page (capabilities/select.py), the department's page.json (paths.py, api/ctx.py)
    # and the document reader's "On this page" navigation (doc_reader.py renders a written document for the owner)
    (r"capabilities/select\.py|paths\.py|api/ctx\.py|doc_reader\.py", "a", r"^page$"),
    # by file extension, never by a run's name: atom/1's make form of an .html file and of an anchored section of a run saved before D780
    # (j2_schema.py, the schema's own vocabulary), and the kind of frame an .html result opens in (runout.page, PAGE_KINDS)
    (r"j2_schema\.py|runout\.py", "a", r"^page$"),
    # the kinds of record an audit saved before D780 held (screenshot, page, ...), read by the saved run's model only
    (r"j2_agent_models\.py", "a", r"^page$"),
    # the browser runner of the HTML file checks (element-count, tap-targets, behavior-steps) opens the file in Chrome; its notes use the
    # browser's own word for what it loaded
    (r"j2_check\.py", "a", r"page"),
    # ... and writes its own scratch files (site.html, wrap.html, shot.html) in a temporary folder: never a deliverable
    (r"j2_check\.py", "b", r"\.html"),
    # the app's own page file, served by the engine's views (never a run's output)
    (r"views\.py", "b", r"j2_ui\.html"),
    # atom/1's output forms (make: doc, code, page, ...; do: send, behaviour), the schema's vocabulary for one atom's output, never the
    # run's form: the views, the map and the atom schema tell a send deed and a final output by them
    (r"j2_schema\.py|j2_map\.py", "b", r"form"),
    # the document form of a type entry: the host's project output (capabilities) and the artifacts rows of runs saved before D780
    # (forms.is_document; j2_artifacts lists such a run's documents); host/export tells the one path's own form (j2_types.FORM)
    (r"forms\.py|j2_artifacts\.py|host/export\.py", "b", r"form"),
)


def _sources():
    """Every engine file a run reads: Python, the role files and data, templates and conditions (not VENDORED.md, the patch history)."""
    for root, dirs, files in os.walk(ENGINE):
        dirs[:] = [d for d in dirs if d != "__pycache__"]
        rel_root = os.path.relpath(root, ENGINE).replace(os.sep, "/")
        for f in sorted(files):
            rel = f if rel_root == "." else f"{rel_root}/{f}"
            data_dir = rel.split("/")[0] in ("templates", "conditions") or rel.startswith("agents/j2/")
            if f.endswith(".py") or (data_dir and f.endswith((".md", ".json"))):
                yield rel


def _docstring_lines(tree):
    lines = set()
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) and node.body:
            first = node.body[0]
            if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant) and isinstance(first.value.value, str):
                lines.update(range(first.lineno, first.end_lineno + 1))
    return lines


def _literal_text(token):
    """A string token's text as a reader sees it: an f-string's {expressions} are code, not words (blanked, so line numbers hold)."""
    if not re.match(r"(?i)[rbu]*f", token):
        return token
    token = token.replace("{{", "  ").replace("}}", "  ")
    while True:
        cut = re.sub(r"\{[^{}]*\}", lambda m: re.sub(r"[^\n]", " ", m.group(0)), token)
        if cut == token:
            return cut
        token = cut


def scan_python(rel, text):
    """(rel, line, rule, text) for each finding of a Python file: rule a in its string literals (not docstrings), rule b in its code with
    the comments and docstrings taken out."""
    out = []
    docs = _docstring_lines(ast.parse(text))
    code = {}
    for tok in tokenize.generate_tokens(io.StringIO(text).readline):
        if tok.type == tokenize.COMMENT or tok.start[0] in docs:
            continue
        if tok.type == tokenize.STRING:
            literal = _literal_text(tok.string)
            for m in OUTPUT_WORDS.finditer(literal):
                line = tok.start[0] + literal[:m.start()].count("\n")
                out.append((rel, line, "a", m.group(0)))
        code.setdefault(tok.start[0], []).append(tok.string)
    for n, parts in sorted(code.items()):
        line = " ".join(parts)
        for m in FORM_CODE.finditer(line):
            out.append((rel, n, "b", m.group(0)))
    return out


def scan_data(rel, text):
    """(rel, line, rule, text) for a role, template or condition file: every line is read (they are prompts or the data prompts are made of)."""
    out = []
    for n, line in enumerate(text.splitlines(), 1):
        out += [(rel, n, "a", m.group(0)) for m in OUTPUT_WORDS.finditer(line)]
        out += [(rel, n, "b", m.group(0)) for m in FORM_CODE.finditer(line)]
    return out


def scan(rel, text):
    return scan_python(rel, text) if rel.endswith(".py") else scan_data(rel, text)


def allowed(finding):
    rel, _, rule, hit = finding
    return any(re.fullmatch(f, rel) and rule == r and re.search(p, hit) for f, r, p in ALLOW)


def raw_findings():
    out = []
    for rel in _sources():
        with open(os.path.join(ENGINE, rel), encoding="utf-8") as fh:
            out += scan(rel, fh.read())
    return out


def findings():
    return [x for x in raw_findings() if not allowed(x)]


def test_no_engine_source_names_a_page_or_branches_on_a_form():
    found = findings()
    assert not found, "\n".join(f"{r}:{n} [{rule}] {hit}" for r, n, rule, hit in found)


def test_every_allowlist_entry_is_still_needed():
    """An entry that excuses nothing is taken out, so the allowlist only shrinks as history goes."""
    raw = raw_findings()
    for f, r, p in ALLOW:
        assert any(re.fullmatch(f, rel) and rule == r and re.search(p, hit) for rel, _, rule, hit in raw), (f, r, p)


def test_the_guard_reports_a_planted_form_branch_and_a_page_word(tmp_path):
    """Planted case: a copy of j2_types.py with a branch on the name "website" and a prompt string naming the site is reported, on the lines
    they were planted on; the untouched copy is not."""
    rel = "j2_types.py"
    with open(os.path.join(ENGINE, rel), encoding="utf-8") as fh:
        text = fh.read()
    clean = [x for x in scan(rel, text) if not allowed(x)]
    planted = text + ('\n\ndef _planted(self):\n    if self.output == "website":\n'
                      '        return "Build the site so visitors can book a table."\n')
    copy = tmp_path / rel
    copy.write_text(planted, encoding="utf-8")
    got = [x for x in scan(rel, copy.read_text(encoding="utf-8")) if not allowed(x)]
    new = [x for x in got if x not in clean]
    first = text.count("\n") + 4
    assert {hit for _, n, rule, hit in new if (n, rule) == (first, "b")} & {'== "website"', 'self . output == "'}, new      # F4: the wider rule matches first
    assert {(n, rule) for _, n, rule, _ in new} >= {(first, "b"), (first + 1, "a")}, new
    assert not clean, clean


def test_the_guard_reports_a_synonym_a_branch_on_another_output_name_and_an_html_default(tmp_path):
    """Review F4, planted case: a prompt naming a cafe, a branch on `self.output == "report"` and a default deliverable `"main.html"` in a
    copy of j2_types.py are each reported on the line they were planted on; so are `out["output"] == "x"` and `form in (...)`."""
    rel = "j2_types.py"
    with open(os.path.join(ENGINE, rel), encoding="utf-8") as fh:
        text = fh.read()
    clean = [x for x in scan(rel, text) if not allowed(x)]
    planted = text + ('\n\ndef _planted(self, out, form):\n'
                      '    note = "Write the menu for the cafe."\n'
                      '    if self.output == "report":\n'
                      '        file = "main.html"\n'
                      '    if out["output"] == "x" or form in ("a", "b"):\n'
                      '        return note\n')
    copy = tmp_path / rel
    copy.write_text(planted, encoding="utf-8")
    new = [x for x in scan(rel, copy.read_text(encoding="utf-8")) if not allowed(x) and x not in clean]
    first = text.count("\n") + 4
    got = {(n, rule) for _, n, rule, _ in new}
    assert {(first, "a"), (first + 1, "b"), (first + 2, "b"), (first + 3, "b")} <= got, new
    hits = {hit for _, _, _, hit in new}
    assert any("cafe" in h for h in hits) and any("self . output ==" in h for h in hits), hits
    assert any("main.html" in h for h in hits) and any("output" in h and "]" in h for h in hits) and any(h.startswith("form") for h in hits), hits
    assert not clean, clean
