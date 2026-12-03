"""The Vault's caches (V2: a cache is not storage). The stat-keyed cache gives a value once per version of a file, is bounded by entries and by cost, and is safe to share between
threads; the service derives its state once per request, reuses it for `cache_ttl`, and derives it afresh when told or when it is old."""
import os
import threading

import pytest
from orchestrator.vault_rig import NOW, add_task, make_run, seed_org

from sutra_app.orchestrator.vault import service as service_module
from sutra_app.orchestrator.vault.service import VaultService
from sutra_app.orchestrator.vault.stats import StatCache, stat_key

RUN = "j2-20261201-100000-1"
BASE = f"departments/web/runs/{RUN}"


def test_a_value_is_made_once_per_version_of_the_file(tmp_path):
    f = tmp_path / "a.txt"
    f.write_text("one")
    made = []
    cache = StatCache(8)

    def load(path):
        made.append(path)
        return open(path).read()
    assert cache.get(str(f), load) == "one" and cache.get(str(f), load) == "one" and len(made) == 1
    f.write_text("two!")                                                                       # the size moved
    assert cache.get(str(f), load) == "two!" and len(made) == 2
    st = f.stat()
    f.write_text("tw0!")                                                                       # the same size, a later time
    os.utime(f, ns=(st.st_atime_ns, st.st_mtime_ns + 5_000_000_000))
    assert cache.get(str(f), load) == "tw0!" and len(made) == 3, "a change of time alone is a change"
    assert stat_key(str(f)) is not None and stat_key(str(tmp_path / "nope")) is None


def test_a_file_that_is_not_there_gives_the_default_and_is_never_cached_and_none_is_a_value(tmp_path):
    cache = StatCache(8)
    assert cache.get(str(tmp_path / "gone"), lambda p: "x", "default") == "default" and len(cache) == 0
    f = tmp_path / "b.txt"
    f.write_text("x")
    calls = []
    assert cache.get(str(f), lambda p: (calls.append(1), None)[1]) is None and cache.get(str(f), lambda p: (calls.append(1), None)[1]) is None and len(calls) == 1, "a file that does not parse is not parsed again"


def test_the_cache_is_bounded_by_entries_and_by_cost_oldest_first(tmp_path):
    files = []
    for i in range(5):
        f = tmp_path / f"{i}.txt"
        f.write_text("x" * (i + 1) * 10)
        files.append(str(f))
    by_count = StatCache(max_entries=3)
    for f in files:
        by_count.get(f, lambda p: open(p).read())
    assert len(by_count) == 3
    loads = []
    by_count.get(files[0], lambda p: (loads.append(1), open(p).read())[1])
    assert loads == [1], "the oldest was evicted"
    by_cost = StatCache(100, max_cost=60, cost=len)
    for f in files:
        by_cost.get(f, lambda p: open(p).read())                                                # costs 10, 20, 30, 40, 50
    assert (len(by_cost), by_cost.total_cost) == (1, 50), "costs 10 to 50 into a budget of 60: each over-budget insert evicts the oldest until it fits, and the newest stays"
    big = tmp_path / "big.txt"
    big.write_text("y" * 200)
    by_cost.get(str(big), lambda p: open(p).read())
    assert (len(by_cost), by_cost.total_cost) == (1, 200), "the newest entry is always kept, however large"
    by_cost.clear()
    assert len(by_cost) == 0 and by_cost.total_cost == 0


