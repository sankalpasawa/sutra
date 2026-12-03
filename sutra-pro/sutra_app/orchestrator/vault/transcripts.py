"""Claude's saved transcripts of a run, found by the run folder's encoded path and rendered as markdown (DV5). A port of the old `session_reader.py`, cut to
what the Vault needs and read-only throughout: its `append_title` and `relocate` writers, its Gemini and Codex trees and its liveness are not here.

Where they are (the S0 spike): `<projects>/<encoded cwd>/<session id>.jsonl` for a session and `<projects>/<encoded cwd>/<session id>/subagents/**/agent-*.jsonl`
for each subagent it started. Claude names the folder after the working folder with every character that is not a letter or a digit turned into `-`. A run's
agents work inside the run folder, so the transcripts that belong to a run are the ones whose project folder is named after the run folder or a folder below it.
Only those are ever listed: the owner's other Claude sessions are theirs and are never put in the Vault.

Confinement (the old `read_agent`'s rule): a transcript is identified by the file the listing found; a client string is never joined onto a path, and the real
path of each file is checked to lie inside the real project folder it was found in, so a link cannot lead out.
"""
import glob
import json
import os
import re
from dataclasses import dataclass
from pathlib import Path

from sutra_app.orchestrator.vault.guards import inside
from sutra_app.orchestrator.vault.text import scrub_secrets

__all__ = ["TFile", "default_projects_dir", "encode_cwd", "discover", "render", "SESSION_ID", "PER_RUN_CAP", "RESULT_CAP"]

PER_RUN_CAP = 40                      # transcripts listed for one run (the newest)
READ_CAP = 6_000_000                  # bytes of one transcript read (a long session is tens of megabytes; the head is what a reader opens first)
RESULT_CAP = 1200                     # characters of one tool result shown
OUT_CAP = 600_000                     # characters of one rendered transcript
SESSION_ID = re.compile(r"^[A-Za-z0-9._-]{1,128}$")
_NON_ALNUM = re.compile(r"[^A-Za-z0-9]")


def default_projects_dir(environ=None) -> Path:
    """`$CLAUDE_CONFIG_DIR/projects` when the variable is set (the CLI's own override), else `~/.claude/projects`."""
    env = os.environ if environ is None else environ
    named = (env.get("CLAUDE_CONFIG_DIR") or "").strip()
    return (Path(named).expanduser() if named else Path.home() / ".claude") / "projects"


def encode_cwd(path: str) -> str:
    """The name Claude gives a working folder under `projects/`: every character that is not a letter or a digit becomes `-`. Applied to both sides of a
    comparison it is idempotent, so a project folder name matches whichever way the CLI treats an underscore."""
    return _NON_ALNUM.sub("-", str(path or ""))


@dataclass(frozen=True)
class TFile:
    """One transcript on disk. `agent` is "" for a session and `agent-<hex>` for a subagent; `session` is the session id in both cases."""

    session: str
    agent: str
    path: str
    root: str                         # the real project folder it was found in
    mtime: int
    size: int

    @property
    def tail(self) -> str:
        """The part of the vault path after `transcripts/<run id>/`."""
        return f"{self.session}/{self.agent}.md" if self.agent else f"{self.session}.md"


def _file_entry(path: str, project_real: str, session: str, agent: str) -> TFile | None:
    try:
        real = os.path.realpath(path)
        if not inside(real, project_real) or not os.path.isfile(real):
            return None
        st = os.stat(real)
    except (OSError, ValueError):
        return None
    return TFile(session=session, agent=agent, path=real, root=project_real, mtime=int(st.st_mtime), size=st.st_size)


