"""D721 (P220, R-76), from Gate Keeper run j2-20261216-135511-17f7: W-4 built game.js and its tests; index.html was another workflow's
and not there yet. Code checked "the page parses" on the folder's other files glued together (game.js, the plan's notes) and failed it on
tags inside JavaScript strings, so W-4's builder was sent back once for a page it does not make."""
from test_engine_patches import fresh_j2  # noqa: F401


def test_a_page_check_before_the_page_exists_could_not_run(tmp_path):
    with fresh_j2(tmp_path / "e") as e:
        run = e.J2Run(run_dir=tmp_path / "runs" / "j2-20261216-135511-17f7")
        run.folder, run.doc = False, False
        run.out = {"folder": "out", "entry_file": "index.html", "output": "browser_game", "sections": []}
        out = tmp_path / "runs" / "j2-20261216-135511-17f7" / "out"
        out.mkdir(parents=True)
        (out / "game.js").write_text("el.innerHTML = '<h1>Gate Keeper</h1><button>Start';\n")
        w = {"id": "W-4", "atoms": [{"id": "W-4.a1", "verification": [
            {"text": "The page parses", "type": "named-test", "target": "page-parses", "file": "index.html", "expect": True},      # D794: a check of one file names it
            {"text": "game.js exists", "type": "file-exists", "target": "game.js", "expect": True}]}]}
        failed = run._run_checks(w, 1, run._out_text(), folder=str(out))
        assert failed == []
        res = {r["check"]: r for r in w["atoms"][0]["results"]}
        assert res["The page parses"]["pass"] is None and "'index.html' is not in the folder yet" in res["The page parses"]["evidence"]
        assert res["game.js exists"]["pass"] is True
        (out / "index.html").write_text("<!doctype html><html><body><h1>x</h1></body></html>")
        w["atoms"][0].pop("results")
        assert run._run_checks(w, 2, run._out_text(), folder=str(out)) == []
        assert {r["check"]: r["pass"] for r in w["atoms"][0]["results"]}["The page parses"] is True
