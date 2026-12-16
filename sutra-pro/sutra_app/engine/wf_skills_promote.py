"""wf_skills_promote: the promotion test of a provisional skill (D679, P195). Sutra's own module, not a vendored file.

A skill is on trial until a test shows that a builder does better with it than without it. The test takes a workflow the
skill was used in (its replay: the builder's task as it was before its skills, and its folder as it stood) and builds it
twice, once with the skill's text added and once without. Code runs the checks it can run on both folders, and a judge is
shown the two results as A and B, in an order drawn at random, never told which had the skill. The skill wins a trial when
fewer of its checks fail, or, on equal checks, when the judge picks its result. Won: the skill is proven. Lost: it is
dropped. A tie follows the setting `promotion.tie` ("drop" or "keep").

It runs only when someone asks, because it spends model calls:

    python -m sutra_app.engine.wf_skills_promote <skill> --data-dir <the app's data folder>          run its test
    python -m sutra_app.engine.wf_skills_promote --list --data-dir <the app's data folder>           every skill, and which are ready
    python -m sutra_app.engine.wf_skills_promote <skill> --show --data-dir <the app's data folder>   its record, uses and last test
    python -m sutra_app.engine.wf_skills_promote <skill> --drop "<why>" --data-dir <...>            drop it by hand

Only the first spends anything.

`promote(name, build=..., judge=...)` takes the two model calls as functions, so the rule is tested without a model.
Python 3.9 syntax throughout.
"""
import argparse
import json
import os
import random
import shutil
import sys
import time
import uuid
from typing import Any, Callable, Dict, List, Optional

from . import wf_skills as S
from .run_budget import BudgetReached

JUDGE_FMT = '{"better": "A"|"B"|"same", "why": str (one or two sentences: what decided it)}'
SKILL, BASELINE, TIE, NONE = "skill", "baseline", "tie", "incomplete"
WORDS = {S.PROVISIONAL: "on trial", S.PROVEN: "proven", S.DROPPED: "dropped"}      # a status as the Library's cards say it
OUTCOME = {SKILL: "the build with the skill did better", BASELINE: "the build without the skill did better", TIE: "neither build did better",
           NONE: "the test could not decide (the judge gave no usable answer, and the checks did not decide)"}


def find_replay(rec: dict, lib: Optional[str] = None) -> Optional[dict]:
    """The newest runnable replay of the skill's present trial (wf_skills.find_replay)."""
    return S.find_replay(rec, lib)


def run_checks(checks: List[dict], folder: str, types: List[str]) -> Dict[str, Any]:
    """{"passed", "failed", "not_run", "ran"} of a workflow's checks on a folder: only the types code can run on a bare folder
    (`promotion.check_types`); every other check is not run and decides nothing. `ran` lists the checks that ran, by their place."""
    out = {"passed": 0, "failed": 0, "not_run": 0, "ran": []}  # type: Dict[str, Any]
    allowed = set(types or ())
    for k, c in enumerate(checks or []):
        if not isinstance(c, dict):
            continue
        if c.get("type") not in allowed:
            out["not_run"] += 1
            continue
        try:
            from . import j2
            ok = j2.run_check(c, folder, "").get("pass") is True
        except Exception:      # noqa: BLE001  (a check that cannot run decides nothing)
            out["not_run"] += 1
            continue
        out["passed" if ok else "failed"] += 1
        out["ran"].append(k)
    return out


def changed(folder: str, before: Optional[str]) -> List[str]:
    """The files of `folder` that the build wrote: new, or not byte for byte what `before` held. Relative paths, sorted."""
    out = []
    for base, dirs, files in os.walk(folder, followlinks=False):
        dirs[:] = sorted(d for d in dirs if d[:1] != "." and d != "__pycache__")
        for n in sorted(files):
            p = os.path.join(base, n)
            rel = os.path.relpath(p, folder)
            old = os.path.join(before, rel) if before else None
            try:
                if old is None or not os.path.isfile(old):
                    out.append(rel)
                    continue
                with open(p, "rb") as a, open(old, "rb") as b:
                    if a.read() != b.read():
                        out.append(rel)
            except OSError:
                continue
    return out


