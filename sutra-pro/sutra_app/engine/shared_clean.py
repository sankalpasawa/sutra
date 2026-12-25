"""The cleaning check of the central library (D501): what may leave this computer, and what may come in. Sutra's own module.

One item (a section template, a run template or a program artifact) is one folder. `check(folder, kind)` reads every file
of it and answers a list of findings; an empty list is the only pass. A share is refused on any finding, and a pulled item
with a finding is not taken into the library (shared_library.py). Nothing here writes, and no finding quotes what it found:
a finding names the file, the line and the rule, never the secret, the address or the path itself.

    rule            refused
    link            a symbolic link, or anything that is not a plain file or a folder
    outside         a file whose real place is not inside the item's own folder
    too-many        more than MAX_FILES files
    file-size       a file over MAX_FILE_BYTES
    item-size       the item over MAX_ITEM_BYTES in all
    secret-file     a key, token or credentials file by its name (artifact_store.SECRET_NAMES)
    run-data        a run's own records by name: logs, chat, receipts, inboxes, events, a real run's output (RUN_DATA)
    kind            a file a program artifact may not carry: only code and tests (PROGRAM_EXT); for a template, a file that
                    is not one of its own (TEMPLATE_FILES)
    executable      a file that may be run as a program by its mode
    not-text        a file that is not UTF-8 text
    secret          text with the shape of a credential (connectors/egress.py's shapes, the ones every outgoing prompt is
                    checked against), or one of the app's known secret values when a redactor is given
    home-path       a path under a person's home folder: /Users/<name>/, /home/<name>/, C:\\Users\\<name>\\, ~/
    email           an email address, other than one at a made-up domain (EXAMPLE_DOMAINS)
    phone           D881: a phone number: +<country> and 8 to 15 digits written any usual way, 415 555 2671 with spaces, dots,
                    hyphens or brackets, and ten digits that start 6 to 9 (98765 43210). A made-up one passes: a number that
                    ends in seven zeros, and the film numbers 555-0100 to 555-0199
    name            one of the names given in `names` (the people this computer knows: the caller passes them), as a whole word

    check(folder, kind, names=(), redact=None) -> [{"file", "line", "rule", "words"}]      kind: "template" | "run-template" | "program"
    refusal(findings)                           -> plain words for a person, or "" when there are none

A personal name the caller does not pass cannot be found by code; the pull request's review is the last check for that.
"""
import fnmatch
import os
import re
import stat

from sutra_app.connectors.egress import scan

from .artifact_store import SECRET_NAMES

__all__ = ["KINDS", "MAX_FILES", "MAX_FILE_BYTES", "MAX_ITEM_BYTES", "RUN_DATA", "PROGRAM_EXT", "TEMPLATE_FILES", "EXAMPLE_DOMAINS", "ITEM_FILE",
           "files_of", "check", "refusal"]

KINDS = ("template", "run-template", "program")
ITEM_FILE = "item.json"                 # the item's own table of files (shared_library.py); always allowed, and checked like any text
MAX_FILES = 200
MAX_FILE_BYTES = 256 * 1024
MAX_ITEM_BYTES = 2 * 1024 * 1024
MAX_FINDINGS = 50                       # of one item: the rest is counted, not listed
# a run's own records: never part of a shared item, whatever folder they sit in
RUN_DATA = ("*.log", "*.jsonl", "chat*", "receipts*", "inbox*", "events*", "trace*", "task.json", "live.json", "agent_live.json", "snapshot.json",
            "audits.json", "run_output", "run_output.*", "*.sqlite3", "*.db")
PROGRAM_EXT = frozenset({".py", ".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".sh", ".rb", ".go", ".rs", ".java", ".kt", ".swift", ".c", ".h",
                         ".cpp", ".hpp", ".cs", ".php", ".lua", ".sql", ".css", ".html", ".md", ".txt", ".toml", ".cfg", ".ini"})
TEMPLATE_FILES = {"template": frozenset({"spec.json"}), "run-template": frozenset({"template.json"})}
EXAMPLE_DOMAINS = ("example.com", "example.org", "example.net")      # and every name under .example, .test and .invalid (RFC 2606)
EXAMPLE_ENDINGS = (".example", ".test", ".invalid")

HOME_PATH = re.compile(r"""(?x)
      /(?:Users|home)/[^/\s"'<>:]+(?:/|\b)        # /Users/<name>/ and /home/<name>/
    | [A-Za-z]:\\+Users\\+[^\\\s"'<>:]+           # C:\Users\<name>
    | (?<![\w./-])~/                              # ~/ at the start of a path
""")
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)")
# measured on a real library and on this product's own text (D881): it finds the numbers and no line range, date, version or digest
PHONE = re.compile(r"""(?x)
      (?<![\w.+-])\+\d(?:[\s.-]?\(?\d\)?){7,14}(?![\w-])      # +<country> ..., one separator at most between two digits
    | (?<![\w.-])\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?![\w-])   # 415 555 2671, (415) 555-2671, 415.555.2671
    | (?<![\w.-])[6-9]\d{4}[\s-]?\d{5}(?![\w.-])               # 98765 43210, 9876543210
""")

WORDS = {
    "link": "a link, not a file of its own",
    "outside": "its real place is outside the item's folder",
    "too-many": f"the item has more than {MAX_FILES} files",
    "file-size": f"larger than {MAX_FILE_BYTES // 1024} KB",
    "item-size": f"the item is larger than {MAX_ITEM_BYTES // (1024 * 1024)} MB in all",
    "secret-file": "a key, token or credentials file by its name",
    "run-data": "a run's own record (a log, chat, receipts or a real run's output)",
    "kind": "not a kind of file this item may carry",
    "executable": "a file that can be run as a program",
    "not-text": "not text",
    "secret": "text with the shape of a secret",
    "home-path": "a path under a person's home folder",
    "email": "an email address",
    "phone": "a phone number",
    "name": "a person's name this computer knows",
}


