"""D742 (P239), R-93: run field-notes (j2-20261217-092840-2d72) built W-1, W-2 and W-3 as one wave. The Requester sent a change
mid-wave, Identity's reply wrote chat.jsonl, and every builder of the wave was failed for "changed files outside its folder:
chat.jsonl": each builder's call resets self.wrote, so J2's own write was lost, and a change no builder made is blamed on all of them.
J2's own writes of a wave round are now kept apart (own_writes) and never counted as a builder's."""
from test_engine_patches import fresh_j2


def test_j2s_own_chat_write_during_a_wave_is_no_builders_write_outside(tmp_path):
    with fresh_j2(tmp_path / "j2", J2_TYPES_DIR=tmp_path / "types") as j2:
        run = j2.J2Run(run_dir=tmp_path / "runs" / "j2-20261217-060000-7f3a")
        run.output, run.out = "website", j2.j2_types.load("website")
        ws = [{"id": f"W-{i}", "outputs": [f"part{i}.md"]} for i in (1, 2)]
        run.wave_members = [{"id": w["id"], "w": w} for w in ws]
        together = [{"id": w["id"], "w": w} for w in ws]
        before, after = {"chat.jsonl": (10, 1.0)}, {"chat.jsonl": (20, 2.0)}
        res = {w["id"]: {"meta": {"tool_calls": []}, "error": None, "secs": 1} for w in ws}
        run.own_writes = set()
        run.post("identity", "Got it: the change is noted.")      # J2's own reply, mid-wave
        assert "chat.jsonl" in run.own_writes
        views = run._wave_views(1, 1, ["W-1", "W-2"], together, before, after, res, {})
        assert all(v["outside"] == [] for v in views.values())
        run.own_writes = set()      # a change J2 did not make is still caught
        views = run._wave_views(1, 1, ["W-1", "W-2"], together, before, after, res, {})
        assert all(v["outside"] == ["chat.jsonl"] for v in views.values())