def gather(folder: str, limit: int, before: Optional[str] = None) -> str:
    """What a build wrote, as a judge reads it: each changed file's path and text, the whole cut to `limit` characters. A file the
    build did not change is not sent; a file that is not text is named with its size; a file the cleaning check finds a secret, a
    home path or an email in is named and held back."""
    parts, left = [], int(limit)
    for rel in changed(folder, before):
        p = os.path.join(folder, rel)
        name = rel.replace(os.sep, "/") if S.clean(rel) is not None else "(a file whose name the cleaning check held back)"
        try:
            with open(p, encoding="utf-8") as f:
                text = f.read()
            if S._clean(text):
                text = "(held back: the cleaning check found a secret, a home path or an email in it)"
        except (OSError, UnicodeDecodeError):
            text = f"(not text, {os.path.getsize(p) if os.path.isfile(p) else 0} bytes)"
        piece = f"--- {name} ---\n{text}\n"
        parts.append(piece[:max(left, 0)])
        left -= len(piece)
        if left <= 0:
            return "".join(parts) + "\n(the rest is cut)"
    return "".join(parts) or "(no file was written)"


def judge_task(workflow: dict, a: str, b: str) -> str:
    """The judge's task. The workflow is sent only through the cleaning check: a field it refuses is held back."""
    shown = {k: v for k, v in (workflow or {}).items() if S.clean(json.dumps(v, ensure_ascii=False)) is not None}
    if len(shown) < len(workflow or {}):
        shown["held_back"] = "fields the cleaning check refused are left out"
    workflow = shown
    return ("Two builders were given the same workflow. Read what each wrote and say which result meets the workflow better: its "
            "purpose, its outputs, what its atoms ask. Judge only what is written; a longer result is not a better one. Answer "
            "\"same\" when neither is clearly better."
            f"\nTHE WORKFLOW: {json.dumps(workflow, ensure_ascii=False)}\nRESULT A:\n{a}\nRESULT B:\n{b}")


def decide(with_skill: Dict[str, int], without: Dict[str, int], pick: Optional[str]) -> str:
    """One trial's winner. When both arms ran the same checks, fewer failed checks wins. Otherwise the judge's pick decides: "skill" or
    "baseline", "same" for a tie, and anything else (no answer, an answer that is not one of the three) makes the trial incomplete."""
    same = with_skill.get("ran", with_skill["not_run"]) == without.get("ran", without["not_run"])      # the very same checks ran on both
    if same and with_skill["failed"] != without["failed"]:
        return SKILL if with_skill["failed"] < without["failed"] else BASELINE
    if pick in (SKILL, BASELINE):
        return pick
    return TIE if pick == "same" else NONE


def overall(winners: List[str]) -> str:
    """The test's winner: the side that won more trials; equal is a tie. A test with an incomplete trial decides nothing."""
    if NONE in winners or not winners:
        return NONE
    a, b = winners.count(SKILL), winners.count(BASELINE)
    return SKILL if a > b else BASELINE if b > a else TIE


