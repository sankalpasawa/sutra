"""wf_template: the workflow template model, its lint (L1 to L8) and the step that compiles it into file-shape checks.

A template is a list of files, each with rules (see file_shape.py), and every rule names the `from` field of the
workflow it checks (goal, done_test, approach, research, delivers: n). Pure: no model call, no file read.
Python 3.9 syntax throughout.
"""
import fnmatch
import json
import os
import posixpath
import re
from typing import Any, Dict, FrozenSet, List, Optional, Pattern, Sequence

SCHEMA = "workflow-template/1"
FORMATS = ("markdown", "json", "python", "text", "binary")      # binary (D771): a file that is no text (a font, an image, an archive)

_ANY = frozenset({"contains_all", "contains_none", "min_words", "urls"})
RULES = {  # type: Dict[str, FrozenSet[str]]
    "markdown": _ANY | {"heading", "block", "table", "values_cover", "list"},
    "json": _ANY | {"fields"},
    "python": _ANY | {"defines", "imports_none"},
    "text": _ANY,
    "binary": frozenset({"signature", "min_bytes"}),
}
MAXIMA = frozenset({"max_lines", "max_words", "max_items", "max_rows"})
LIMIT_WORDS = re.compile(r"\b(at most|no more than|under|only|maximum|up to)\b", re.IGNORECASE)  # type: Pattern

_NUMBERS = ("min", "min_lines", "max_lines", "min_words", "max_words", "min_items", "max_items", "min_rows", "max_rows")
_LISTS = ("values", "columns", "names", "modules", "domains", "fields")
_REQUIRED = {"heading": ("text", "level"), "block": ("starts",), "table": ("columns",),
             "values_cover": ("column", "values"), "contains_all": ("values",), "contains_none": ("values",),
             "fields": ("fields",), "defines": ("names",), "imports_none": ("modules",),
             "min_bytes": ("min",)}
_STRINGS = ("starts", "column", "text", "within")
FIELD_TYPES = ("string", "integer", "number", "boolean", "list", "object")
_DELIVERS = re.compile(r"^delivers\s*:\s*(\d+)$", re.IGNORECASE)
OPTIONAL = frozenset({"goal", "approach"})      # L4 does not require these two to be named (the spec's L4); a rule may still name them
TEXT_MAX = 300      # a check's text, as the library's Check keeps it
_DRIVE = re.compile(r"^[A-Za-z]:")

TEMPLATE_FMT = ('"template": {"schema": "workflow-template/1", "files": [{"path": str, "format": '
                '"markdown"|"json"|"python"|"text"|"binary", "rules": [{"rule": str, ..., "from": str}]}], '
                '"unchecked": [{"from": str, "why": str}], "use_when": str (one line for later plans: the kind of work this template fits, '
                'with no name of this project)}|null (null only when it writes no file)')


def on() -> bool:
    """The switch, read on every call."""
    return os.environ.get("J2_WORKFLOW_TEMPLATES") == "1"


def norm_path(p: object, prefix: str = "") -> Optional[str]:
    """A posix normpath without a leading `./` and without `prefix/`. None for an empty, absolute, drive-letter or
    `..`-leading path."""
    if not isinstance(p, str) or not p.strip():
        return None
    s = p.strip().replace("\\", "/")
    if s.startswith("/") or _DRIVE.match(s):
        return None
    s = posixpath.normpath(s)
    if s in (".", "") or s == ".." or s.startswith("../"):
        return None
    if s.startswith("./"):
        s = s[2:]
    pre = posixpath.normpath(prefix.replace("\\", "/")) if prefix else ""
    if pre and pre != "." and s.startswith(pre + "/"):
        s = s[len(pre) + 1:]
    return s or None


def _from_key(x: object) -> str:
    """A `from` as the field key: `delivers : 3` becomes `delivers: 3`; anything else is stripped."""
    s = str(x).strip()
    m = _DELIVERS.match(s)
    return f"delivers: {int(m.group(1))}" if m else s


