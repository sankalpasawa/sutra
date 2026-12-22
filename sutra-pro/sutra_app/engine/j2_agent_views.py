"""python3 j2_agent_views.py build <run_dir> | --all [--runs DIR]: the agent-readable JSON of every artifact of a saved run.

Each artifact of a run folder gets a Pydantic-validated JSON where j2_artifacts.agent_view() looks for it, so the
Artifacts pane's Agent-readable tab shows its model, its schema and the real "valid" mark:
  guides       artifacts/<name>.md        -> artifacts/<name>.json            (j2_agent_models.Guide and its kinds)
  records      goal.json, workflows.json, receipts.jsonl, conditions.json -> agent/<name>.json
  audits       audits.json                -> agent/audits/A-1.json, A-2.json, ...
Data a run did not save is written as "not recorded"; nothing is guessed, and "valid" is always the result of the
validation that just ran. Files the run keeps are read, never rewritten. Nothing here reads .env, calls.jsonl or any secret.
D785: the documents and sections steps (artifact-schema/1 data checked against the template library's templates) went with the
template library and the artifact schema.
"""
import glob
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
# P1: the siblings are package-relative, nothing is put on the import path
from . import j2_agent_models as G      # noqa: E402
from . import j2_types      # noqa: E402

RUNS_DIR = os.environ.get("J2_RUNS_DIR") or os.path.join(HERE, "runs")


def delivered_md():
    """The markdown files a run delivers or keeps as a record (each document type's file, the run report): not guides."""
    files = [j2_types.info(t["name"])["file"] if t.get("kind") == "type" else t.get("file") for t in j2_types.entries()]
    return tuple(f for f in files if f and f.endswith(".md") and "/" not in f)


def _read_json(p, default=None):
    try:
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def _read_text(p):
    try:
        with open(p, encoding="utf-8") as f:
            return f.read()
    except OSError:
        return None


def _write_json(p, obj):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w", encoding="utf-8") as f:
        json.dump(obj, f, indent=2, ensure_ascii=False)
        f.write("\n")


def _rel(d, p):
    return os.path.relpath(p, d).replace(os.sep, "/")


def _result(kind, model, path, valid, note=""):
    return {"kind": kind, "model": model, "path": path, "valid": valid, "note": note}


# ---------------------------------------------------------------------------------------------------- step 1: guides
_HEAD = re.compile(r"^(#{1,6})\s+(.+?)\s*#*\s*$")
_BULLET = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+(.*)$")


def parse_guide(text):
    """(title, purpose, sections) of a markdown guide: the first level-1 heading is the title (else the first heading of
    any level); the prose before the first heading is the purpose; every heading opens a section with its paragraphs
    and bullet points. Fenced code is kept as text."""
    title, purpose_lines, sections, cur, fence = None, [], [], None, False
    for raw in text.split("\n"):
        line = raw.rstrip()
        if line.startswith("```"):
            fence = not fence
        m = None if fence else _HEAD.match(line)
        if m:
            level, heading = len(m.group(1)), m.group(2).strip()
            if title is None and level == 1:
                title = heading
                continue
            cur = {"heading": heading, "level": level, "text": [], "points": []}
            sections.append(cur)
            continue
        b = None if fence else _BULLET.match(line)
        if cur is None:
            if line.strip():
                purpose_lines.append(line.strip())
        elif b:
            cur["points"].append(b.group(1).strip())
        else:
            cur["text"].append(line)
    if title is None:
        title = sections[0]["heading"] if sections else G.NOT_RECORDED
    out = [{"heading": s["heading"], "level": s["level"], "points": s["points"],
            "text": re.sub(r"\n{3,}", "\n\n", "\n".join(s["text"]).strip())} for s in sections]
    return title, (" ".join(purpose_lines).strip() or G.NOT_RECORDED), out