def promote(name: object, lib: Optional[str] = None, cfg: Optional[dict] = None, build: Optional[Callable[..., Any]] = None,
            judge: Optional[Callable[..., Any]] = None, rng: Optional[random.Random] = None, now: Optional[float] = None,
            log: Callable[[str], None] = print, expect: Optional[int] = None, expect_replay: Optional[str] = None) -> dict:
    """Run the promotion test of a provisional skill and apply its result. `build(task, folder, tools, root)` makes one builder
    call that writes into `folder`; `judge(task)` answers JUDGE_FMT as a dict. Returns {"ok", "why"} when no test could run, else
    {"ok": True, "winner", "status", "test"}. A build that fails ends the test with {"ok": False, "incomplete": True}: nothing changes.
    `expect` and `expect_replay` are the version and the kept build the Library's command names: when either moved on, nothing is spent."""
    cfg = cfg or S.settings(lib)
    c = cfg.get("promotion") or {}
    rec = S.read(name, lib)
    h = S.handout_of(rec, lib) if rec else None      # one read of the record: the version tested is the text given
    if rec is None or h is None:
        return {"ok": False, "why": "there is no such skill to hand out"}
    if rec["status"] != S.PROVISIONAL:
        return {"ok": False, "why": f"the skill is {rec['status']}, not provisional"}
    if expect is not None and rec["version"] != expect:      # the command named a version: nothing is spent on another one
        return {"ok": False, "why": f"the skill is at version {rec['version']} now, not version {expect}: copy the command again from the Library"}
    replay = find_replay(rec, lib)
    if replay is None:
        return {"ok": False, "why": "no workflow it was used in is kept whole to build again (a builder with tools must use it in a run first; "
                                    "a folder over the size limit, or a replay older than the ones kept, cannot be used)"}
    if expect_replay is not None and replay["id"] != S.slug(expect_replay):      # the command named the build it replays: no other is built
        return {"ok": False, "why": "the build this command was made for is no longer the one kept for the test: copy the command again from the Library"}
    depth = max([_ups(rel) for rel, _ in replay.get("extras") or []] + [0])      # the input folders sit where the builder found them
    if any(_ups(rel) < 0 for rel, _ in replay.get("extras") or []):
        return {"ok": False, "why": "an input folder of the kept build cannot be put back where its builder read it"}
    if build is None or judge is None:
        return {"ok": False, "why": "no model is set up for the test"}
    rng, stamp = rng or random.Random(), int(now if now is not None else time.time())
    base = os.path.join(S.root(lib), "_tests", f"{rec['name']}-v{rec['version']}-{stamp}-{uuid.uuid4().hex[:6]}")      # two tests never share a folder
    others = [x for x in replay.get("skills") or [] if isinstance(x, dict) and x.get("name") != rec["name"]]      # the build's other skills: in both arms
    place = next((i for i, x in enumerate(replay.get("skills") or []) if isinstance(x, dict) and x.get("name") == rec["name"]), len(others))
    trials, winners = [], []
    for t in range(1, max(int(c.get("trials", 1)), 1) + 1):
        arms = [SKILL, BASELINE]
        rng.shuffle(arms)      # which side is A: drawn, and kept from the judge
        folders, checks = {}, {}
        for letter, arm in zip("ab", arms):
            arm_base = os.path.join(base, f"t{t}", letter)
            folder = os.path.join(arm_base, *(["work"] * depth))
            if replay["before"]:
                shutil.copytree(replay["before"], folder)
            else:
                os.makedirs(folder)
            inputs = []
            for rel, kept in replay.get("extras") or []:      # each input copy at the same place, relative to the builder's folder
                dst = os.path.normpath(os.path.join(folder, rel))
                shutil.copytree(kept, dst, dirs_exist_ok=True)
                inputs.append(dst)
            log(f"trial {t}: building result {letter.upper()}")
            given = others[:place] + [h] + others[place:] if arm == SKILL else others
            try:
                build(replay["task"] + S.brief_block(given), folder, {**(replay.get("tools") or {}), "extra": inputs}, base)
            except (Exception, BudgetReached) as e:      # noqa: BLE001  (a stopped or refused build: the test is incomplete)
                log(f"trial {t}: building result {letter.upper()} failed ({type(e).__name__})")
                _prune_tests(os.path.join(S.root(lib), "_tests"), int(c.get("keep_tests", 3)))
                return {"ok": False, "incomplete": True,
                        "why": f"building result {letter.upper()} of trial {t} failed ({type(e).__name__}: {str(e)[:200]}). Nothing was changed "
                               "and the skill stays on trial. Running the command again starts a new test; if the model's connector refused "
                               "the call or ran out of budget, fix that first"}
            shutil.rmtree(os.path.join(folder, ".claude"), ignore_errors=True)
            folders[arm], checks[arm] = folder, run_checks(replay.get("checks") or [], folder, c.get("check_types") or [])
        half = int(c.get("judge_max_chars", 12000)) // 2
        try:
            said = judge(judge_task(replay.get("workflow") or {}, gather(folders[arms[0]], half, replay["before"]),
                                    gather(folders[arms[1]], half, replay["before"])))
        except Exception as e:      # noqa: BLE001  (a failed judge call is no answer)
            log(f"trial {t}: the judge's call failed ({type(e).__name__})")
            said = None
        better = str((said or {}).get("better") or "").strip().upper() if isinstance(said, dict) else ""
        pick = arms[0] if better == "A" else arms[1] if better == "B" else "same" if better == "SAME" else None
        winner = decide(checks[SKILL], checks[BASELINE], pick)
        winners.append(winner)
        trials.append({"trial": t, "a": arms[0], "b": arms[1], "checks": checks, "judge": better.lower() or "none",
                       "why": str((said or {}).get("why") or "")[:400] if isinstance(said, dict) else "", "winner": winner})
        log(f"trial {t}: {winner}")
    _prune_tests(os.path.join(S.root(lib), "_tests"), int(c.get("keep_tests", 3)))
    winner = overall(winners)
    test = {"winner": winner, "version": rec["version"], "at": stamp, "replay": replay["id"], "snapshot": bool(replay.get("snapshot")),
            "trials": trials}
    applied = False
    if winner == SKILL:
        applied = S.promote(rec["name"], test, lib)
    elif winner == BASELINE or (winner == TIE and c.get("tie", "drop") == "drop"):
        applied = S.drop(rec["name"], "it did no better than no skill in its promotion test" if winner == TIE else
                         "the result without it was better in its promotion test", test=test, lib=lib, version=rec["version"])
    now_rec = S.read(rec["name"], lib) or {}
    stale = winner != NONE and not applied and (now_rec.get("version") != rec["version"] or now_rec.get("status") != S.PROVISIONAL)
    return {"ok": True, "winner": winner, "status": now_rec.get("status"), "test": test, "applied": applied,
            **({"stale": f"the skill changed while it was tested (now v{now_rec.get('version')}, {now_rec.get('status')}): nothing was changed"}
               if stale else {})}


