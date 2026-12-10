"""P149, P150 (D626): the workflow graph of a run, and builders that run together in waves (design docs/design/parallel-builders/design.md).

Whole mock runs of the Brew Lab brief with builder tools on (the general path), each in a child process because J2 reads its environment
when it is imported (as the prompt goldens do); this file is the child too. Each builder writes an output of its own here (the mock plan
gives every page workflow the same file, which would put each in a wave of one), and every builder call is held for a moment, so that
calls that run together overlap in time:

1. Waves off (J2_PARALLEL_BUILDERS unset): one builder call at a time, no wave, no wave note, graph.json written, the report's waves line.
2. Waves of 2: two builder calls overlap in time, the wave is in the log and in graph.json, the run ends as the one-at-a-time run does,
   and the chat keeps Coordination's order inside a round.
"""
import json
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
HOLD_S = 0.4      # each builder call takes at least this long


def _child(work, mode):
    sys.path.insert(0, str(REPO / "scripts"))
    import record_engine_golden as rec
    env = {**rec.COMMON_ENV, "J2_FIXES": "0", "J2_AGENT_TOOLS": "1", "J2_RUNS_DIR": os.path.join(work, "runs"),
           "J2_LIBRARY_DIR": os.path.join(work, "library"), "J2_MEMORY_FILE": os.path.join(work, "lessons.jsonl"),
           "J2_PLAYBOOK_FILE": os.path.join(work, "playbooks.jsonl"), **rec.PINNED_ENV}
    fail = mode.endswith("-fail")      # every call of the second builder fails: its sibling still builds (review fix)
    mode = mode.removesuffix("-fail")
    if mode != "off":
        env["J2_PARALLEL_BUILDERS"] = mode
    os.environ.update(env)
    from sutra_app.engine import j2, j2_check
    j2_check.find_chrome = lambda: None
    j2.J2Run._wave_outputs = lambda self, w: [f"site/{w['id'].lower()}.html"]      # each builder an output of its own
    spans, lock, real = [], threading.Lock(), j2._ask

    def held(tag, *a, **k):
        t0 = time.time()
        if str(tag.get("function") or "").startswith("W-"):
            time.sleep(HOLD_S)
        if fail and tag.get("function") == "W-2":
            with lock:
                spans.append({"fn": "W-2", "t0": t0, "t1": time.time(), "thread": threading.current_thread().name})
            raise RuntimeError("scripted failure of every W-2 call")
        try:
            return real(tag, *a, **k)
        finally:
            with lock:
                spans.append({"fn": tag.get("function"), "t0": t0, "t1": time.time(), "thread": threading.current_thread().name})
    j2._ask = held
    run = j2.J2Run()

    def say(text):
        assert run.user_says(text)
        end = time.time() + 280
        while run.status != "waiting":
            assert time.time() < end, "the run did not stop"
            time.sleep(0.01)
    say(rec.BREW_LAB)
    for _ in range(6):
        if not run.paused:
            break
        say("Option 2" if run.paused["kind"] == "conflict" else "1")
    print(json.dumps({"statuses": {w["id"]: w["status"] for w in run._all_wfs()}, "dir": run.dir, "general": run._general(), "outcome": run.outcome, "spans": spans,
                      "waves": getattr(run, "wave_log", []), "error": run.error,
                      "chat": [[m["who"], m["text"][:160]] for m in run.chat]}))


def _run(tmp_path, mode):
    work = tmp_path / "work"
    work.mkdir()
    env = {k: v for k, v in os.environ.items() if not k.startswith(("J2_", "STUDIO_", "SUTRA_"))}
    env["PYTHONPATH"] = str(REPO)
    res = subprocess.run([sys.executable, __file__, str(work), mode], capture_output=True, text=True, env=env, cwd=work, timeout=900)
    assert res.returncode == 0, res.stderr[-4000:]
    out = json.loads(res.stdout.strip().splitlines()[-1])
    d = Path(out["dir"])
    out["graph"] = json.loads((d / "graph.json").read_text(encoding="utf-8"))
    out["summary"] = json.loads((d / "summary.json").read_text(encoding="utf-8"))
    out["calls"] = [json.loads(x) for x in (d / "calls.jsonl").read_text(encoding="utf-8").splitlines() if x.strip()]
    return out


@pytest.fixture(scope="module")
def off(tmp_path_factory):
    return _run(tmp_path_factory.mktemp("off"), "off")


@pytest.fixture(scope="module")
def two(tmp_path_factory):
    return _run(tmp_path_factory.mktemp("two"), "2")