def guide_files(d, workflows):
    """Every guide a planning workflow wrote: artifacts/**/*.md, and a workflow's .md output at the run's root that is
    not a document or the report. [(relative file, workflow id or None)]."""
    out, seen = [], set()
    by_out = {}
    for w in workflows:
        for o in w.get("outputs") or []:
            by_out.setdefault(str(o), w.get("id"))
    for p in sorted(glob.glob(os.path.join(d, "artifacts", "**", "*.md"), recursive=True)):
        rel = _rel(d, p)
        if rel not in seen:
            seen.add(rel)
            out.append((rel, by_out.get(rel) or by_out.get(os.path.basename(rel))))
    for o, wid in by_out.items():
        if o.endswith(".md") and os.path.basename(o) not in delivered_md() and "/" not in o and o not in seen \
                and os.path.isfile(os.path.join(d, o)):
            seen.add(o)
            out.append((o, wid))
    return out


def build_guides(d, workflows, facts):
    results = []
    for rel, wid in guide_files(d, workflows):
        text = _read_text(os.path.join(d, rel))
        if text is None:
            continue
        title, purpose, sections = parse_guide(text)
        cls = G.guide_model_for(rel)
        data = {"kind": cls.model_fields["kind"].default, "title": title, "purpose": purpose, "audience": G.NOT_RECORDED,
                "sections": sections, "facts_used": [f for f in facts if f and f in text], "source_file": rel,
                "written_by": wid or G.NOT_RECORDED, "words": len(text.split())}
        env = G.envelope(cls, data, {"file": rel, "built_by": "j2_agent_views.py", "from": "the guide's markdown"})
        out = os.path.splitext(rel)[0] + ".json"
        _write_json(os.path.join(d, out), env)
        results.append(_result("guide: " + data["kind"], cls.__name__, out, env["valid"],
                               "written_by not recorded" if not wid else ""))
    return results


# ---------------------------------------------------------------------------------------------------- step 2: records and audits
def _agent(d, name, model, data, source, kind):
    env = G.envelope(model, data, source)
    out = f"agent/{name}.json"
    _write_json(os.path.join(d, out), env)
    return _result(kind, model.__name__, out, env["valid"], "" if env["valid"] else "; ".join(env["errors"][:2]))


def _s(x, default=G.NOT_RECORDED):
    return x if isinstance(x, str) and x.strip() else default