def _ups(rel: str) -> int:
    """How many folders above the builder's folder a kept input folder sits; -1 when it cannot be put back there (an absolute path,
    or a path that goes up again after going down)."""
    parts = os.path.normpath(str(rel)).replace("\\", "/").split("/")
    if os.path.isabs(str(rel)) or not parts:
        return -1
    ups = 0
    while ups < len(parts) and parts[ups] == "..":
        ups += 1
    return -1 if ".." in parts[ups:] else ups


def _prune_tests(base: str, keep: int) -> None:
    """Keep the folders of the newest `keep` tests (what each arm wrote, for a person to look at) and remove the older ones."""
    try:
        found = sorted((d for d in os.listdir(base) if os.path.isdir(os.path.join(base, d))), key=lambda d: (os.path.getmtime(os.path.join(base, d)), d))
    except OSError:
        return
    for d in found[:-keep] if keep > 0 else found:
        shutil.rmtree(os.path.join(base, d), ignore_errors=True)


# ---- the two model calls, live

def live_build(cfg: dict) -> Callable[..., Any]:
    from . import llm
    c = cfg.get("promotion") or {}

    def build(task: str, folder: str, tools: Optional[dict], root: str) -> None:
        if not tools or not tools.get("tools"):
            raise RuntimeError("the workflow's builder had no tools, so it cannot be built again here")
        grant = {"tools": list(tools["tools"]), "allow": list(tools.get("allow") or []), "cwd": folder, "root": root,
                 "usd": min(float(tools.get("usd") or c.get("build_usd", 1.0)), float(c.get("build_usd", 1.0))),
                 "log_chars": int(tools.get("log_chars") or 2000), "extra": list(tools.get("extra") or [])}
        with llm.tagged(function="W-1", role="builder", purpose="agent_turn"):      # routed as any builder's turn is
            llm.ask("You are a builder in J2. Do the workflow you are given by writing its files in your working directory. Reply "
                    'with one JSON object: {"say": str (one line: what you wrote)}.', task, lambda: "{}", max_tokens=4000,
                    effort=str(c.get("effort") or "medium"), json_mode=True, timeout=float(c.get("build_timeout", 600)), tools=grant,
                    **_pick(c))
        spent[0] += float(llm.LAST_META.get("usd") or 0)
        spent[1] += 1
    spent = build.spent = [0.0, 0]      # dollars the port reported, and calls made
    return build


def live_judge(cfg: dict) -> Callable[..., Any]:
    from . import llm

    def judge(task: str) -> dict:
        with llm.tagged(function="adaptation", role="judge", purpose="judge"):      # routed as the plan's judge is
            raw = llm.ask("You are a judge in J2. Reply with one JSON object and nothing else: " + JUDGE_FMT, task, lambda: "{}",
                          max_tokens=600, effort="high", json_mode=True, **_pick(c))
        spent[0] += float(llm.LAST_META.get("usd") or 0)
        spent[1] += 1
        try:
            return llm.extract_json(raw)
        except ValueError:
            return {}
    c = cfg.get("promotion") or {}
    spent = judge.spent = [0.0, 0]
    return judge


def _pick(c: dict) -> dict:
    """The provider and model the test's calls ask for (`promotion.provider`, `promotion.model`); none set: the router's own choice."""
    return {k: c[k] for k in ("provider", "model") if isinstance(c.get(k), str) and c[k]}


