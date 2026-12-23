"""file_shape: one checker per workflow-template rule type.

Pure: reads text, returns {"actual", "pass", "evidence"}. It imports nothing from j2.py (the markdown heading rules
are copies of j2.MD_HEADING, strip_md and md_sections). `pass` is True, False, or None when the check could not run
(opened_this_run with no record of fetched pages, or a malformed rule that raised). Python 3.9 syntax throughout.
"""
import ast
import fnmatch
import json
import os
import re
from typing import Any, List, Optional, Set, Tuple
from urllib.parse import urlsplit

MAX_BYTES = 2_000_000

# ---- copies of the j2 markdown rules (not imported)
MD_HEADING = re.compile(r"^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$")


def strip_md(t: Any) -> str:
    """Text without markdown emphasis and code marks."""
    return re.sub(r"[*_`]+", "", str(t))


def squash(t: Any) -> str:
    """Case-insensitive, whitespace collapsed."""
    return re.sub(r"\s+", " ", str(t)).strip().lower()


def sections(text: str) -> List[Tuple[int, str, str]]:
    """[(level, heading, body)] for every markdown heading; a body runs to the next heading of the same or a higher
    level, so it includes its subsections."""
    lines = str(text).splitlines()
    heads = [(i, len(m[1]), strip_md(m[2]).strip()) for i, ln in enumerate(lines) if (m := MD_HEADING.match(ln))]
    return [(lv, h, "\n".join(lines[i + 1:next((j for j, l2, _ in heads[k + 1:] if l2 <= lv), len(lines))]))
            for k, (i, lv, h) in enumerate(heads)]


def heading_matches(pattern: str, heading: str) -> bool:
    """Both lowercased, markdown marks stripped, spacing squashed. With `*` in the pattern the pattern must match the
    whole heading (`*` is any run of characters); without it the heading must start with the pattern."""
    p, h = squash(strip_md(pattern)), squash(strip_md(heading))
    if not p:
        return False
    if "*" in p:
        return fnmatch.fnmatchcase(h, p)
    return h.startswith(p)


def scope(text: str, within: Optional[str]) -> Optional[str]:
    """The body of the first heading that matches `within`; the whole text when `within` is None; None when no
    heading matches."""
    if within is None:
        return text
    return next((b for _, h, b in sections(text) if heading_matches(within, h)), None)


# ---- urls
_URL = re.compile(r"https?://[^\s>|\]\"']+")      # a table cell's `|`, a link's `]` and a quote end a URL
_CODE = re.compile(r"^ {0,3}(```|~~~)[^\n]*\n.*?^ {0,3}\1[^\n]*$|(`+)(?!`)[^\n]+?(?<!`)\2(?!`)", re.M | re.S)   # D780: fenced blocks, inline spans


def norm_url(u: str) -> str:
    """Lowercase scheme and host, no fragment, no trailing `/`."""
    s = urlsplit(str(u).strip())
    base = f"{s.scheme.lower()}://{s.netloc.lower()}{s.path.rstrip('/')}"
    return base + (f"?{s.query}" if s.query else "")


def urls_in(text: str) -> List[str]:
    """Each http(s) URL, ended by a space, `>`, `|`, `]` or a quote, with trailing `.,;:)`, backticks and markdown
    emphasis (`*`, `_`) stripped. A URL with an empty host or a `<` or `{` in it is a placeholder and is skipped."""
    out = []
    for m in _URL.finditer(str(text)):
        u = m.group(0).rstrip(".,;:)`*_")
        if "<" in u or "{" in u:
            continue
        try:
            host = urlsplit(u).hostname
        except ValueError:
            continue
        if host:
            out.append(u)
    return out


# ---- helpers
Res = Tuple[Any, Optional[bool], str]


def _words(text: str) -> int:
    return len(re.findall(r"\w+", strip_md(text)))


def _lines(text: str) -> int:
    return sum(1 for ln in str(text).splitlines() if ln.strip())


def _bounds(n: int, rule: dict, lo: str, hi: str) -> List[str]:
    """What is wrong with the count n against the rule's minimum `lo` and maximum `hi` (empty when nothing)."""
    bad = []
    if rule.get(lo) is not None and n < rule[lo]:
        bad.append(f"{n} < {lo} {rule[lo]}")
    if rule.get(hi) is not None and n > rule[hi]:
        bad.append(f"{n} > {hi} {rule[hi]}")
    return bad


def _cells(line: str) -> List[str]:
    s = line.strip()
    s = s[1:] if s.startswith("|") else s
    s = s[:-1] if s.endswith("|") and not s.endswith("\\|") else s
    return [c.strip() for c in re.split(r"(?<!\\)\|", s)]