def build_records(d, goal, workflows):
    """agent/goal.json (Charter), agent/workflows.json (WorkflowPlan), agent/receipts.json (Receipts), agent/conditions.json
    (Conditions): the run's own records in the agent's shape, the originals untouched."""
    results = []
    if goal:
        data = {"statement": _s(goal.get("statement")), "site_name": j2_types.title_of(goal) or None,      # D785: the charter's title, any key
                "audience": _s(goal.get("audience")), "business_type": _s(goal.get("business_type")),
                **{k: [str(x) for x in goal.get(k) or []] for k in ("standards", "rules", "done_when", "core_items", "facts")},
                **{k: list(goal.get(k) or []) for k in ("to_be_confirmed", "dropped_from_brief", "visitor_needs")}}
        results.append(_agent(d, "goal", G.Charter, data, {"file": "goal.json", "built_by": "j2_agent_views.py"}, "charter"))
    if workflows:
        rows = []
        for w in workflows:
            if not isinstance(w, dict):
                continue
            rows.append({"id": str(w.get("id") or ""), "name": str(w.get("name") or ""), "purpose": str(w.get("purpose") or ""),
                         "covers": [x for x in (w.get("covers") or []) if isinstance(x, (int, str))],
                         "fixes": [x for x in (w.get("fixes") or []) if isinstance(x, (int, str))],
                         "outputs": [str(x) for x in (w.get("outputs") or [])], "section": w.get("section") if isinstance(w.get("section"), str) else None,
                         "cycle": w.get("cycle") if isinstance(w.get("cycle"), int) else None,
                         "cost": float(w["cost"]) if isinstance(w.get("cost"), (int, float)) else None,
                         "charged": w.get("charged") if isinstance(w.get("charged"), bool) else None,
                         "calls_used": w.get("calls_used") if isinstance(w.get("calls_used"), int) else None,
                         "retries_used": w.get("retries_used") if isinstance(w.get("retries_used"), int) else None,
                         "dependencies": [str(x) for x in (w.get("dependencies") or [])],
                         "completion_check": w.get("completion_check") if isinstance(w.get("completion_check"), str) else None,
                         "proposal_id": str(w["proposal_id"]) if w.get("proposal_id") is not None else None})
        results.append(_agent(d, "workflows", G.WorkflowPlan, {"workflows": rows}, {"file": "workflows.json", "built_by": "j2_agent_views.py"}, "workflow plan"))
    rp = os.path.join(d, "receipts.jsonl")
    if os.path.isfile(rp):
        items = []
        with open(rp, encoding="utf-8") as fh:
            for line in fh:
                try:
                    r = json.loads(line)
                except ValueError:
                    continue
                if not isinstance(r, dict):
                    continue
                items.append({"atom": _s(r.get("atom")), "check": _s(r.get("check") or r.get("kind")), "attempt": r.get("attempt") if isinstance(r.get("attempt"), int) else None,
                              "passed": r.get("pass") if isinstance(r.get("pass"), bool) else None, "met": r.get("met") if isinstance(r.get("met"), bool) else None,
                              "by": r.get("by") if isinstance(r.get("by"), str) else None, "kind": r.get("kind") if isinstance(r.get("kind"), str) else None,
                              "evidence": str(r.get("evidence") or ""), "expect": r.get("expect", r.get("expected")), "actual": r.get("actual"),
                              "of": r.get("of") if isinstance(r.get("of"), str) else None, "target": r.get("target"), "t": r.get("t") if isinstance(r.get("t"), str) else None})
        results.append(_agent(d, "receipts", G.Receipts, {"items": items}, {"file": "receipts.jsonl", "built_by": "j2_agent_views.py"}, "check results"))
    cond = _read_json(os.path.join(d, "conditions.json"))
    if isinstance(cond, list):
        items = [{"id": str(c.get("id") or ""), "text": str(c.get("text") or ""), "check": c.get("check") if isinstance(c.get("check"), str) else None,
                  "met": bool(c.get("met")), "evidence": str(c.get("evidence") or "")} for c in cond if isinstance(c, dict)]
        results.append(_agent(d, "conditions", G.Conditions, {"items": items}, {"file": "conditions.json", "built_by": "j2_agent_views.py"}, "necessary conditions"))
    return results


def _finding(r):
    return {"id": r.get("id") if isinstance(r.get("id"), str) else None, "item": r.get("item") if isinstance(r.get("item"), (int, str)) else None,
            "criterion": _s(r.get("criterion")), "verdict": _s(r.get("verdict")), "note": str(r.get("note") or ""),
            "severity": _s(r.get("severity")), "confidence": r.get("confidence") if isinstance(r.get("confidence"), (str, int, float)) and not isinstance(r.get("confidence"), bool) else None,
            "passed": bool(r.get("pass")), "evidence": str(r.get("evidence") or r.get("note") or "")}