def main(argv: Optional[List[str]] = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m sutra_app.engine.wf_skills_promote",
                                 description="Test a provisional skill: build a workflow it was used in with and without it, and promote or drop it.")
    ap.add_argument("skill", nargs="?", help="the skill's name")
    ap.add_argument("--data-dir", required=True, help="the app's data folder (its library is <data>/library)")
    ap.add_argument("--list", action="store_true", help="list the skills and which are ready to test; nothing is spent")
    ap.add_argument("--show", action="store_true", help="show one skill's record, its uses and its last test; nothing is spent")
    ap.add_argument("--drop", metavar="WHY", help="drop the skill by hand, with the reason; nothing is spent")
    ap.add_argument("--version", type=int, help="the version to test: when the skill has moved on, nothing is spent")
    ap.add_argument("--replay", help="the kept build to test it on: when another build is kept for the test, nothing is spent")
    a = ap.parse_args(argv)
    a.data_dir = os.path.abspath(os.path.expanduser(a.data_dir))      # `~` is the home folder, as the Library writes the command
    lib = os.path.join(a.data_dir, "library")
    cfg = S.settings(lib)
    if a.list or not a.skill:
        rows = [S.view(n, lib, cfg) or {} for n in S.names(lib)]
        if not rows:
            print("The library holds no skill yet. A run writes one when workflow skills are on (the engine setting workflow_skills).")
        wide = max((len(str(v.get("name"))) for v in rows), default=0)
        for v in rows:
            print(f"{str(v.get('name')).ljust(wide)}  v{v.get('version')}  {WORDS.get(v.get('status'), str(v.get('status'))).ljust(8)}  used in {v.get('used')} builds, {v.get('passed')} passed"
                  + ("  ready to test" if v.get("ready") else ""))
        return 0
    if a.show or a.drop:
        v = S.view(a.skill, lib, cfg)
        if v is None:
            print(f"There is no skill named {S.slug(a.skill)}.")
            return 1
        if a.drop:
            done = S.drop(a.skill, a.drop, lib=lib)
            print(f"{v['name']} is dropped: no builder is given it any more." if done else f"{v['name']} was dropped already.")
            return 0
        print(f"{v['name']}  v{v['version']}  {WORDS.get(v['status'], v['status'])}" + (f"  ({v['why']})" if v.get("why") else ""))
        print(f"  when to use: {v['description']}")
        print(f"  builds: used in {v['used']}, {v['passed']} passed their checks" + ("; ready to test" if v.get("ready") else ""))
        for u in S.uses(a.skill, lib):
            print(f"    v{u.get('version')}  {'passed' if u.get('passed') else 'failed'}  {u.get('run') or '-'} {u.get('workflow') or ''}".rstrip()
                  + "".join(f"\n      note: {n}" for n in u.get("notes") or []))
        t = v.get("test")
        if isinstance(t, dict):
            when = time.strftime("%Y-%m-%d", time.localtime(t["at"])) if isinstance(t.get("at"), (int, float)) else "no date kept"
            print(f"  last test ({when}), of version {t.get('version')}: {OUTCOME.get(t.get('winner'), str(t.get('winner')))}")
            for tr in t.get("trials") or []:
                ch = tr.get("checks") if isinstance(tr.get("checks"), dict) else {}
                with_it, without = ch.get(SKILL) or {}, ch.get(BASELINE) or {}
                picked = {"a": tr.get("a"), "b": tr.get("b")}.get(tr.get("judge"))
                print(f"    trial {tr.get('trial')}: checks failed with the skill {with_it.get('failed', '?')}, without it {without.get('failed', '?')}; the judge "
                      + (f"picked the build {'with' if picked == SKILL else 'without'} the skill" if picked else "saw no difference")
                      + (f" ({tr['why']})" if tr.get("why") else ""))
        return 0
    from sutra_app.connectors.engine_port import make_port
    from . import llm
    from .port import PortSpec
    port = make_port(PortSpec(mock=False, run_id=f"skill-test-{int(time.time())}", dept_id="skills", data_dir=os.path.abspath(a.data_dir)))
    llm.configure(port)
    build, judge = live_build(cfg), live_judge(cfg)
    res = promote(a.skill, lib=lib, cfg=cfg, build=build, judge=judge, expect=a.version, expect_replay=a.replay)
    usd, calls = build.spent[0] + judge.spent[0], build.spent[1] + judge.spent[1]
    if not res["ok"]:
        print(f"The test did not finish: {res['why']}." if res.get("incomplete") else f"No test was run: {res['why']}.")
        if res.get("incomplete"):
            print(f"Before it stopped, the test made {calls} model calls that finished"
                  + (f", about ${usd:.2f} at API prices; the failed call may have cost more." if usd > 0 else "; the connector reported no price for them."))
        return 1
    if res.get("stale"):
        print(f"{S.slug(a.skill)}: {OUTCOME[res['winner']]}, but {res['stale']}.")
        return 1
    print(f"{S.slug(a.skill)}: {OUTCOME[res['winner']]}, so the skill is now {WORDS.get(res['status'], res['status'])}. The test made {calls} model calls"
          + (f", about ${usd:.2f} at API prices." if usd > 0 else "; the connector reported no price for them."))
    return 0


if __name__ == "__main__":
    sys.exit(main())