_SEP = re.compile(r"^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$")


def _tables(text: str) -> List[Tuple[List[str], List[List[str]]]]:
    """[(header cells, rows)] for each markdown table: a `|` line, a `|---|` separator, then `|` lines."""
    lines = str(text).splitlines()
    out = []
    i = 0
    while i < len(lines) - 1:
        if "|" in lines[i] and lines[i].strip().startswith("|") and "-" in lines[i + 1] and _SEP.match(lines[i + 1]) \
                and "|" in lines[i + 1]:
            rows = []
            j = i + 2
            while j < len(lines) and lines[j].strip().startswith("|"):
                rows.append(_cells(lines[j]))
                j += 1
            out.append((_cells(lines[i]), rows))
            i = j
        else:
            i += 1
    return out


def _col(header: List[str], name: str) -> int:
    want = squash(strip_md(name))
    return next((k for k, h in enumerate(header) if squash(strip_md(h)) == want), -1)


# ---- rules
def _need(rule: dict, key: str) -> Any:
    if key not in rule:
        raise ValueError(f"rule {rule.get('rule')} has no '{key}'")
    return rule[key]


def _r_heading(rule: dict, text: str) -> Res:
    want, level = _need(rule, "text"), _need(rule, "level")
    found = [(lv, h, b) for lv, h, b in sections(text) if lv == level and heading_matches(want, h)]
    if not found:
        return 0, False, f"no heading of level {level} matching '{want}'"
    worst = ""
    for lv, h, b in found:
        bad = _bounds(_lines(b), rule, "min_lines", "max_lines") + _bounds(_words(b), rule, "min_words", "max_words")
        if not bad:
            return len(found), True, f"heading '{h}' found ({_lines(b)} lines, {_words(b)} words)"
        worst = worst or f"heading '{h}': " + ", ".join(bad)
    return len(found), False, worst


def _r_block(rule: dict, text: str) -> Res:
    starts = _need(rule, "starts")
    paras = [p.lstrip() for p in re.split(r"\n\s*\n", str(text))]
    hit = next((p for p in paras if p.startswith(starts)), None)
    return (1 if hit else 0), hit is not None, (f"a paragraph starts with '{starts}'" if hit
                                                else f"no paragraph starts with '{starts}'")


def _r_table(rule: dict, text: str) -> Res:
    cols = _need(rule, "columns")
    for header, rows in _tables(text):
        if all(_col(header, c) >= 0 for c in cols):
            bad = _bounds(len(rows), rule, "min_rows", "max_rows")
            return len(rows), not bad, (f"table with {len(rows)} rows" if not bad else "table: " + ", ".join(bad))
    return 0, False, "no table with the columns " + ", ".join(f"'{c}'" for c in cols)


def _r_values_cover(rule: dict, text: str) -> Res:
    column, values = _need(rule, "column"), _need(rule, "values")
    for header, rows in _tables(text):
        k = _col(header, column)
        if k < 0:
            continue
        cells = [squash(strip_md(r[k])) for r in rows if k < len(r)]
        missing = [v for v in values if not any(squash(strip_md(v)) in c for c in cells)]
        return len(values) - len(missing), not missing, ("every value is in column '%s'" % column if not missing
                                                         else "column '%s' lacks: %s" % (column, ", ".join(missing)))
    return 0, False, f"no table with a column '{column}'"


_ITEM = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s")


def _r_list(rule: dict, text: str) -> Res:
    n = sum(1 for ln in str(text).splitlines() if _ITEM.match(ln))
    bad = _bounds(n, rule, "min_items", "max_items")
    return n, not bad, (f"{n} list items" if not bad else "list: " + ", ".join(bad))


def _r_contains_all(rule: dict, text: str) -> Res:
    hay = squash(strip_md(text))
    values = _need(rule, "values")
    missing = [v for v in values if squash(strip_md(v)) not in hay]
    return len(values) - len(missing), not missing, ("every value is present" if not missing
                                                     else "missing: " + ", ".join(missing))


def _r_contains_none(rule: dict, text: str) -> Res:
    present = [v for v in _need(rule, "values") if v in str(text)]
    return len(present), not present, ("none of the values is present" if not present
                                       else "found, but must be absent: " + ", ".join(present))      # D800


def _r_min_words(rule: dict, text: str) -> Res:
    n = _words(text)
    bad = _bounds(n, rule, "min", "max_words")
    return n, not bad, (f"{n} words" if not bad else "words: " + ", ".join(bad))


def _host_ok(url: str, domains: List[str]) -> bool:
    host = (urlsplit(url).hostname or "").lower()
    return any(host == d.lower() or host.endswith("." + d.lower()) for d in domains)


