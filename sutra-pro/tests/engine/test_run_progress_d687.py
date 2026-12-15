"""D687 (P202, R-52): run j2-20261215-080322-e3d7's dry run read real mail for 50 minutes with nothing in the chat; a real or
dry run now says every few minutes that it is still running, and the time limit still stops it with what it printed."""
import subprocess
import sys

import pytest

from sutra_app.engine import j2


def test_a_long_run_is_said_while_it_runs_and_ends_as_subprocess_run_does():
    said = []
    p = j2.run_progress([sys.executable, "-c", "import time; time.sleep(0.5); print('done')"], None, 10, None,
                        progress=said.append, every=0.1)
    assert p.returncode == 0 and p.stdout.strip() == "done" and len(said) >= 2 and said == sorted(said)


def test_the_limit_still_stops_it_with_what_it_printed():
    with pytest.raises(subprocess.TimeoutExpired) as e:
        j2.run_progress([sys.executable, "-u", "-c", "import time; print('reading'); time.sleep(30)"], None, 0.5, None, every=0.2)
    out = e.value.output or ""      # subprocess.run's own TimeoutExpired: bytes on some Pythons, as before P202
    assert "reading" in (out.decode() if isinstance(out, bytes) else out)


def test_the_line_names_the_time_and_the_limit():
    posted = []
    run = j2.J2Run.__new__(j2.J2Run)
    run.post = lambda who, text: posted.append((who, text))
    run._run_progress("The dry run on the real data", 3600)(600)
    assert posted == [("system", "The dry run on the real data is still running: 10 minute(s) of its 60-minute limit. "
                                 "Nothing is sent while it runs.")]
