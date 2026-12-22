"""P10 (work package E1, engine design 3.4 and risk 12): the template library's index is read, changed and written back, so two writers
storing different templates could lose one entry. `store` runs inside an `fcntl.flock` on `<library>/.lock`; a writer that waits longer
than `LOCK_WAIT_S` gets `LibraryBusy`. D795: no run makes or uses a template any more (the router went, with `mark_used`, `note_version`
and `mark_run_template_used`); `store` is what the shared library's pull (D501) writes through. The race is reproduced with real
processes; the 30 s wait is cut down to a fraction of a second here."""
import ast
import contextlib
import json
import os
import subprocess
import sys
import textwrap
import time
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
ENGINE = "sutra_app.engine"
J2_MODULES = ("j2", "j2_agent", "j2_agent_models", "j2_agent_views", "j2_artifact_models", "j2_artifacts", "j2_board", "j2_change",
              "j2_check", "j2_map", "j2_realization", "j2_rules", "j2_schema", "j2_send", "j2_story", "j2_studio", "j2_template_lib",
              "rehydrate")
BREW_LAB = ("A one-page website for Brew Lab, a small specialty coffee shop in Indiranagar, Bengaluru. Visitors should "
            "see the menu with prices, the opening hours, and where to find us, and be able to pre-order a coffee for "
            "pickup. It should feel warm and modern and work well on a phone.")

# One writer process: waits for the start file, then stores COUNT templates with its own names and facts.
WRITER = textwrap.dedent('''
    import os, sys, time
    from sutra_app.engine import j2_template_lib as L
    prefix, count, start = sys.argv[1], int(sys.argv[2]), sys.argv[3]
    while not os.path.exists(start):
        time.sleep(0.002)
    gen = L.generic("website", "Section")
    for i in range(count):
        fact = f"{prefix} fact {i}"
        t = L.SpecialisedTemplate.model_validate({
            "name": f"{prefix} template {i}", "description": fact, "fields": [x.model_dump() for x in gen.fields],
            "objects": [o.model_dump() for o in gen.objects], "rules": [], "artifact": "website", "section": "Section",
            "kind": "specialised", "extends": L.generic_ref("website", "Section"),
            "made_by": {"run": prefix, "workflow": "w1", "atom": "a1", "agent": "test"},
            "context": {"business_type": "cafe", "facts_used": [fact], "fingerprint": L.sha_of(fact)}})
        L.store(t)
    print("stored", count)
''')
# A holder process: takes the library lock and keeps it until its stdin closes.
HOLDER = textwrap.dedent('''
    import fcntl, os, sys
    os.makedirs(sys.argv[1], exist_ok=True)
    fd = os.open(os.path.join(sys.argv[1], ".lock"), os.O_RDWR | os.O_CREAT, 0o600)
    fcntl.flock(fd, fcntl.LOCK_EX)
    print("held", flush=True)
    sys.stdin.read()
''')


def child_env(library: Path) -> dict:
    env = {k: v for k, v in os.environ.items() if not k.startswith(("J2_", "STUDIO_"))}
    env.update(J2_LIBRARY_DIR=str(library), PYTHONPATH=os.pathsep.join([str(REPO), *sys.path]))
    return env