def fields_of(w: dict, done_when: Sequence[str] = ()) -> Dict[str, str]:
    """Each `from` key to the text it names."""
    out = {}  # type: Dict[str, str]
    for k in ("goal", "done_test", "approach"):
        if w.get(k):
            out[k] = str(w[k])
    if w.get("research"):
        out["research"] = json.dumps(w["research"], ensure_ascii=False, sort_keys=True, default=str)
    for n in (w.get("delivers") if isinstance(w.get("delivers"), list) else []):
        if isinstance(n, int) and not isinstance(n, bool) and n >= 1:
            out[f"delivers: {n}"] = str(done_when[n - 1]) if n <= len(done_when) else ""
    return out


def required_files(w: dict) -> List[str]:
    """The files the workflow must write: `writes`, plus the file part of `research.output`."""
    out = [x for x in (w.get("writes") if isinstance(w.get("writes"), list) else []) if isinstance(x, str) and x and not x.endswith("/")]
    r = w.get("research")
    if isinstance(r, dict) and isinstance(r.get("output"), str) and r["output"].strip():
        out.append(r["output"].split("#", 1)[0].strip())
    return list(dict.fromkeys(out))


def same_file(a: str, b: str) -> bool:
    """Two normalised paths name the same file: equal without regard to case, or equal once a leading folder (the output
    folder) is stripped from the one that is named with it."""
    x, y = a.lower(), b.lower()
    return x == y or ("/" in x and x.split("/", 1)[1] == y) or ("/" in y and y.split("/", 1)[1] == x)


def _field_fault(kind: str, f: object) -> Optional[str]:
    """L8 for one field of a `fields` rule: an object with a `name`, a known `type`, and an `enum` of scalars when present."""
    if not isinstance(f, dict) or not isinstance(f.get("name"), str) or not f["name"]:
        return f"L8: rule {kind} 'fields' must be objects with a 'name'"
    if f.get("type", "string") not in FIELD_TYPES:
        return f"L8: rule {kind} field '{f['name']}' has type {f.get('type')!r}, not one of {', '.join(FIELD_TYPES)}"
    enum = f.get("enum")
    if enum is not None and (not isinstance(enum, list) or not enum
                             or not all(isinstance(x, (str, int, float, bool)) for x in enum)):
        return f"L8: rule {kind} field '{f['name']}' 'enum' must be a non-empty list of strings, numbers or booleans"
    return None


def signature_bytes(rule: dict) -> Optional[bytes]:
    """D771: the bytes a `signature` rule says a file starts with; None when the rule does not say any."""
    if isinstance(rule.get("text"), str) and rule["text"] and rule["text"].isascii():
        return rule["text"].encode("ascii")
    try:
        return bytes.fromhex(rule["hex"]) or None
    except (KeyError, TypeError, ValueError):
        return None


def _pattern_fault(label: str, pat: object) -> Optional[str]:
    if not isinstance(pat, str) or not re.sub(r"[\s*_`]+", "", pat):
        return f"L8: {label} must be a non-empty pattern"
    try:
        re.compile(fnmatch.translate(pat))
    except re.error as e:
        return f"L8: {label} '{pat}' is not a valid pattern ({e})"
    return None