def discover(projects_dir: str | os.PathLike | None, run_dir_real: str, projects_index: list[tuple[str, str]] | None = None, cap: int = PER_RUN_CAP,
             other_runs: tuple[str, ...] = ()) -> list[TFile]:
    """The transcripts that belong to the run folder `run_dir_real`, newest first, at most `cap`. `projects_index` is `[(normalised name, folder name)]`
    of the projects folder, listed once by the caller for all runs. `other_runs` are the real folders of the other runs: a project folder belongs to the run whose
    folder name matches it LONGEST, so a run named `j2-x` does not claim the sessions of `j2-x-2`. No file is read."""
    if projects_dir is None:
        return []
    root = str(projects_dir)
    index = projects_index if projects_index is not None else project_index(root)
    base = encode_cwd(run_dir_real)
    longer = [b for b in (encode_cwd(o) for o in other_runs) if len(b) > len(base)]
    found: list[TFile] = []
    for normal, name in index:
        if normal != base and not normal.startswith(base + "-"):
            continue
        if any(normal == b or normal.startswith(b + "-") for b in longer):
            continue
        project = os.path.join(root, name)
        try:
            project_real = os.path.realpath(project)
        except (OSError, ValueError):
            continue
        if not os.path.isdir(project_real):
            continue
        try:
            names = sorted(os.listdir(project_real))
        except OSError:
            continue
        for entry in names:
            full = os.path.join(project_real, entry)
            if entry.endswith(".jsonl") and SESSION_ID.match(entry[:-6]):
                hit = _file_entry(full, project_real, entry[:-6], "")
                if hit is not None:
                    found.append(hit)
            elif SESSION_ID.match(entry) and os.path.isdir(os.path.join(full, "subagents")) and not os.path.islink(full):
                pattern = os.path.join(glob.escape(os.path.join(full, "subagents")), "**", "agent-*.jsonl")
                for sub in glob.glob(pattern, recursive=True):
                    stem = os.path.basename(sub)[:-6]
                    if SESSION_ID.match(stem):
                        hit = _file_entry(sub, project_real, entry, stem)
                        if hit is not None:
                            found.append(hit)
    found.sort(key=lambda t: (-t.mtime, t.session, t.agent))
    unique: list[TFile] = []
    seen: set[str] = set()
    for t in found:
        if t.tail not in seen:
            seen.add(t.tail)
            unique.append(t)
    return unique[:cap]


def project_index(projects_dir: str) -> list[tuple[str, str]]:
    """`[(normalised name, name)]` of every folder under the projects folder; [] when it does not exist."""
    try:
        with os.scandir(projects_dir) as it:
            return sorted((encode_cwd(e.name), e.name) for e in it if e.is_dir(follow_symlinks=False))
    except OSError:
        return []


# ---- reading --------------------------------------------------------------------------------------------------------------------------------

#: The CLI's `--resume` handshake, verbatim: neither line was typed by anyone and neither is work (a closed vocabulary on purpose).
_RESUME_PROMPTS = frozenset({"continue from where you left off.", "continue from where you left off"})
_RESUME_REPLIES = frozenset({"no response requested.", "no response requested"})
_TOOL_INPUT_KEYS = ("command", "file_path", "path", "pattern", "query", "url", "prompt", "notebook_path", "description")


def _norm(text) -> str:
    return " ".join(str(text or "").split()).casefold()


def _text_of(content) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(str(b["text"]) for b in content if isinstance(b, dict) and b.get("type") == "text" and b.get("text"))
    return ""


def _is_tool_result(content) -> bool:
    return isinstance(content, list) and any(isinstance(b, dict) and b.get("type") == "tool_result" for b in content)


def _result_text(content) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(str(b["text"]) if b.get("type") == "text" and b.get("text") else "[image]"
                         for b in content if isinstance(b, dict) and b.get("type") in ("text", "image"))
    return ""


def _tool_input(inp) -> str:
    if not isinstance(inp, dict):
        return str(inp)[:400] if inp else ""
    for key in _TOOL_INPUT_KEYS:
        value = inp.get(key)
        if isinstance(value, str) and value.strip():
            return value[:600]
    try:
        return json.dumps(inp)[:600]
    except (TypeError, ValueError):
        return str(inp)[:600]


