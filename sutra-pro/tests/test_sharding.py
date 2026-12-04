"""The validation suite's shards (D514, tests/conftest.py `_select_shard`): the CI matrix runs the suite as several legs at
once, each keeping one shard. Proved here: every test runs in exactly one shard, a test FILE is never split across shards
(so a module-scoped fixture is built once per system and a module's ordered steps stay in order), the order inside a
shard is the collection order, the split is deterministic and balanced by test count, and with no shard variables (or
unusable ones) nothing is deselected at all."""
import importlib.util
import os
import subprocess
import sys
import textwrap
from pathlib import Path

import pytest

TESTS = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location("suite_conftest", TESTS / "conftest.py")
suite_conftest = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(suite_conftest)

# four files of different sizes: 4 + 2 + 3 + 1 = 10 tests
FILES = {"test_a.py": 4, "test_b.py": 2, "test_c.py": 3, "test_d.py": 1}
ALL = [f"{name}::t{n}" for name, count in FILES.items() for n in range(1, count + 1)]


# ---------------------------------------------------------------- the packing (pure)

def test_every_file_gets_exactly_one_shard_and_the_split_is_balanced_by_count():
    owner = suite_conftest.shard_of_files(FILES, 2)
    assert set(owner) == set(FILES) and set(owner.values()) <= {0, 1}
    loads = [sum(FILES[f] for f, s in owner.items() if s == shard) for shard in (0, 1)]
    assert sorted(loads) == [5, 5]


def test_the_packing_is_deterministic_and_independent_of_the_order_files_are_given():
    reordered = dict(reversed(list(FILES.items())))
    assert suite_conftest.shard_of_files(FILES, 3) == suite_conftest.shard_of_files(reordered, 3)


def test_more_shards_than_files_leaves_some_shards_empty_but_drops_nothing():
    owner = suite_conftest.shard_of_files({"test_x.py": 3}, 4)
    assert owner == {"test_x.py": 0}


# ---------------------------------------------------------------- the real collection hook, end to end

@pytest.fixture
def suite(tmp_path):
    """The real tests/conftest.py beside four synthetic test files; each test appends its id to a log as it runs."""
    (tmp_path / "conftest.py").write_text((TESTS / "conftest.py").read_text(encoding="utf-8"), encoding="utf-8")
    (tmp_path / "pytest.ini").write_text("[pytest]\nmarkers =\n    live\n    slow\n    browser\n")
    for name, count in FILES.items():
        body = "import os\n" + "".join(textwrap.dedent(f"""
            def test_t{n}():
                with open(os.environ["SHARD_TEST_LOG"], "a") as log:
                    log.write("{name}::t{n}\\n")
            """) for n in range(1, count + 1))
        (tmp_path / name).write_text(body)
    return tmp_path


def run(suite, log, **shard_env):
    env = {k: v for k, v in os.environ.items() if not k.startswith(("SUTRA_", "PYTEST"))}
    env.update(shard_env, SHARD_TEST_LOG=str(log))
    done = subprocess.run([sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "-p", "no:randomly"],
                          cwd=suite, env=env, capture_output=True, text=True)
    assert done.returncode == 0, done.stdout + done.stderr
    return log.read_text().split() if log.exists() else []


def test_every_test_runs_in_exactly_one_shard_and_no_file_is_split(suite, tmp_path):
    ran = {i: run(suite, tmp_path / f"shard{i}.log", SUTRA_SHARD_INDEX=str(i), SUTRA_SHARD_TOTAL="2") for i in (1, 2)}
    assert sorted(ran[1] + ran[2]) == sorted(ALL), "the shards together run the whole suite, each test once"
    assert not set(ran[1]) & set(ran[2])
    for name in FILES:
        holders = [i for i in (1, 2) if any(t.startswith(name + "::") for t in ran[i])]
        assert len(holders) == 1, f"{name} is split across shards {holders}"


def test_inside_a_shard_each_file_keeps_its_collection_order(suite, tmp_path):
    for i in (1, 2):
        ran = run(suite, tmp_path / f"order{i}.log", SUTRA_SHARD_INDEX=str(i), SUTRA_SHARD_TOTAL="2")
        for name in FILES:
            mine = [t for t in ran if t.startswith(name + "::")]
            assert mine == sorted(mine, key=lambda t: int(t.rsplit("t", 1)[1])), mine


@pytest.mark.parametrize("shard_env", [{}, {"SUTRA_SHARD_TOTAL": "1", "SUTRA_SHARD_INDEX": "1"},
                                       {"SUTRA_SHARD_TOTAL": "2", "SUTRA_SHARD_INDEX": "3"},
                                       {"SUTRA_SHARD_TOTAL": "two", "SUTRA_SHARD_INDEX": "1"}])
def test_without_usable_shard_variables_nothing_is_deselected(suite, tmp_path, shard_env):
    assert run(suite, tmp_path / "all.log", **shard_env) == ALL, "the whole suite, in collection order"