def _r_urls(rule: dict, text: str, fetched: Optional[Set[str]]) -> Res:
    urls = urls_in(text)
    if not urls:
        return 0, False, "no URL in scope"
    domains = rule.get("domains") or []
    if domains:
        off = [u for u in urls if not _host_ok(u, domains)]
        if off:
            return len(urls), False, "URL outside the allowed domains: " + ", ".join(off[:3])
    if rule.get("opened_this_run"):
        if fetched is None:
            return len(urls), None, "cannot tell which URLs were fetched this run"
        cited = urls_in(_CODE.sub(" ", str(text)))      # D780: a URL in code is a name (an OAuth scope, an endpoint), no page read
        unopened = [u for u in cited if norm_url(u) not in fetched]
        if unopened:
            return len(urls) - len(unopened), False, ("not fetched this run: " + ", ".join(unopened[:3]) +
                                                      " (a URL that names something rather than cites a source goes in `code`)")
    return len(urls), True, f"{len(urls)} URLs, all allowed" + (" and fetched" if rule.get("opened_this_run") else "")


FIELD_TYPES = {"string": lambda v: isinstance(v, str),
               "integer": lambda v: isinstance(v, int) and not isinstance(v, bool),
               "number": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
               "boolean": lambda v: isinstance(v, bool),
               "list": lambda v: isinstance(v, list),
               "object": lambda v: isinstance(v, dict)}


def _field_error(f: dict, data: dict) -> Optional[str]:
    """What is wrong with one field `f` ({name, type, required, nullable, enum}) of the JSON object `data`, or None. Checked
    by hand over the plain dict, so any name (`_id`, `model_config`, `schema`) is a field like another. An unknown `type`
    raises KeyError (the rule is malformed: the check could not run)."""
    name = f["name"]
    ok = FIELD_TYPES[f.get("type", "string")]
    if name not in data:
        return f"{name}: field required" if f.get("required") else None
    v = data[name]
    if v is None:
        return None if f.get("nullable") else f"{name}: null is not allowed"
    enum = f.get("enum")
    if enum:
        if not any(v == e and type(v) is type(e) for e in enum):
            return f"{name}: {v!r} is not one of {', '.join(repr(e) for e in enum)}"
        return None
    return None if ok(v) else f"{name}: {type(v).__name__} is not of type {f.get('type', 'string')}"


def _r_fields(rule: dict, text: str) -> Res:
    try:
        data = json.loads(text)
    except ValueError as e:
        return None, False, f"not valid JSON: {e}"
    if not isinstance(data, dict):
        return None, False, "the JSON is not an object"
    fields = _need(rule, "fields")
    errs = [x for x in (_field_error(f, data) for f in fields) if x]
    if errs:
        return len(errs), False, "; ".join(errs)
    return 0, True, f"{len(fields)} fields checked"


def _top_assigned(tree: ast.AST) -> Set[str]:
    """D780: the names a module binds by assignment at its top level (`TAGS = [...]`, `CAP: int = 10`, `A, B = 1, 2`):
    a constant is defined as surely as a function. Only plain names count; `x.y = 1` and `x[0] = 1` bind nothing new."""
    out: Set[str] = set()

    def names(t):
        if isinstance(t, ast.Name):
            out.add(t.id)
        elif isinstance(t, (ast.Tuple, ast.List)):
            for e in t.elts:
                names(e.value if isinstance(e, ast.Starred) else e)

    for node in getattr(tree, "body", []):
        if isinstance(node, ast.Assign):
            for t in node.targets:
                names(t)
        elif isinstance(node, ast.AnnAssign):
            names(node.target)
    return out


def _r_defines(rule: dict, tree: ast.AST) -> Res:
    have = {n.name for n in ast.walk(tree) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))}
    have |= _top_assigned(tree)
    names = _need(rule, "names")
    missing = [n for n in names if n not in have]
    return len(names) - len(missing), not missing, ("every name is defined" if not missing
                                                    else "not defined: " + ", ".join(missing))


def _r_imports_none(rule: dict, tree: ast.AST) -> Res:
    got = set()
    for n in ast.walk(tree):
        if isinstance(n, ast.Import):
            got.update(a.name for a in n.names)
        elif isinstance(n, ast.ImportFrom) and n.module and not n.level:
            got.add(n.module)
            got.update(f"{n.module}.{a.name}" for a in n.names)
    banned = [m for m in _need(rule, "modules") if any(g == m or g.startswith(m + ".") for g in got)]
    return len(banned), not banned, ("none of the modules is imported" if not banned
                                     else "imports: " + ", ".join(banned))