@contextlib.contextmanager
def lock_held_by_another_process(library: Path):
    holder = subprocess.Popen([sys.executable, "-c", HOLDER, str(library)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              text=True)
    try:
        assert holder.stdout.readline().strip() == "held"
        yield
    finally:
        holder.stdin.close()
        holder.wait(timeout=10)


@pytest.fixture
def tpl(tmp_path, monkeypatch):
    """The vendored template library module pointed at a temp library, with a short lock wait."""
    for key in [k for k in os.environ if k.startswith(("J2_", "STUDIO_"))]:
        monkeypatch.delenv(key)
    monkeypatch.setenv("J2_LIBRARY_DIR", str(tmp_path / "library"))
    from sutra_app.engine import j2_template_lib
    monkeypatch.setattr(j2_template_lib, "LOCK_WAIT_S", 0.3)
    return j2_template_lib


def a_template(L, name="Cafe menu", fact="espresso"):
    """A specialised template as the shared library's pull hands `store` one (D795: the router that made them went)."""
    gen = L.generic("website", "Section")
    return L.SpecialisedTemplate.model_validate({
        "name": name, "description": f"made from {fact}", "fields": [x.model_dump() for x in gen.fields],
        "objects": [o.model_dump() for o in gen.objects], "rules": [], "artifact": "website", "section": "Section", "kind": "specialised",
        "extends": L.generic_ref("website", "Section"), "made_by": {"run": "r1", "workflow": "w1", "atom": "a1", "agent": "test"},
        "context": {"business_type": "cafe", "facts_used": [fact], "fingerprint": L.sha_of(fact)}})


# ---- the race ------------------------------------------------------------------------------------------------------------
def test_two_processes_storing_different_templates_keep_both_index_entries(tmp_path):
    library, start = tmp_path / "library", tmp_path / "go"
    procs = [subprocess.Popen([sys.executable, "-c", WRITER, prefix, "6", str(start)], env=child_env(library),
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) for prefix in ("alpha", "beta")]
    time.sleep(0.5)             # both are in their wait loop: they start together
    start.write_text("go")
    outs = [p.communicate(timeout=120) for p in procs]
    assert [p.returncode for p in procs] == [0, 0], outs
    index = json.loads((library / "index.json").read_text())
    names = sorted(e["name"] for e in index["templates"])
    assert names == sorted(f"{p} template {i}" for p in ("alpha", "beta") for i in range(6))
    for entry in index["templates"]:
        assert [v["version"] for v in entry["versions"]] == [1]


def test_the_lock_file_lives_in_the_library_and_is_private(tpl, tmp_path):
    tpl.store(a_template(tpl))
    lock = tmp_path / "library" / ".lock"
    assert lock.is_file() and (lock.stat().st_mode & 0o777) == 0o600


def test_the_same_process_can_store_twice_in_a_row(tpl):
    t, version, created = tpl.store(a_template(tpl))
    again, version2, created2 = tpl.store(a_template(tpl))
    assert (version, created, version2, created2) == (1, True, 1, False), "the same content is the same version"
    changed, version3, created3 = tpl.store(a_template(tpl, fact="oat milk"))
    assert (version3, created3) == (2, True), "a change under the same name is the next version"


# ---- LibraryBusy ------------------------------------------------------------------------------------------------------
def test_store_gives_up_with_library_busy_after_the_wait(tpl, tmp_path):
    with lock_held_by_another_process(tmp_path / "library"):
        began = time.monotonic()
        with pytest.raises(tpl.LibraryBusy, match="locked by another run"):
            tpl.store(a_template(tpl))
        assert 0.25 <= time.monotonic() - began < 5
    assert tpl.index()["templates"] == [], "nothing was written without the lock"


# D795: test_mark_used_gives_up_the_same_way retired: mark_used went with the template router (D795)


def test_a_wait_that_ends_in_time_succeeds(tpl, tmp_path, monkeypatch):
    monkeypatch.setattr(tpl, "LOCK_WAIT_S", 20.0)
    holder = subprocess.Popen([sys.executable, "-c", HOLDER, str(tmp_path / "library")], stdin=subprocess.PIPE,
                              stdout=subprocess.PIPE, text=True)
    assert holder.stdout.readline().strip() == "held"
    import threading
    threading.Timer(0.4, holder.stdin.close).start()
    began = time.monotonic()
    t, version, created = tpl.store(a_template(tpl))
    assert created and version == 1 and 0.3 <= time.monotonic() - began < 10
    holder.wait(timeout=10)


def test_the_lock_is_released_when_the_write_fails(tpl, monkeypatch):
    real = tpl._save_index
    monkeypatch.setattr(tpl, "_save_index", lambda idx: (_ for _ in ()).throw(OSError("disk full")))
    with pytest.raises(OSError, match="disk full"):
        tpl.store(a_template(tpl))
    monkeypatch.setattr(tpl, "_save_index", real)
    assert tpl.store(a_template(tpl, name="Another"))[2] is True, "the next writer was not locked out"


def test_library_busy_is_a_runtime_error_and_lock_wait_is_30_seconds():
    from sutra_app.engine import j2_template_lib
    assert issubclass(j2_template_lib.LibraryBusy, RuntimeError) and j2_template_lib.LOCK_WAIT_S == 30.0


# D795: test_two_processes_use_one_run_template_and_adapt_a_section_at_once_without_losing_a_row retired: mark_run_template_used and note_version went with run templates and the router
# D795: test_note_version_and_mark_run_template_used_give_up_with_library_busy retired: both writers went (D795)
# D795: test_the_originals_are_kept_under_their_underscore_names_and_the_wrappers_take_the_lock retired: only `store` is wrapped now; test_the_library_lock_is_taken_by_store_alone_and_never_nested checks it


# ---- D181: no function that takes the lock reaches another (D795: `store` is the one left)
def module_functions(path: Path):
    tree = ast.parse(path.read_text(encoding="utf-8"))
    return {n.name: n for n in tree.body if isinstance(n, ast.FunctionDef)}


def lock_takers(funcs):
    """Functions that take the library lock themselves: a `with _library_lock():` in the body."""
    out = set()
    for name, fn in funcs.items():
        for node in ast.walk(fn):
            if isinstance(node, ast.With) and any(isinstance(i.context_expr, ast.Call) and getattr(i.context_expr.func, "id", "") == "_library_lock"
                                                  for i in node.items):
                out.add(name)
    return out


def reachable(funcs, start):
    """Module functions called, directly or through other module functions, from `start` (by plain name)."""
    seen, todo = set(), [start]
    while todo:
        fn = funcs[todo.pop()]
        for node in ast.walk(fn):
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in funcs and node.func.id not in seen:
                seen.add(node.func.id)
                todo.append(node.func.id)
    return seen


def test_the_library_lock_is_taken_by_store_alone_and_never_nested():
    """The lock is a non-reentrant flock: a second acquire on a new descriptor of the same process waits LOCK_WAIT_S and then fails
    (D181). No function that takes it may reach one that takes it. D795: `store` is the one writer left that takes it (`collect`, the
    host's catalog step, went)."""
    funcs = module_functions(REPO / "sutra_app" / "engine" / "j2_template_lib.py")
    takers = lock_takers(funcs)
    assert takers == {"store"} and "_store" in funcs
    for name in sorted(takers):
        assert not (reachable(funcs, name) & takers), f"{name} reaches a function that takes the library lock"
    assert "collect" not in funcs


def test_no_function_that_writes_the_index_runs_outside_the_lock_unless_it_is_a_developer_tool():
    """Every writer of the index (`_save_index`) is a wrapper's original, or a function listed here as a developer tool the app never
    calls (D181), or a function reached only from those: a new J2 writer that nobody wrapped fails here."""
    funcs = module_functions(REPO / "sutra_app" / "engine" / "j2_template_lib.py")
    takers = lock_takers(funcs)
    inside = set()
    for name in takers:
        inside |= reachable(funcs, name)
    writers = {n for n, fn in funcs.items() if any(isinstance(x, ast.Call) and getattr(x.func, "id", "") == "_save_index" for x in ast.walk(fn))}
    developer_tools = {"save_run_template"}      # D795: the shared library's pull writes a run template through it; move_versions and collect went
    assert writers - inside - takers - developer_tools == set(), "an index writer that takes no lock"


# D795: test_a_run_that_cannot_get_the_lock_falls_back_to_the_generic_template retired: no run routes a template (the router went)


# D795: test_the_same_run_creates_its_templates_when_the_library_is_free retired: no run makes a template (the generator went)