def build_audits(d, goal):
    """agent/audits/A-1.json, A-2.json, ...: every audit (audits.json, re-checks left out) as a workflow of its own, with the
    goal (the done-when items it judged), the method (what the record shows it used) and the evidence, and every finding."""
    audits = [a for a in (_read_json(os.path.join(d, "audits.json"), []) or []) if isinstance(a, dict) and a.get("kind") != "recheck"]
    done_when = [str(x) for x in (goal or {}).get("done_when") or []]
    results = []
    for i, a in enumerate(audits, 1):
        findings = [_finding(r) for r in (a.get("results") or []) if isinstance(r, dict)]
        rubric = [_finding(r) for r in (a.get("rubric") or []) if isinstance(r, dict)]
        extra = [_finding(r) for r in (a.get("extra_issues") or []) if isinstance(r, dict)]
        mech = a.get("mechanical") if isinstance(a.get("mechanical"), dict) else {}
        conds = [{"id": str(c.get("id") or ""), "text": str(c.get("text") or ""), "check": c.get("check") if isinstance(c.get("check"), str) else None,
                  "met": bool(c.get("met")), "evidence": str(c.get("evidence") or "")} for c in (a.get("conditions") or []) if isinstance(c, dict)]
        lld = a.get("lld") if isinstance(a.get("lld"), dict) else {}
        judged = [f["criterion"] for f in findings if f["criterion"] in done_when] or [f["criterion"] for f in findings]
        goal_s = ("Check the done-when items: " + "; ".join(judged)) if judged else G.NOT_RECORDED
        used = [k for k, on in (("the rubric", bool(rubric)), ("mechanical checks", bool(mech.get("available"))),
                                ("the necessary conditions", bool(conds)), ("the LLD match", bool(lld)), ("a screenshot", bool(a.get("screenshot")))) if on]
        method = ("Judged each item against the deliverable, using " + ", ".join(used)) if used else G.NOT_RECORDED
        evidence = ([{"kind": "screenshot", "ref": str(a["screenshot"])}] if a.get("screenshot") else []) \
            + ([{"kind": "mechanical", "ref": "audits.json#mechanical", "note": f"{mech.get('bytes', '?')} bytes, {mech.get('forms', '?')} forms"}] if mech.get("available") else []) \
            + ([{"kind": "conditions", "ref": "conditions.json", "note": f"{sum(1 for c in conds if c['met'])} of {len(conds)} met"}] if conds else []) \
            + ([{"kind": "lld", "ref": "lld.md", "note": f"{len(lld.get('matches') or [])} matches, {len(lld.get('mismatches') or [])} mismatches"}] if lld else [])
        data = {"id": f"A-{i}", "cycle": a.get("cycle") if isinstance(a.get("cycle"), int) else 0, "version": a.get("version") if isinstance(a.get("version"), int) else 0,
                "goal": goal_s, "method": method, "findings": findings, "rubric": rubric, "extra_issues": extra,
                "all_pass": a.get("all_pass") if isinstance(a.get("all_pass"), bool) else None, "screenshot": a.get("screenshot") if isinstance(a.get("screenshot"), str) else None,
                "mechanical": mech, "conditions": conds, "lld": lld, "evidence": evidence}
        results.append(_agent(d, f"audits/A-{i}", G.AuditResult, data, {"file": "audits.json", "index": i - 1, "built_by": "j2_agent_views.py"}, f"audit A-{i}"))
    return results


# ---------------------------------------------------------------------------------------------------- the run
def build(d, quiet=False):
    """Every agent-readable JSON of one run folder; [{kind, model, path, valid, note}]."""
    d = os.path.abspath(d)
    if not os.path.isdir(d):
        raise SystemExit(f"no such run folder: {d}")
    workflows = _read_json(os.path.join(d, "workflows.json"), []) or []
    goal = _read_json(os.path.join(d, "goal.json"), {}) or {}
    facts = [str(x) for x in (goal.get("facts") or []) if isinstance(x, str)]
    results = []
    results += build_guides(d, workflows, facts)
    results += build_records(d, goal, workflows)
    results += build_audits(d, goal)
    if not quiet:
        print_table(d, results)
    return results


def print_table(d, results):
    print(f"{os.path.basename(d)}: {len(results)} agent-readable JSON(s), {sum(1 for r in results if r['valid'])} valid")
    for r in results:
        print(f"  {r['kind']:<28} {r['model']:<16} {r['path']:<44} {'valid' if r['valid'] else 'INVALID'}{('  ' + r['note']) if r['note'] else ''}")


def main(argv):
    if "--all" in argv:
        runs = argv[argv.index("--runs") + 1] if "--runs" in argv else RUNS_DIR
        names = sorted(n for n in os.listdir(runs) if os.path.isfile(os.path.join(runs, n, "workflows.json"))) if os.path.isdir(runs) else []
        total = []
        for n in names:
            total += build(os.path.join(runs, n), quiet="--quiet" in argv)
        print(f"{len(names)} run(s): {len(total)} JSON(s), {sum(1 for r in total if r['valid'])} valid")
        return 0
    if len(argv) >= 2 and argv[0] == "build":
        build(argv[1], quiet="--quiet" in argv)
        return 0
    print(__doc__.strip().split("\n")[0])
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