MARKDOWN_RULES = {"heading": _r_heading, "block": _r_block, "table": _r_table, "values_cover": _r_values_cover,
                  "list": _r_list}
ANY_RULES = {"contains_all": _r_contains_all, "contains_none": _r_contains_none, "min_words": _r_min_words}
SCOPED = set(MARKDOWN_RULES) | set(ANY_RULES) | {"urls"}


def _fail(evidence: str, actual: Any = None) -> dict:
    return {"actual": actual, "pass": False, "evidence": evidence}


def check(rule: dict, fmt: str, text: Optional[str], fetched: Optional[Set[str]] = None) -> dict:
    """One rule against one file's text. text=None: the file is missing. fetched=None: nothing is known about fetched
    pages, so opened_this_run gives pass None."""
    kind = rule.get("rule") if isinstance(rule, dict) else None
    known = set(MARKDOWN_RULES) | set(ANY_RULES) | {"urls", "fields", "defines", "imports_none"}
    if kind not in known:
        return _fail(f"unknown rule {kind}")
    if text is None:
        return _fail("file not found")
    allowed = {"markdown": set(MARKDOWN_RULES), "json": {"fields"}, "python": {"defines", "imports_none"}}.get(fmt, set())
    if kind not in set(ANY_RULES) | {"urls"} | allowed:
        return _fail(f"rule {kind} does not apply to format {fmt}")
    try:
        if kind in ("defines", "imports_none"):
            try:
                tree = ast.parse(text)
            except (SyntaxError, ValueError) as e:
                return _fail(f"python does not parse: {e}")
            actual, ok, ev = (_r_defines if kind == "defines" else _r_imports_none)(rule, tree)
        elif kind == "fields":
            actual, ok, ev = _r_fields(rule, text)
        else:
            body = scope(text, rule.get("within")) if fmt == "markdown" or rule.get("within") else text
            if body is None:
                return _fail(f"no heading matching '{rule.get('within')}'")
            if kind == "urls":
                actual, ok, ev = _r_urls(rule, body, fetched)
            else:
                actual, ok, ev = (MARKDOWN_RULES.get(kind) or ANY_RULES[kind])(rule, body)
    except Exception as e:  # a malformed rule could not run: pass None with evidence, never a failure and never a raise
        return {"actual": None, "pass": None, "evidence": f"rule {kind} could not run: {type(e).__name__}: {e}"}
    return {"actual": actual, "pass": ok, "evidence": ev}


def check_binary(rule: Any, path: str) -> dict:
    """D771: one rule of the format `binary` against a file that is no text: how it starts, or how big it is. Its content is never read as characters, and no size is too big."""
    from .wf_template import signature_bytes
    kind = rule.get("rule") if isinstance(rule, dict) else None
    try:
        size = os.path.getsize(path)
        if kind == "min_bytes" and isinstance(rule.get("min"), int):
            return {"actual": size, "pass": size >= rule["min"], "evidence": f"{size} bytes (at least {rule['min']})"}
        want = signature_bytes(rule) if kind == "signature" else None
        if want is None:
            return _fail(f"rule {kind} does not apply to format binary")
        with open(path, "rb") as f:
            got = f.read(len(want))
    except OSError as e:
        return _fail(f"file could not be read: {e.__class__.__name__}")
    return {"actual": got.hex(), "pass": got == want, "evidence": f"starts with {got!r}" + ("" if got == want else f", not {want!r}")}


def run(c: dict, root: str, fetched: Optional[Set[str]] = None) -> dict:
    """The file-shape check c: read root/c["target"] and check it. Never raises, never reads outside root."""
    target = str(c.get("target", ""))
    real_root = os.path.realpath(root)
    path = os.path.realpath(os.path.join(real_root, target))
    try:
        inside = os.path.commonpath([real_root, path]) == real_root
    except ValueError:
        inside = False
    if not target or not inside:
        return _fail("path is outside the run folder")
    if not os.path.isfile(path):
        return _fail(f"file not found: {target}")
    if c.get("format") == "binary":
        return check_binary(c.get("rule"), path)
    try:
        if os.path.getsize(path) > MAX_BYTES:
            return _fail(f"file is over {MAX_BYTES} bytes")
        with open(path, "rb") as f:
            raw = f.read(MAX_BYTES + 1)
    except OSError as e:
        return _fail(f"file could not be read: {e.__class__.__name__}")
    if len(raw) > MAX_BYTES:
        return _fail(f"file is over {MAX_BYTES} bytes")
    text = raw.decode("utf-8", errors="replace")
    if "\ufffd" in text:
        return _fail(f"{target} is not UTF-8: a file that is no text (a font, an image) is checked with the format binary")
    return check(c.get("rule"), c.get("format", "text"), text, fetched)