def rule_faults(rule: object, fmt: str) -> List[str]:
    """L1 for one rule (a dict, a known type for its format, `from` a string) and L8 (numbers, lists, patterns, the strings
    `starts`, `column`, `text` and `within`, and each field of a `fields` rule), so a rule that passes can always run."""
    if not isinstance(rule, dict):
        return ["L1: a rule must be an object"]
    kind = rule.get("rule")
    allowed = RULES.get(fmt, frozenset()) if isinstance(fmt, str) else frozenset()
    if not isinstance(kind, str) or kind not in allowed:
        return [f"L1: rule {kind} is not a rule of format {fmt} (allowed: {', '.join(sorted(allowed)) or 'none'})"]
    out = []
    if not isinstance(rule.get("from"), str) or not rule["from"].strip():
        out.append(f"L1: rule {kind} has no 'from' (a string naming the field it checks)")
    for key in _REQUIRED.get(kind, ()):
        if rule.get(key) is None:
            out.append(f"L1: rule {kind} has no '{key}'")
    if kind == "min_words" and rule.get("min") is None and rule.get("max_words") is None:
        out.append("L1: rule min_words has neither 'min' nor 'max_words'")
    for key in _NUMBERS:
        v = rule.get(key)
        if v is not None and (not isinstance(v, int) or isinstance(v, bool) or v < 0):
            out.append(f"L8: rule {kind} '{key}' must be an integer of 0 or more, not {v!r}")
    if "level" in rule and rule["level"] is not None:
        v = rule["level"]
        if not isinstance(v, int) or isinstance(v, bool) or not 1 <= v <= 6:
            out.append(f"L8: rule {kind} 'level' must be 1 to 6, not {v!r}")
    for key in _LISTS:
        if key not in rule or rule[key] is None:
            continue
        v = rule[key]
        if not isinstance(v, list) or not v:
            out.append(f"L8: rule {kind} '{key}' must be a non-empty list")
        elif key == "fields":
            out += list(dict.fromkeys(x for x in (_field_fault(kind, f) for f in v) if x))[:1]
        elif not all(isinstance(x, str) and x for x in v):
            out.append(f"L8: rule {kind} '{key}' must hold non-empty strings")
    for key in _STRINGS:
        if rule.get(key) is not None and not isinstance(rule[key], str):
            out.append(f"L8: rule {kind} '{key}' must be a string, not {type(rule[key]).__name__}")
    if kind == "heading" and isinstance(rule.get("text"), str):
        f = _pattern_fault("heading text", rule["text"])
        if f:
            out.append(f)
    if kind == "signature":      # D771
        text, hexed = rule.get("text"), rule.get("hex")
        if (text is None) == (hexed is None):
            out.append("L1: rule signature takes 'text' (the ASCII characters the file starts with) or 'hex' (the same as hex digits), one of the two")
        elif text is not None and not (isinstance(text, str) and text and text.isascii()):
            out.append("L8: rule signature 'text' must be ASCII characters")
        elif hexed is not None and signature_bytes(rule) is None:
            out.append(f"L8: rule signature 'hex' must be pairs of hex digits, not {hexed!r}")
    if isinstance(rule.get("within"), str):
        f = _pattern_fault("within", rule["within"])
        if f:
            out.append(f)
    return out


def lint(t: object, w: dict, done_when: Sequence[str] = ()) -> List[str]:
    """L1 to L8 for the template t of workflow w. Each fault starts `workflow <name>: template `."""
    pre = f"workflow {w.get('name')}: template "
    if not isinstance(t, dict):
        return [pre + "L1: the template must be an object"]
    if t.get("schema") != SCHEMA:
        return [pre + f"L1: schema must be '{SCHEMA}'"]
    files = t.get("files")
    if not isinstance(files, list) or not files:
        return [pre + "L1: 'files' must be a non-empty list"]
    faults = []  # type: List[str]
    unchecked = t.get("unchecked")
    if unchecked is None:
        unchecked = []
    if not isinstance(unchecked, list) or not all(
            isinstance(u, dict) and isinstance(u.get("from"), str) and isinstance(u.get("why"), str)
            and u["why"].strip() for u in unchecked):
        faults.append(pre + "L1: 'unchecked' must be a list of {from, why} with a reason")
        unchecked = []
    fields = fields_of(w, done_when)
    named = set()  # type: set
    paths = set()  # type: set
    for i, f in enumerate(files):
        if not isinstance(f, dict) or not isinstance(f.get("path"), str) or not isinstance(f.get("rules"), list):
            faults.append(pre + f"L1: file {i + 1} must be {{path, format, rules}}")
            continue
        fmt, p = f.get("format"), f["path"]
        if fmt not in FORMATS:
            faults.append(pre + f"L1: file {p} has format {fmt!r}, not one of {', '.join(FORMATS)}")
            continue
        np_ = norm_path(p)
        if np_ is None:
            faults.append(pre + f"L2: file path '{p}' is empty, absolute or leaves the output folder")
        else:
            paths.add(np_)
        good = []
        for r in f["rules"]:
            rf = rule_faults(r, fmt)
            faults += [pre + f"{p}: {x}" for x in rf]
            if isinstance(r, dict) and not rf:
                good.append(r)
        if not f["rules"]:
            faults.append(pre + f"L3: file {p} has no rule, so the template checks only that it exists")
        heads = {r["text"] for r in good if r.get("rule") == "heading" and isinstance(r.get("text"), str)}
        for r in good:
            key = _from_key(r["from"])
            named.add(key)
            if key not in fields:
                faults.append(pre + f"L5: file {p} rule {r['rule']} names '{r['from']}', which is not a field of the workflow")
            elif MAXIMA & set(k for k in r if r[k] is not None) and not LIMIT_WORDS.search(fields[key]):
                keys = ", ".join(sorted(k for k in MAXIMA if r.get(k) is not None))
                faults.append(pre + f"L6: file {p} rule {r['rule']} sets {keys}, but '{key}' has no word that allows a "
                              "maximum (at most, no more than, under, only, maximum, up to)")
            if isinstance(r.get("within"), str) and r["within"] not in heads:
                faults.append(pre + f"L7: file {p} rule {r['rule']} is within '{r['within']}', which no heading rule of "
                              "that file has as its text")
    for u in unchecked:
        key = _from_key(u["from"])
        named.add(key)
        if key not in fields:
            faults.append(pre + f"L5: unchecked names '{u['from']}', which is not a field of the workflow")
    for need in required_files(w):
        n = norm_path(need)
        if n is not None and not any(same_file(n, q) for q in paths):      # case and an output-folder prefix ignored
            faults.append(pre + f"L2: the workflow writes {n}, which the template does not cover")
    for key in fields:
        if key not in named and key not in OPTIONAL:
            faults.append(pre + f"L4: field '{key}' is checked by no rule and is not listed under 'unchecked'")
    return faults


