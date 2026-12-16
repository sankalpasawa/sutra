"""D706 (P213, R-60): Audit's and Adaptation's read-only tools reach the newest dry_run/<wid>/work folder, and Adaptation's fix task names it.
Run 5fef's dry run wrote which rule kept each wrong thread open, and Adaptation said its tools could only read the product folder."""
import os
import time

from test_engine_patches import fresh_j2  # noqa: F401


def test_the_newest_dry_run_folder_is_granted_and_none_without_one(tmp_path, monkeypatch):
    with fresh_j2(tmp_path / "e", J2_TOOLS="1") as j2:
        monkeypatch.setattr(j2.llm, "tools_on", lambda: True)
        run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261216-050943-5fef")
        assert run._last_dry_run() is None
        old, new = (os.path.join(run.dir, "dry_run", w, "work") for w in ("W-27", "W-28"))
        os.makedirs(old)
        time.sleep(0.01)
        os.makedirs(new)
        assert run._last_dry_run() == new
        os.makedirs(os.path.join(run.dir, "dry_run", "W-29", "guard"))      # a dry run with no work folder is not one
        assert run._last_dry_run() == new
        run.folder, run.out = True, {}      # a folder output: Audit and Adaptation get read-only tools (P175, P202)
        tools = run._audit_tools()
        assert tools["tools"] == ["Read", "Glob", "Grep"] and tools["extra"] == [new]