def parse(path: str) -> dict:
    """One transcript as chat-renderable messages: `{cwd, branch, messages, truncated}`. A subagent record has the same shape as a session record. A
    tool's output arrives in a later record than its call, so it is attached after the whole file is read."""
    messages: list[dict] = []
    results: dict[str, dict] = {}
    cwd = branch = ""
    pending_noop = False
    read = 0
    truncated = False
    try:
        with open(path, encoding="utf-8", errors="replace") as fh:
            for line in fh:
                read += len(line)
                if read > READ_CAP:
                    truncated = True
                    break
                try:
                    rec = json.loads(line)
                except ValueError:
                    continue
                if not isinstance(rec, dict):
                    continue
                cwd = cwd or str(rec.get("cwd") or "")
                branch = branch or str(rec.get("gitBranch") or "")
                kind = rec.get("type")
                msg = rec.get("message")
                if kind not in ("user", "assistant") or not isinstance(msg, dict):
                    continue
                content = msg.get("content")
                if kind == "user":
                    if isinstance(content, list):
                        for block in content:
                            if isinstance(block, dict) and block.get("type") == "tool_result":
                                results[str(block.get("tool_use_id"))] = {"output": _result_text(block.get("content")), "error": bool(block.get("is_error"))}
                    if _is_tool_result(content) or (rec.get("isMeta") and rec.get("sourceToolUseID")):
                        continue                                       # a tool's own output, and context a tool injected, are not something anyone said
                    text = _text_of(content).strip()
                    if rec.get("isMeta") and _norm(text) in _RESUME_PROMPTS:
                        pending_noop = True
                        continue
                    if text and not text.startswith("<"):
                        pending_noop = False
                        messages.append({"role": "user", "text": text, "ts": str(rec.get("timestamp") or ""), "calls": []})
                else:
                    text = _text_of(content).strip()
                    calls = [{"id": str(b.get("id")), "name": str(b.get("name") or ""), "input": _tool_input(b.get("input"))}
                             for b in (content if isinstance(content, list) else []) if isinstance(b, dict) and b.get("type") == "tool_use"]
                    if pending_noop and not calls and _norm(text) in _RESUME_REPLIES:
                        pending_noop = False
                        continue
                    pending_noop = False
                    if text or calls:
                        messages.append({"role": "assistant", "text": text, "ts": str(rec.get("timestamp") or ""), "calls": calls})
    except OSError:
        return {"cwd": "", "branch": "", "messages": [], "truncated": False}
    for message in messages:
        for call in message["calls"]:
            found = results.get(call["id"])
            if found:
                call["output"], call["error"] = found["output"], found["error"]
    return {"cwd": cwd, "branch": branch, "messages": messages, "truncated": truncated}


def _title(messages: list[dict], fallback: str) -> str:
    first = next((m["text"] for m in messages if m["role"] == "user"), "")
    match = re.search(r"(?im)^\s*(?:FEATURE|TASK|SCOPE|GOAL|OBJECTIVE|SUMMARY)\s*[:\-]\s*(.+)$", first)
    if match:
        return match.group(1).strip()[:80]
    for line in (ln.strip() for ln in first.splitlines() if ln.strip()):
        if not line.lower().startswith(("you are ", "you're ", "repo:", "you will ")):
            return line[:80]
    return fallback


def render(tfile: TFile) -> tuple[str, str, dict]:
    """`(title, markdown, meta)` of one transcript: a conversation as plain markdown, tool calls as one line each with a short output, every credential
    shape removed. Read-only."""
    parsed = parse(tfile.path)
    messages = parsed["messages"]
    fallback = f"Agent {tfile.agent[6:12]}" if tfile.agent else f"Session {tfile.session[:8]}"
    title = _title(messages, fallback)
    lines = [f"# {title}", "", f"> A Claude transcript, read only. Session `{tfile.session}`" + (f", agent `{tfile.agent}`" if tfile.agent else "")
             + f", {len(messages)} messages" + (f", folder `{parsed['cwd']}`" if parsed["cwd"] else "") + (f", branch `{parsed['branch']}`" if parsed["branch"] else "") + ".", ""]
    for message in messages:
        lines.append(f"## {'User' if message['role'] == 'user' else 'Assistant'}" + (f" · {message['ts']}" if message["ts"] else ""))
        if message["text"]:
            lines += ["", message["text"], ""]
        for call in message["calls"]:
            lines.append(f"- **{call['name'] or 'tool'}** `{call['input'].replace(chr(10), ' ')[:300]}`")
            output = (call.get("output") or "").strip()
            if output:
                shown = output[:RESULT_CAP] + (" …" if len(output) > RESULT_CAP else "")
                lines += ["", "  ```", *("  " + ln for ln in shown.splitlines()[:40]), "  ```", ""]
        lines.append("")
    if parsed["truncated"]:
        lines += ["", "_The transcript is longer than what is shown here._", ""]
    body = scrub_secrets("\n".join(lines))
    truncated = parsed["truncated"] or len(body) > OUT_CAP
    return title, body[:OUT_CAP], {"messages": len(messages), "cwd": parsed["cwd"], "branch": parsed["branch"], "truncated": truncated}
