"""D803 (P286, R-139): Audit reads a real run's result as its reader, and what was left out. Made-up runs, no network, no model."""
from test_engine_patches import inbox_run, j2ft  # noqa: F401  (fixtures used by name)
from test_real_data_dry_run import world  # noqa: F401

OUTPUT = ("digest: 1 entry (the $228 refund)\n"
          "not listed: slack 1797276315 (UVA Community Credit Union): addressed_to_others: UVA customer needs payment link and restored access")


def judged(run, w, monkeypatch, misses, dry=True):
    asked = []
    items = [run.goal["done_when"][2]]
    monkeypatch.setattr(run, "call", lambda fn, fmt, task, *a, **k: asked.append((fmt, task)) or {
        "say": "read", "summary": "s", "reader_misses": misses,
        "findings": [{"item": run._no(t), "verdict": "PASS", "evidence": "the digest lists the refund"} for t in items]})
    got = run._judge_real_run(w, {"output": OUTPUT}, {"created": ["digest.md"]}, items, {"result": ""}, dry=dry)
    return got[items[0]], asked[-1], run._no(items[0])


def test_audit_is_asked_to_read_the_result_as_its_reader(world, j2ft, monkeypatch):
    run, w, _, _ = world
    _, (fmt, task), _ = judged(run, w, monkeypatch, [])
    assert '"reader_misses"' in fmt and j2ft.READER_LINE in task
    assert task.index("ITS OUTPUT") < task.index("READ IT AS ITS READER") < task.index("Then write the summary")


def test_a_reader_miss_quoted_from_the_output_fails_its_item(world, monkeypatch):
    run, w, _, _ = world
    n = run._no(run.goal["done_when"][2])
    (ok, ev), _, _ = judged(run, w, monkeypatch, [{"item": n, "what": "UVA customer needs payment link and restored access",
                                                   "why": "a locked-out customer is what the CEO acts on"}])
    assert ok is False and ev.startswith("the reader would miss: UVA customer needs payment link")


def test_a_miss_not_in_what_audit_was_shown_or_on_another_item_changes_nothing(world, monkeypatch):
    run, w, _, _ = world
    n = run._no(run.goal["done_when"][2])
    for misses in ([{"item": n, "what": "a thread nobody showed Audit", "why": "x"}],      # not in the output: not trusted
                   [{"item": n + 50, "what": "UVA customer needs payment link", "why": "x"}],      # no such item here
                   [{"item": n, "what": "UVA", "why": "x"}]):      # too short to be a quote
        assert judged(run, w, monkeypatch, misses)[0] == (True, "the digest lists the refund")