def describe(rule: dict) -> str:
    """One plain sentence for a rule."""
    r = rule if isinstance(rule, dict) else {}
    kind = r.get("rule")
    where = f" within '{r['within']}'" if r.get("within") else ""

    def bounds(lo: str, hi: str, unit: str) -> str:
        parts = []
        if r.get(lo) is not None:
            parts.append(f"at least {r[lo]} {unit}")
        if r.get(hi) is not None:
            parts.append(f"at most {r[hi]} {unit}")
        return " and ".join(parts)

    def names(key: str) -> str:
        return ", ".join(str(x) for x in (r.get(key) or []))

    if kind == "heading":
        extra = "; ".join(x for x in (bounds("min_lines", "max_lines", "lines"), bounds("min_words", "max_words", "words")) if x)
        return f"a level {r.get('level')} heading '{r.get('text')}'{where}" + (f" with {extra}" if extra else "")
    if kind == "block":
        return f"a paragraph starting '{r.get('starts')}'{where}"
    if kind == "table":
        b = bounds("min_rows", "max_rows", "rows")
        return f"a table with the columns {names('columns')}{where}" + (f" and {b}" if b else "")
    if kind == "values_cover":
        return f"column '{r.get('column')}' holds each of {names('values')}{where}"
    if kind == "list":
        b = bounds("min_items", "max_items", "items")
        return f"a list{where}" + (f" with {b}" if b else "")
    if kind == "contains_all":
        return f"the text{where} has every one of {names('values')}"
    if kind == "contains_none":
        return f"the text{where} must contain none of {names('values')}"      # D800: "has none of X (present: X)" read as a contradiction
    if kind == "min_words":
        b = bounds("min", "max_words", "words")
        return f"the text{where} has {b or 'some words'}"
    if kind == "urls":
        d = f" on {names('domains')}" if r.get("domains") else ""
        o = ", each opened this run" if r.get("opened_this_run") else ""
        return f"URLs{where}{d}{o}"
    if kind == "fields":
        return "the JSON has the fields " + ", ".join(str(f.get("name")) for f in (r.get("fields") or []) if isinstance(f, dict))
    if kind == "signature":
        return f"the file starts with {r.get('text') or 'the bytes ' + str(r.get('hex'))}"
    if kind == "min_bytes":
        return f"the file has at least {r.get('min')} bytes"
    if kind == "defines":
        return f"the code defines {names('names')}"
    if kind == "imports_none":
        return f"the code imports none of {names('modules')}"
    return f"rule {kind}"


def compile_checks(t: dict, label: str) -> List[dict]:
    """One file-shape check per rule of a template that passed the lint. Its label is under `tpl` (a check holding
    `template` is the library's own shape), and its text is at most TEXT_MAX characters."""
    out = []
    for f in t.get("files") or []:
        path = norm_path(f.get("path")) or str(f.get("path"))
        for r in f.get("rules") or []:
            text = path + ": " + describe(r)
            out.append({"type": "file-shape", "target": path, "format": f.get("format"), "rule": r,
                        "text": text if len(text) <= TEXT_MAX else text[:TEXT_MAX - 3] + "...", "tpl": label})
    return out