@pytest.fixture(scope="module")
def two_fail(tmp_path_factory):
    return _run(tmp_path_factory.mktemp("two_fail"), "2-fail")


def _overlaps(spans):
    b = sorted((s for s in spans if s["fn"].startswith("W-")), key=lambda s: s["t0"])
    return [(x["fn"], y["fn"]) for i, x in enumerate(b) for y in b[i + 1:] if y["t0"] < x["t1"] - 0.05]


def test_off_runs_one_builder_at_a_time(off):
    assert off["general"] is True and off["error"] is None, off["error"]
    assert off["waves"] == [] and _overlaps(off["spans"]) == []
    assert not any("start together" in t for who, t in off["chat"])
    assert off["graph"]["schema"] == "graph/1" and off["graph"]["cap"] == 1 and off["graph"]["waves"] == []
    ids = {n["id"] for n in off["graph"]["nodes"]}
    assert ids and ids == {c["fn"] for c in off["calls"] if c["fn"].startswith("W-")} | (ids - {c["fn"] for c in off["calls"]})
    w = off["summary"]["waves"]
    assert w["cap"] == 1 and w["ran"] == 0 and w["estimate"]["cap"] == 2 and w["estimate"]["workflows"] >= 1


def test_waves_of_two_overlap_builder_calls(two):
    assert two["general"] is True and two["error"] is None, two["error"]
    assert two["waves"], "no wave ran"
    assert all(2 <= len(x["members"]) <= 2 for x in two["waves"])
    pairs = _overlaps(two["spans"])
    assert pairs, "no two builder calls overlapped"
    together = {tuple(sorted(x["members"])) for x in two["waves"]}
    assert all(tuple(sorted(p)) in together for p in pairs), (pairs, together)
    assert {s["thread"] for s in two["spans"] if s["fn"].startswith("W-")} - {"MainThread"}, "builder calls ran on worker threads"


def test_waves_are_recorded_in_the_graph_and_the_report(two):
    g = two["graph"]
    assert g["cap"] == 2 and [x["members"] for x in g["waves"]] == [x["members"] for x in two["waves"]]
    for x in two["waves"]:
        assert x["rounds"] >= 1 and x["builder_seconds"] >= 2 * HOLD_S * 0.9
    s = two["summary"]["waves"]
    assert s["cap"] == 2 and s["ran"] == len(two["waves"]) and s["builders_together"] >= 2


def test_a_wave_says_so_in_the_chat_and_keeps_coordinations_order(two):
    chat = two["chat"]
    starts = [i for i, (who, t) in enumerate(chat) if who == "system" and "start together" in t]
    assert len(starts) == len(two["waves"])
    for i, x in zip(starts, two["waves"]):
        end = next(j for j in range(i, len(chat)) if chat[j][0] == "system" and chat[j][1].startswith(f"Wave {x['wave']} done"))
        said = [who for who, t in chat[i:end] if who.startswith("W-") and t.startswith("@Coordination")]
        firsts = [w for w in x["members"] if w in said]
        assert said and said == [w for w in x["members"] if w in said] or len(set(said)) < len(said), (said, firsts)


def test_calls_are_numbered_once_each(two):
    ids = [c["id"] for c in two["calls"]]
    assert len(ids) == len(set(ids)) and sorted(ids) == list(range(1, len(ids) + 1))


def test_waves_end_as_the_run_one_at_a_time_ends(off, two):
    assert two["outcome"].split(":")[0] == off["outcome"].split(":")[0], (off["outcome"], two["outcome"])
    built = lambda r: sorted(n["id"] for n in r["graph"]["nodes"] if n["status"] == "done")
    assert built(two) == built(off)


def test_a_member_whose_every_call_fails_does_not_stop_its_sibling(two_fail):
    """Review fix: W-2's calls all fail while W-1 builds in the same wave. W-2 ends failed on its own (no build of its own, whatever its
    sibling published) and W-1 ends done."""
    first = next(x for x in two_fail["waves"] if "W-2" in x["members"])
    assert first["members"][0] == "W-1" and first["ended"] == {"W-1": "done", "W-2": "failed"}, first
    assert two_fail["statuses"]["W-1"] == "done" and two_fail["statuses"]["W-2"] == "failed"
    assert any(t.startswith("W-2 failed: no usable build") for who, t in two_fail["chat"] if who == "system"), "W-2 says why"


if __name__ == "__main__":
    os.chdir(sys.argv[1])
    _child(sys.argv[1], sys.argv[2])