def _finding(rel, rule, line=None):
    return {"file": rel, "line": line, "rule": rule, "words": WORDS[rule]}


def files_of(folder):
    """Every entry under `folder` that is not a folder, as paths relative to it with `/`, sorted. Links are listed, never followed."""
    out = []
    for base, dirs, names in os.walk(folder, followlinks=False):
        for d in list(dirs):
            if os.path.islink(os.path.join(base, d)):          # a linked folder is one entry: reported, never walked
                dirs.remove(d)
                names.append(d)
        for n in names:
            out.append(os.path.relpath(os.path.join(base, n), folder).replace(os.sep, "/"))
    return sorted(out)


def _is_example(domain):
    d = domain.lower().rstrip(".")
    return d in EXAMPLE_DOMAINS or any(d.endswith("." + e) for e in EXAMPLE_DOMAINS) or d.endswith(EXAMPLE_ENDINGS)


def _is_made_up_phone(text):
    digits = re.sub(r"\D", "", text)
    return digits.endswith("0000000") or digits[-7:-2] == "55501"


def _matches(rel, patterns):
    parts = rel.lower().split("/")
    return any(fnmatch.fnmatch(p, pat) for p in parts for pat in patterns)


def _name_patterns(names):
    out = []
    for n in names or ():
        n = str(n or "").strip()
        if len(n) >= 3:                                        # a one or two letter "name" would match everywhere
            out.append(re.compile(r"(?<![A-Za-z0-9])" + re.escape(n) + r"(?![A-Za-z0-9])", re.IGNORECASE))
    return out


def _text_findings(rel, text, names, redact):
    found = []
    if scan(text)[1] or (callable(redact) and redact(text) != text):
        line = next((i for i, row in enumerate(text.splitlines(), 1) if scan(row)[1] or (callable(redact) and redact(row) != row)), None)
        found.append(_finding(rel, "secret", line))            # a shape that spans lines (a key block) has no one line
    for i, row in enumerate(text.splitlines(), 1):
        if HOME_PATH.search(row):
            found.append(_finding(rel, "home-path", i))
        if any(not _is_example(m.group(1)) for m in EMAIL.finditer(row)):
            found.append(_finding(rel, "email", i))
        if any(not _is_made_up_phone(m.group(0)) for m in PHONE.finditer(row)):
            found.append(_finding(rel, "phone", i))
        if any(p.search(row) for p in names):
            found.append(_finding(rel, "name", i))
    return found


def check(folder, kind, names=(), redact=None):
    """The findings of one item's folder; [] is the only pass. `kind` not one of KINDS, or no such folder: one finding."""
    if kind not in KINDS or not os.path.isdir(folder) or os.path.islink(folder):
        return [_finding("", "kind")]
    try:
        root = os.path.realpath(folder)
    except (OSError, ValueError):
        return [_finding("", "outside")]
    rels = files_of(folder)
    found, total, patterns = [], 0, _name_patterns(names)
    if len(rels) > MAX_FILES:
        found.append(_finding("", "too-many"))
        rels = rels[:MAX_FILES]
    for rel in rels:
        path = os.path.join(folder, *rel.split("/"))
        try:
            mode = os.lstat(path).st_mode
        except OSError:
            found.append(_finding(rel, "link"))
            continue
        if not stat.S_ISREG(mode):
            found.append(_finding(rel, "link"))
            continue
        if not os.path.realpath(path).startswith(root + os.sep):
            found.append(_finding(rel, "outside"))
            continue
        if _matches(rel, SECRET_NAMES):
            found.append(_finding(rel, "secret-file"))
            continue
        if _matches(rel, RUN_DATA):
            found.append(_finding(rel, "run-data"))
            continue
        if rel != ITEM_FILE:
            if kind == "program":
                inside = rel.startswith("files/") and os.path.splitext(rel)[1].lower() in PROGRAM_EXT
            else:
                inside = rel in TEMPLATE_FILES[kind]
            if not inside:
                found.append(_finding(rel, "kind"))
                continue
        if mode & 0o111:
            found.append(_finding(rel, "executable"))
            continue
        size = os.path.getsize(path)
        total += size
        if size > MAX_FILE_BYTES:
            found.append(_finding(rel, "file-size"))
            continue
        try:
            with open(path, "rb") as f:
                text = f.read().decode("utf-8")
        except (OSError, UnicodeDecodeError):
            found.append(_finding(rel, "not-text"))
            continue
        if "\x00" in text:
            found.append(_finding(rel, "not-text"))
            continue
        found.extend(_text_findings(rel, text, patterns, redact))
    if total > MAX_ITEM_BYTES:
        found.append(_finding("", "item-size"))
    return found


def refusal(findings):
    """What a person reads when an item is refused: each finding as "<file>, line <n>: <words>", at most MAX_FINDINGS of them."""
    if not findings:
        return ""
    rows = []
    for f in findings[:MAX_FINDINGS]:
        where = (f["file"] or "the item") + (f", line {f['line']}" if f.get("line") else "")
        rows.append(f"{where}: {f['words']}")
    more = len(findings) - len(rows)
    return "; ".join(rows) + (f"; and {more} more" if more > 0 else "")