def test_the_cache_is_safe_between_threads(tmp_path):
    f = tmp_path / "t.txt"
    f.write_text("shared")
    cache = StatCache(4, max_cost=1000, cost=len)
    errors = []

    def work():
        try:
            for _ in range(200):
                assert cache.get(str(f), lambda p: open(p).read()) == "shared"
        except Exception as exc:                                                              # noqa: BLE001
            errors.append(exc)
    threads = [threading.Thread(target=work) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert not errors and cache.total_cost == len("shared")


# ---- the service ----------------------------------------------------------------------------------------------------------------------------
@pytest.fixture
def world(db, settings):
    seed_org(db, [("web", "Web")])
    add_task(db, "t-1", "web", RUN, "Build it", created_at=NOW)
    make_run(settings.data_dir, "web", RUN, {"prd.md": "# PRD\n\nSee [[hld]].\n", "hld.md": "# HLD\n"})
    return db, settings


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now


def counting(monkeypatch):
    builds = []
    real = service_module.sources.build_corpus
    monkeypatch.setattr(service_module.sources, "build_corpus", lambda *a, **k: (builds.append(1), real(*a, **k))[1])
    return builds


def test_one_request_derives_the_state_once_whichever_read_it_is(world, monkeypatch):
    db, settings = world
    builds = counting(monkeypatch)
    svc = VaultService(db, settings.data_dir, cache_ttl=0.0)
    calls = [lambda: svc.tree(), lambda: svc.doc(f"{BASE}/prd.md"), lambda: svc.search("PRD"), lambda: svc.resolve("hld"), lambda: svc.filing(f"{BASE}/prd.md"),
             lambda: svc.links(f"{BASE}/prd.md"), lambda: svc.graph(f"{BASE}/prd.md", "local", 2), lambda: svc.graph(None, "global")]
    for i, call in enumerate(calls, 1):
        call()
        assert len(builds) == i, f"read {i} built the state {len(builds) - i + 1} times"


def test_the_state_is_reused_for_the_ttl_then_made_afresh_and_invalidate_drops_it(world, monkeypatch):
    db, settings = world
    builds = counting(monkeypatch)
    clock = Clock()
    svc = VaultService(db, settings.data_dir, cache_ttl=5.0, clock=clock)
    svc.tree()
    svc.doc(f"{BASE}/prd.md")
    clock.now += 4.9
    svc.links(f"{BASE}/prd.md")
    assert len(builds) == 1, "within the ttl one derivation serves every read"
    clock.now += 0.2
    svc.tree()
    assert len(builds) == 2, "past it, afresh"
    svc.invalidate()
    svc.tree()
    assert len(builds) == 3
    (settings.data_dir / "departments" / "web" / "runs" / RUN / "new.md").write_text("# New\n")
    assert [n for n in svc.corpus().notes if n.endswith("new.md")] == [], "an edit shows when the state is next derived, not before"
    clock.now += 6
    assert [n for n in svc.corpus().notes if n.endswith("new.md")]


def test_the_link_index_is_made_once_per_state_and_only_when_asked_for(world, monkeypatch):
    db, settings = world
    from sutra_app.orchestrator.vault import links as L
    made = []
    real = L.build_index
    monkeypatch.setattr(L, "build_index", lambda *a, **k: (made.append(1), real(*a, **k))[1])
    svc = VaultService(db, settings.data_dir, cache_ttl=60.0, clock=Clock())
    svc.tree()
    svc.search("PRD")
    assert made == [], "a tree and a search need no link index"
    svc.links(f"{BASE}/prd.md")
    svc.graph(None, "global")
    svc.doc(f"{BASE}/hld.md")
    assert made == [1], "every read that needs it shares one"


def test_the_service_is_safe_between_threads_and_builds_one_state_at_a_time(world, monkeypatch):
    db, settings = world
    builds = counting(monkeypatch)
    svc = VaultService(db, settings.data_dir, cache_ttl=60.0, clock=Clock())
    errors = []

    def work():
        try:
            for _ in range(5):
                assert svc.doc(f"{BASE}/prd.md")["content"].startswith("# PRD")
                assert svc.links(f"{BASE}/prd.md")["counts"]["outgoing"] >= 1
        except Exception as exc:                                                              # noqa: BLE001
            errors.append(repr(exc))
    threads = [threading.Thread(target=work) for _ in range(6)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert not errors and len(builds) == 1, "six threads, one derivation"
