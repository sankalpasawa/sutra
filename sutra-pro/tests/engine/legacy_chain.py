"""P56 (D472): the document chain as `_plan_stages` built it before D472, for the tests of the chain machinery that stays for old
runs until step 2 deletes it (`_next_stage`, `_begin_stage`, rehydrating a chain, a send after documents). New runs never build a
chain; these tests restore the old planning step on purpose. Test code only: nothing in sutra_app imports this module."""
import sys


def old_plan_stages(self):
    """`J2Run._plan_stages` as it was at 50f5e292 (documents first, then sends, then pages)."""
    j2 = sys.modules[type(self).__module__]
    llm, j2_types, j2_send = j2.llm, j2.j2_types, j2.j2_send
    if self.stages or self.goal or (self.out or {}).get("single"):
        return
    said = [self.request] + [x["answer"] for x in self.intake]
    self.plan_sends = []
    with llm.tagged(function="adaptation", step=2, cycle=self.cycle, stage=self.stage_kind or self.output):
        chosen = self._run_tpl_start(said) if self.run_tpl else self._deliverables(said)
    if chosen is None:
        return False
    docs = [k for k in chosen if j2_types.info(k)["form"] == "document"]
    site = [k for k in chosen if k not in docs]
    deeds = self.plan_sends
    for k in deeds:
        if j2_send.names_other(k, *said) and k not in self.deed_seen:
            self.deed_seen.add(k)
            self.post("system", f"You named a different {'address' if k == 'send_email' else 'Slack channel or person'}. "
                      f"Test mode sends only to the configured test {'address' if k == 'send_email' else 'Slack target'}, "
                      "so nothing goes to the one you named.", warning=True)
    if deeds and not docs and "none" not in self.deed_seen:
        self.deed_seen.add("none")
        self.post("system", "A send needs a document to send. Ask for a PRD, HLD or LLD as well; nothing will be sent.",
                  warning=True)
    if not docs:
        if site and site[0] != self.output:
            self._apply_output(site[0])
        return
    self.docset = docs
    self.stages = docs + deeds + site
    self.stage_i = 0
    self._apply_output(self.stages[0])
    self.site_tag = self.stages[0] + "-" if len(self.stages) > 1 else ""
    self.stage_checked = False
    names = j2.and_list(f"the {j2.output_def(k)['noun']}" for k in docs)
    then = "".join(f", then {self._sw(k)}" for k in self.stages if k not in docs and k not in j2_send.DEEDS)
    self.post("system", f"Documents asked for: {names}" + then
              + (f", then {j2.and_list(j2_send.DEEDS[k]['words'] for k in deeds)} of the last document" if deeds else "")
              + ". They are written in that order, each from the one before.")


def restore(monkeypatch, *modules):
    """Every J2Run of these modules plans as before D472: a document type is a type again (`_doc_type` is False, so the
    planner keeps it and no document is a file) and `_plan_stages` builds the chain."""
    for m in {id(m): m for m in modules if m is not None and hasattr(m, "J2Run")}.values():
        monkeypatch.setattr(m.J2Run, "_doc_type", staticmethod(lambda k: False))
        monkeypatch.setattr(m.J2Run, "_plan_stages", old_plan_stages)
