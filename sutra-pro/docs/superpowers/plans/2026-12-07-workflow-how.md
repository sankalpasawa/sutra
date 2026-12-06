# Workflow "How" (model, effort, template, skills) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every J2 workflow states the model, effort, template and skills it runs on, and its builder calls really run on a model and effort picked by two questions (decided or open; test or judge).

**Architecture:** A small pure module holds the table and the rules. The engine stores a `how` on each registered workflow and sends its model and effort with every builder call; the router uses that as a "plan pick" only when the owner made no pick. The team page's part drawer shows the `how`.

**Tech Stack:** Python 3.11 (pydantic v2, pytest), the vendored J2 engine (`sutra_app/engine`), the connectors router, React 18 + TypeScript + vitest (`webui/`).

**Spec:** `docs/superpowers/specs/2026-12-07-workflow-how-design.md`

## Global Constraints

- Work only in the worktree `D:\sutra-workflow-how` on branch `feat/workflow-how`. Never touch `C:\Users\sandi\Documents\sutra`: another session has uncommitted work there. All commands run from `D:\sutra-workflow-how\sutra-pro`.
- Run Python as `scripts/py -m pytest ...` from that folder (it must import `D:\sutra-workflow-how\sutra-pro\sutra_app`; check once with `scripts/py -c "import sutra_app; print(sutra_app.__file__)"`).
- The engine is vendored J2. Every change to a file under `sutra_app/engine` that J2 owns (`j2.py`, `j2_studio.py`, `agents/j2/adaptation.md`) belongs to patch **P89** in `sutra_app/engine/VENDORED.md`. P88 and D550 are reserved by work in flight; do not use them. The decision is **D551** (`git fetch origin` first; if `origin/main` already has D551 or P89, take the next free numbers and use them everywhere below).
- Code inside vendored J2 files stays Python 3.9 syntax (`Optional[...]`, no `X | Y` types), as their headers say.
- The interface is React only: nothing new under `sutra_app/ui`.
- Never write a person's name, a login or an absolute home path into any file under `sutra-pro/`.
- Never run `scripts/live_smoke.py`. No release.
- Commits: confirm `git config user.name` prints `hybridbonfire`; never pass an identity with `-c`. End each commit message with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
- Table values, exactly: decided+code `haiku`/`low`/backup `sonnet`; decided+judge `sonnet`/`medium`/backup `opus`; open+code `sonnet`/`high`/backup `opus`; open+judge `opus`/`high`/backup `fable`. Decided means zone `operate`; open means `analyze`, `experiment`, `stabilize`. Haiku with tools runs at `medium` at least. The backup takes over after 2 failed check runs.
- In this round `template` is always `"none"` and `skills` is always `[]`.

## Review Focus

1. A run with realization off, or a workflow with no zone: no `how` is stored and its calls are byte-for-byte what they are today (effort `low`/`high`, no model sent). Test in Task 3.
2. The owner set a pick for the agent, the run or the team: the plan pick is ignored. Test in Task 2.
3. A saved run from before this change (no `how` in `workflows.json`) opens on the team page: the record has `how: []` and the row is not drawn. Tests in Task 4.
4. The plan's model cannot run (provider signed out): the call still answers through the policy, and the note says "the plan's choice", never "your choice". Test in Task 2.
5. A page workflow whose only test is an expected output of kind `behavior` states `check: "code"`: it is accepted. Test in Task 1 and Task 3.

---

### Task 1: The table and its rules (`model_choice`)

**Files:**
- Create: `sutra_app/engine/model_choice.json`
- Create: `sutra_app/engine/model_choice.py`
- Modify: `pyproject.toml` (package-data: add `"engine/model_choice.json",` on the line after `"engine/dry_run_writes.json",`). Then run `grep -rn "dry_run_writes.json" pyproject.toml MANIFEST.in scripts tests` and mirror every packaging or wheel-content pin you find for the new file.
- Test: `tests/engine/test_model_choice.py`

**Interfaces:**
- Consumes: nothing.
- Produces (all in `sutra_app/engine/model_choice.py`, Python 3.9 syntax):
  - `load(path: Optional[str] = None) -> dict` reads the JSON beside the module (cached; `path` overrides for tests).
  - `read_check(signals: Iterable[str], table: Optional[dict] = None) -> str` returns `"code"` when any signal is in `test_signals`, else `"judge"`.
  - `check_problem(stated: object, signals: Iterable[str], table: Optional[dict] = None) -> Optional[str]`.
  - `how(zone: object, stated: object, reason: object, signals: Iterable[str], tools: bool, table: Optional[dict] = None) -> Optional[dict]`.
  - `pick(how: Optional[dict], check_fails: int, table: Optional[dict] = None) -> Optional[dict]` returns `{"provider", "model", "effort"}`.
  - A "signal" is a verification `type` or an expected-output `kind` of a workflow's atoms.

- [ ] **Step 1: Write `model_choice.json`**

```json
{
  "schema": "model-choice/1",
  "provider": "claude",
  "decided_zones": ["operate"],
  "open_zones": ["analyze", "experiment", "stabilize"],
  "test_signals": ["test-passed", "named-test", "behavior-steps", "test", "behavior"],
  "table": {
    "decided": {"code": {"model": "haiku", "effort": "low", "backup": "sonnet"},
                "judge": {"model": "sonnet", "effort": "medium", "backup": "opus"}},
    "open": {"code": {"model": "sonnet", "effort": "high", "backup": "opus"},
             "judge": {"model": "opus", "effort": "high", "backup": "fable"}}
  },
  "tools_min_effort": {"haiku": "medium"},
  "backup_after_fails": 2
}
```

- [ ] **Step 2: Write the failing tests** in `tests/engine/test_model_choice.py`

```python
from sutra_app.engine import model_choice as mc
from sutra_app.connectors.model_catalog import claude_options

KEYS = {"check", "check_from", "model", "effort", "backup", "template", "skills", "reason"}

def test_the_four_boxes():
    assert mc.how("operate", "code", "settings are given", ["file-exists", "test-passed"], False) == {
        "check": "code", "check_from": "adaptation", "model": "haiku", "effort": "low", "backup": "sonnet",
        "template": "none", "skills": [], "reason": "settings are given"}
    h = mc.how("operate", "judge", "Audit reads it", ["file-exists"], False)
    assert (h["model"], h["effort"], h["backup"]) == ("sonnet", "medium", "opus")
    for zone in ("analyze", "experiment", "stabilize"):
        h = mc.how(zone, "code", "r", ["test-passed"], False)
        assert (h["model"], h["effort"], h["backup"]) == ("sonnet", "high", "opus")
        h = mc.how(zone, "judge", "r", [], False)
        assert (h["model"], h["effort"], h["backup"]) == ("opus", "high", "fable") and set(h) == KEYS

def test_haiku_with_tools_runs_at_medium_and_others_keep_their_effort():
    assert mc.how("operate", "code", "r", ["test-passed"], True)["effort"] == "medium"
    assert mc.how("analyze", "code", "r", ["test-passed"], True)["effort"] == "high"

def test_no_zone_means_no_how():
    assert mc.how(None, "code", "r", ["test-passed"], False) is None
    assert mc.how("weird", "judge", "r", [], False) is None

def test_a_check_that_is_not_stated_is_read_from_the_checks_with_a_code_made_reason():
    h = mc.how("operate", None, None, ["file-exists", "test-passed"], False)
    assert (h["check"], h["check_from"]) == ("code", "checks") and h["reason"]
    assert mc.how("operate", "", "", ["file-exists", "facts-present"], False)["check"] == "judge"
    assert mc.how("analyze", None, None, ["behavior"], False)["check"] == "code"

def test_check_problem():
    assert mc.check_problem(None, []) is None and mc.check_problem("", []) is None
    assert mc.check_problem("judge", ["test-passed"]) is None
    assert mc.check_problem("code", ["test-passed"]) is None and mc.check_problem("code", ["behavior"]) is None
    assert 'check "code" needs a test check' in mc.check_problem("code", ["file-exists", "facts-present"])
    assert 'is not "code" or "judge"' in mc.check_problem("maybe", [])

def test_pick_moves_to_the_backup_after_two_failed_check_runs():
    h = mc.how("operate", "code", "r", ["test-passed"], False)
    assert mc.pick(h, 0) == mc.pick(h, 1) == {"provider": "claude", "model": "haiku", "effort": "low"}
    assert mc.pick(h, 2) == {"provider": "claude", "model": "sonnet", "effort": "low"}
    assert mc.pick(None, 0) is None and mc.pick({}, 0) is None

def test_every_model_of_the_table_is_one_the_claude_catalog_accepts():
    known = {o.slug for o in claude_options()}
    for row in mc.load()["table"].values():
        for box in row.values():
            assert {box["model"], box["backup"]} <= known
```

- [ ] **Step 3: Run them and see them fail**

Run: `scripts/py -m pytest tests/engine/test_model_choice.py -q`
Expected: FAIL (`ModuleNotFoundError` or `ImportError` for `model_choice`).

- [ ] **Step 4: Implement `model_choice.py`**

Rules the tests do not fully pin:
- `how()` returns `None` unless `zone` is in `decided_zones` or `open_zones`.
- The check is `stated` when it is `"code"` or `"judge"` (then `check_from` is `"adaptation"`); otherwise `read_check(signals)` with `check_from` `"checks"`.
- `reason` is `str(reason).strip()[:300]` when that is non-empty and the check was stated; otherwise a code-made sentence: `"<zone>: everything is already decided"` or `"<zone>: a decision is still open"`, then `"; a test checks the result"` or `"; someone has to judge the result"`.
- `check_problem` messages, exactly: `check 'X' is not "code" or "judge"` (with `repr`), and `check "code" needs a test check: give an atom a verification of type test-passed, named-test or behavior-steps, or set check to "judge"`.
- `pick()` returns `None` when `how` has no `model`.

- [ ] **Step 5: Run the tests and see them pass**

Run: `scripts/py -m pytest tests/engine/test_model_choice.py -q`
Expected: 7 passed.

- [ ] **Step 6: Commit**

```bash
git add sutra_app/engine/model_choice.py sutra_app/engine/model_choice.json tests/engine/test_model_choice.py pyproject.toml
git commit -m "feat(engine): model_choice, the table and rules that pick a workflow's model and effort"
```

---

### Task 2: A plan pick travels from the engine to the router

**Files:**
- Modify: `sutra_app/engine/port.py` (`CompletionRequest`)
- Modify: `sutra_app/engine/llm.py` (`ask`)
- Modify: `sutra_app/connectors/models.py` (`RouteContext`)
- Modify: `sutra_app/connectors/router.py` (`Plan`, `Router.complete`, `Router._plan`, `Router._with_pick_note`)
- Test: `tests/engine/test_engine_port_contract.py`, `tests/connectors/test_router_pick.py`, `tests/engine/test_engine_picks.py`, `tests/engine/test_engine_llm_shim.py`

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces:
  - `CompletionRequest.effort: Literal["low", "medium", "high", "xhigh", "max"] = "high"`; two new last fields `provider: Optional[str] = None` and `model: Optional[str] = Field(None, max_length=100)`.
  - `llm.ask(system, user, mock, ..., tools=None, *, tag=None, provider=None, model=None) -> str` passes both into the request.
  - `RouteContext.plan_pick: Optional[Pick] = None`.
  - `Plan.pick_from_plan: bool = False`.

- [ ] **Step 1: Write the failing tests**

In `tests/engine/test_engine_port_contract.py`: change the pinned field list to end with `"budget", "provider", "model"`; replace the "`model="sonnet"` raises" assertion with one that `CompletionRequest(system="s", user="u", color="red")` raises; move `{"effort": "medium"}` out of the `bad` parametrize list and add `{"effort": "turbo"}`; add:

```python
def test_a_request_carries_a_plan_pick_and_the_five_efforts():
    req = CompletionRequest(system="s", user="u", effort="medium", provider="claude", model="haiku")
    assert (req.effort, req.provider, req.model) == ("medium", "claude", "haiku")
    assert CompletionRequest(system="s", user="u").model is None
```

In `tests/connectors/test_router_pick.py`, with the file's own `Rig` (give its ask helper a way to set `ctx.plan_pick`):

```python
def test_a_plan_pick_is_used_when_the_owner_made_none(rig):
    rig.current = None
    assert rig.ask(plan_pick=Pick(provider="claude", model="haiku", effort="medium")) == "claude"
    assert rig.claude.got == [{"model": "haiku", "effort": "medium"}]

def test_the_owners_pick_beats_the_plan_pick(rig):
    rig.current = Pick(provider="claude", model="opus", effort="low")
    rig.ask(plan_pick=Pick(provider="claude", model="haiku", effort="medium"))
    assert rig.claude.got == [{"model": "opus", "effort": "low"}]

def test_a_plan_pick_that_cannot_run_is_noted_as_the_plans_choice(rig):
    # make claude unusable the way the file's existing "pick cannot run" test does, then:
    note = ...  # the note of the usage row / result, read as that existing test reads it
    assert note.startswith("the plan's choice for W-3 (claude) could not run:") and "your choice" not in note
```

In `tests/engine/test_engine_picks.py`, next to the existing `RouterPort.complete` test: a `CompletionRequest(..., provider="claude", model="haiku", effort="medium")` tagged `function="W-3"`, with no `choices.json`, reaches the connector as `("haiku", "medium")`; with a `choices.json` whose `default` is a claude/opus pick it reaches it as opus.

In `tests/engine/test_engine_llm_shim.py`, with the file's recording port: `llm.ask("s", "u", None, effort="medium", provider="claude", model="haiku")` builds a request whose `(effort, provider, model)` is `("medium", "claude", "haiku")`, and a call without them has `provider is None and model is None`.

- [ ] **Step 2: Run them and see them fail**

Run: `scripts/py -m pytest tests/engine/test_engine_port_contract.py tests/connectors/test_router_pick.py tests/engine/test_engine_picks.py tests/engine/test_engine_llm_shim.py -q`
Expected: the new and changed tests FAIL; note the count of tests that passed before your edit so you can compare.

- [ ] **Step 3: Implement**

- `port.py`: the three field changes above.
- `llm.py`: `ask` takes `provider` and `model` keyword-only and passes them to `CompletionRequest(...)`. Nothing else changes; `LAST_META` keeps its exact keys.
- `models.py`: `RouteContext.plan_pick`.
- `router.py`:
  - `Router.complete` builds `RouteContext(..., plan_pick=Pick(provider=req.provider, model=req.model, effort=req.effort))` only when `req.provider and req.model`.
  - `Router._plan`: at the end of the `if pinned is None:` block, when `pick is None and chosen is None` and `req.ctx.plan_pick` has a provider and `req.ctx.tag.purpose in PICK_PURPOSES`, set `pick = req.ctx.plan_pick`, `pinned = pick.provider` and remember it came from the plan. Return `Plan(..., pick_from_plan=True)` in that case. `_pick_for` returns the owner's pick for the agent, the run or the team; all three beat the plan pick. `ctx.pick` (a caller-resolved owner pick) also beats it.
  - `_with_pick_note`: when `plan.pick_from_plan`, the note starts `the plan's choice for {agent} ({provider}) could not run: {reason}; {answered_by} answered`.

- [ ] **Step 4: Run the tests and see them pass**

Run: `scripts/py -m pytest tests/engine/test_engine_port_contract.py tests/connectors tests/engine/test_engine_picks.py tests/engine/test_engine_llm_shim.py tests/contracts -q`
Expected: all pass (the whole `tests/connectors` and `tests/contracts` folders, because the request model is shared).

- [ ] **Step 5: Commit**

```bash
git add sutra_app/engine/port.py sutra_app/engine/llm.py sutra_app/connectors/models.py sutra_app/connectors/router.py tests/engine tests/connectors
git commit -m "feat(connectors): a call may carry the plan's pick; the router uses it when the owner made none"
```

---

### Task 3: The engine asks for `check`, stores the `how`, and builds on it

**Files:**
- Modify: `sutra_app/engine/j2.py`: `WF_FMT`; `_atoms_checked` (new `_check_problem`); `_register` (after `_place_wf`); `_wfs_state`; `J2Run.call` (the `_ask(...)` call that sets `effort="low" if json_reply else "high"`); `_run_checks`
- Modify: `sutra_app/engine/agents/j2/adaptation.md`
- Modify: `sutra_app/engine/VENDORED.md`, `tests/engine/test_engine_vendor.py`
- Modify: `docs/DECISIONS.md`, `docs/diagram/decisions.json`
- Modify: `scripts/record_api_shapes.py` (`ADDITIVE`)
- Re-record: `tests/engine/golden/prompts_*.json` and the fn goldens
- Test: `tests/engine/test_engine_how.py` (new)

**Interfaces:**
- Consumes: `model_choice.how`, `model_choice.check_problem`, `model_choice.pick` (Task 1); `llm.ask(..., provider=, model=)` (Task 2).
- Produces:
  - A registered workflow that has a `certainty` zone carries `how`: `{"check", "check_from", "model", "effort", "backup", "template", "skills", "reason"}`.
  - `check_fails: int` on a workflow, present once a check run of it failed.
  - `J2Run._check_signals(w) -> list` (verification types and expected-output kinds of all its atoms), `J2Run._check_problem(w) -> list`, `J2Run._how_pick(fn) -> Optional[dict]`.

- [ ] **Step 1: Write the failing tests** in `tests/engine/test_engine_how.py`

Use the rig of `tests/engine/test_engine_host.py` (`make_run_dir(user_text=BREW_LAB, settings={**QUIET, "J2_REALIZATION": "1"})` near its line 263, and the way that test runs the mock run to its end and reads `workflows.json`).

```python
KEYS = {"check", "check_from", "model", "effort", "backup", "template", "skills", "reason"}

def test_every_workflow_with_a_zone_states_its_how(...):
    wfs = <workflows.json of a finished mock run with J2_REALIZATION=1>
    zoned = [w for w in wfs if w.get("certainty")]
    assert zoned
    table = model_choice.load()["table"]
    for w in zoned:
        h = w["how"]
        box = table["decided" if w["certainty"] == "operate" else "open"][h["check"]]
        assert set(h) == KEYS and h["model"] == box["model"] and h["backup"] == box["backup"]
        assert h["template"] == "none" and h["skills"] == []

def test_a_run_without_realization_stores_no_how(...):
    wfs = <workflows.json of a finished mock run with J2_REALIZATION=0>
    assert wfs and all("how" not in w and "check_fails" not in w for w in wfs)

def test_check_problem_refuses_a_false_code_claim_and_accepts_the_rest():
    run = <a J2Run, built as test_engine_patches.py builds one>
    wf = lambda check, ver, exp=(): {"name": "x", "kind": "build", "check": check,
        "atoms": [{"verification": [{"type": t} for t in ver], "expected_output": [{"kind": k} for k in exp]}]}
    assert run._check_problem(wf("code", ["file-exists"]))          # a non-empty list of one message
    assert 'needs a test check' in run._check_problem(wf("code", ["file-exists"]))[0]
    assert run._check_problem(wf("code", ["test-passed"])) == []
    assert run._check_problem(wf("code", ["file-exists"], ["behavior"])) == []
    assert run._check_problem(wf("judge", [])) == [] and run._check_problem(wf(None, [])) == []

def test_the_agents_state_never_carries_how_or_check_fails():
    run.workflows = [{"id": "W-1", "how": {"model": "haiku"}, "check_fails": 1, "atoms": []}]
    for blind in (True, False):
        assert all("how" not in w and "check_fails" not in w for w in run._wfs_state(blind))

def test_a_builder_call_runs_on_the_how_and_other_calls_are_as_before(monkeypatch):
    # capture the keyword arguments J2Run.call hands to j2._ask
    run.workflows = [{"id": "W-1", "section": "W-1", "atoms": [],
                      "how": {"model": "haiku", "effort": "medium", "backup": "sonnet"}}]
    <call run.call("W-1", ...) with json_reply=True>   -> kw["effort"] == "medium", kw["provider"] == "claude", kw["model"] == "haiku"
    run.workflows[0]["check_fails"] = 2
    <call again>                                        -> kw["model"] == "sonnet"
    <call run.call("identity", ...) with json_reply=True>  -> kw["effort"] == "low" and "model" not in kw and "provider" not in kw
    <a workflow without "how", json_reply=False>        -> kw["effort"] == "high" and "model" not in kw

def test_a_failed_check_run_is_counted_on_the_workflow():
    <drive _run_checks once with a check that fails, as an existing test of _run_checks does>
    assert w["check_fails"] == 1      # and a passing run leaves the key absent
```

- [ ] **Step 2: Run them and see them fail**

Run: `scripts/py -m pytest tests/engine/test_engine_how.py -q`
Expected: FAIL (`KeyError: 'how'`, `AttributeError: _check_problem`).

- [ ] **Step 3: Implement in `j2.py`** (import `model_choice` with the file's package-relative import style, `from . import model_choice`)

- `WF_FMT`: insert, directly after the fragment `"completion_check": str, `, exactly:
  `"check": "code"|"judge" (code: a test that code runs decides pass or fail, so one of its atoms has a verification of type test-passed, named-test or behavior-steps, or an expected_output of kind test or behavior; judge: only Audit's judgment decides, or a wrong result is expensive to undo), "check_reason": str (one sentence), `
  Then `grep -n "WF_FMT" sutra_app/engine/j2.py sutra_app/engine/rehydrate.py` and confirm every `.replace(` on it still finds its fragment and `GRANT_FMT = WF_FMT[:-2]` still ends as before.
- `_check_signals(self, w)`: every `verification[].type` and `expected_output[].kind` of `w["atoms"]` (dict entries only).
- `_check_problem(self, w)`: `[m]` when `model_choice.check_problem(w.get("check"), self._check_signals(w))` returns a message `m`, else `[]`. In `_atoms_checked`, the `bad` expression becomes `self._kind_problem(w) + self._check_problem(w) + self._atom_problems(w, pool)`; nothing else in that function changes (a refused workflow gets the existing one retry, then is dropped).
- `_register`: inside `if self.real is not None:`, after `self._place_wf(wf, w, src)`:
  `how = model_choice.how(wf.get("certainty"), w.get("check"), w.get("check_reason"), self._check_signals(wf), self._general())`; store `wf["how"] = how` only when it is not `None`. Use `wf` for the signals (its atoms are the registered ones); if `wf["atoms"]` is not set yet at that point, move the two lines to just after it is.
- `_wfs_state`: both branches drop the keys `"how"` and `"check_fails"` from every workflow.
- `_how_pick(self, fn)`: `None` unless `is_wf_agent(fn)`, `self._wf(fn)` exists and has a `how`; else `model_choice.pick(w["how"], as_int(w.get("check_fails")))`.
- `J2Run.call`, at the `_ask(...)` call: `pick = self._how_pick(fn)`; `effort=pick["effort"] if pick else ("low" if json_reply else "high")`; add `provider=pick["provider"], model=pick["model"]` to the keyword arguments only when `pick`.
- `_run_checks`: where it returns the failed receipts, when that list is non-empty: `w["check_fails"] = as_int(w.get("check_fails")) + 1`.

- [ ] **Step 4: Edit `adaptation.md`**

In the `proposal:` yaml of "A valid proposal", after the `completion_check:` line add:

```yaml
  check: code | judge   # code: a test that code runs decides pass or fail; judge: only Audit's judgment decides
  check_reason: one sentence
```

After the "A valid proposal" section add:

```markdown
## Check: a test or a judge

Every workflow says how its result is checked. This and its certainty zone decide which model builds it.

- `code`: a test that code runs decides pass or fail. One of its atoms must then carry a test check (`test-passed`, `named-test` or `behavior-steps`, or an expected output of kind `test` or `behavior`). The validator refuses `code` without one.
- `judge`: only Audit's judgment decides, or a wrong result is expensive to undo because later workflows build on it.

Say `judge` when in doubt: a false `code` sends hard work to a weaker model.
```

- [ ] **Step 5: Run the new tests and see them pass**

Run: `scripts/py -m pytest tests/engine/test_engine_how.py tests/engine/test_model_choice.py -q`
Expected: all pass.

- [ ] **Step 6: Record the patch and the decision**

- `VENDORED.md`: add a row after P87 in "## Patches": `| P89 | (D551, prompt-changing per D249: Adaptation's reply format gains check and check_reason, and adaptation.md says what they mean) every workflow with a certainty zone states how it runs (model, effort, backup, template, skills, reason) from its zone and its check; the validator refuses check "code" without a test check; a builder call takes its model and effort from it, the backup after two failed check runs; neither how nor check_fails is put into an agent's state | <file:line ranges of every edit, in the row style of P85> |`. In "## Files", add `P89` to the patch lists of `j2.py` and `agents/j2/adaptation.md` and replace their vendored sha256 with `sha256sum` of the edited files.
- `tests/engine/test_engine_vendor.py`: append `"P89"` to the pinned id list (after `"P87"`), and add to `marks`: `"P89": ("j2.py", "def _how_pick")`.
- `docs/DECISIONS.md`: append `## D551 — Each workflow states how it runs; two questions pick its model and effort (P89; D249 applies)` with the lines `- Sources:` (the owner, 2026-12-07; the Pulse run where all 21 builds ran on one model at low effort), `- Decided:` (the two questions; the table with its values; Adaptation states check and code refuses a false code; the plan pick travels on the call and any owner pick beats it; the backup after two failed check runs; how and check_fails stay out of agents' state; template none and skills empty until later tasks), `- Prompt change (D249):` (WF_FMT and adaptation.md; the seven prompt goldens re-recorded), `- Why:`, `- Rejected:` (an effort rating by counting inputs; a free pick by Adaptation; reading check from the checks alone; writing choices.json from the engine), `- Known limits:` (only builders; Claude only; rework after an Audit finding starts on the first model again), `- Diagram: label "each workflow states how it runs (P89)", pill on band:DEPARTMENT RUNTIME.` Match the style of D549.
- `docs/diagram/decisions.json`: append `{"id": "D551", "label": "each workflow states how it runs (P89)", "anchor": "band:DEPARTMENT RUNTIME"}`.
- `scripts/record_api_shapes.py`: add a set `_HOW = {"workflows[].check_fails", "workflows[].how"} | {f"workflows[].how.{k}" for k in ("check", "check_from", "model", "effort", "backup", "template", "skills", "reason")}` and union it into the `"state"` and `"state_since"` entries of `ADDITIVE`.

- [ ] **Step 7: Re-record the goldens and run the engine tests**

Run:
```bash
scripts/py scripts/record_engine_golden.py --engine --out-dir tests/engine/golden
scripts/py scripts/record_fn_golden.py
scripts/py scripts/record_engine_golden.py --engine --out-dir tests/engine/golden --check
scripts/py -m pytest tests/engine tests/test_diagram_decisions.py tests/library -q
```
Expected: `--check` exits 0; pytest passes. `git diff --stat tests/engine/golden` shows only `prompts_*.json` and the fn goldens changed. If a test fails on an extra key path in a `/api/state` shape, the path is missing from `_HOW`.

- [ ] **Step 8: Commit**

```bash
git add sutra_app/engine docs/DECISIONS.md docs/diagram/decisions.json scripts/record_api_shapes.py tests/engine
git commit -m "D551 (P89): each workflow states how it runs; two questions pick its model and effort"
```

---

### Task 4: The team page shows what each part runs on

**Files:**
- Modify: `sutra_app/engine/j2_studio.py` (`record`)
- Modify: `sutra_app/engine/VENDORED.md` (P89 row: add the `j2_studio.py` ranges; "## Files": add P89 to `j2_studio.py` and update its sha256)
- Modify: `scripts/record_api_shapes.py` (`ADDITIVE["record_part"]`)
- Modify: `webui/src/api/teamRun.ts` (`PartHow`, `PartRecord`, `mapPartRecord`)
- Modify: `webui/src/screens/team/PartDrawer.tsx` (`PartBody`)
- Test: `tests/engine/test_engine_how.py`, `webui/src/__tests__/team-run-api.test.ts`, `webui/src/__tests__/team-made.test.tsx`

**Interfaces:**
- Consumes: a workflow's `how` (Task 3).
- Produces:
  - `j2_studio.record(...)` returns one more key, `"how"`: a list with one `{"workflow", "model", "effort", "template", "skills", "reason"}` per workflow of the part that has a `how`, in workflow order; `[]` when none has.
  - TypeScript: `export interface PartHow { workflow: string; model: string; effort: string; template: string; skills: string[]; reason: string }` and `PartRecord.how: PartHow[]`.

- [ ] **Step 1: Write the failing tests**

Python, in `tests/engine/test_engine_how.py`:

```python
def test_a_parts_record_lists_how_each_of_its_workflows_runs():
    snap = {"workflows": [{"id": "W-1", "section": "s", "status": "done", "atoms": [{"goal": "g"}],
                           "how": {"check": "code", "check_from": "adaptation", "model": "haiku", "effort": "low",
                                   "backup": "sonnet", "template": "none", "skills": [], "reason": "settings are given"}},
                          {"id": "W-2", "section": "s", "status": "done", "atoms": [{"goal": "g"}]}]}
    rec = <j2_studio.record(snap, docs, sec) for the part that holds W-1 and W-2, built as the file's existing record test builds its snapshot>
    assert rec["how"] == [{"workflow": "W-1", "model": "haiku", "effort": "low", "template": "none", "skills": [],
                           "reason": "settings are given"}]

def test_a_part_of_an_older_run_has_an_empty_how():
    <the same snapshot without any "how"> -> rec["how"] == []
```

TypeScript, in `webui/src/__tests__/team-run-api.test.ts`:

```ts
it('maps how each workflow of a part runs, and an older record to none', () => {
  const rec = mapPartRecord({ goal: 'g', how: [
    { workflow: 'W-1', model: 'haiku', effort: 'low', template: 'none', skills: [], reason: 'settings are given' },
    'junk', { workflow: 'W-2' } ] })
  expect(rec.how).toEqual([{ workflow: 'W-1', model: 'haiku', effort: 'low', template: 'none', skills: [], reason: 'settings are given' }])
  expect(mapPartRecord({ goal: 'g' }).how).toEqual([])
})
```

In `webui/src/__tests__/team-made.test.tsx`, with the file's existing way of opening a part drawer on a stubbed `/api/record`: a record with the `how` above shows the text `haiku · low`, `Template: none`, `Skills: none` and `settings are given` under a row titled `Runs on`; a record with `how: []` has no `Runs on` row.

- [ ] **Step 2: Run them and see them fail**

Run: `scripts/py -m pytest tests/engine/test_engine_how.py -q` and, in `webui/` (after `npm ci` the first time), `npx vitest run src/__tests__/team-run-api.test.ts src/__tests__/team-made.test.tsx`
Expected: the new tests FAIL.

- [ ] **Step 3: Implement**

- `j2_studio.record`: add `"how": [{"workflow": x.get("id"), **{k: x["how"].get(k) for k in ("model", "effort", "template", "skills", "reason")}} for x in wfs if isinstance(x.get("how"), dict)]` to the returned dict.
- `record_api_shapes.py`: `ADDITIVE["record_part"] = {"how"} | {f"how[].{k}" for k in ("workflow", "model", "effort", "template", "skills", "reason")}`.
- `teamRun.ts`: `mapPartRecord` keeps an entry only when `workflow` and `model` are non-empty strings; `skills` keeps strings only; a missing or non-list `how` gives `[]`.
- `PartDrawer.tsx` `PartBody`: after the "Method" row and only when `record.how.length > 0`, a `Row` titled `Runs on`; "Output" and "Check" become rows 4 and 5 in that case (they keep 3 and 4 when the row is absent). Per entry: a `team-mono` line `{model} · {effort}` (prefixed `{workflow}: ` when the part has more than one entry), a line `Template: {template}`, a line `Skills: {skills.join(', ') || 'none'}`, and the reason through `plain(...)` in a `<p>`. Use the classes the drawer already has; take any new spacing from `styles/tokens.css`.
- `VENDORED.md`: the P89 additions named under Files.

- [ ] **Step 4: Run the tests and the UI gates**

Run: `scripts/py -m pytest tests/engine -q`; in `webui/`: `npx tsc --noEmit && npx vitest run && npm run build`
Expected: all pass (the vitest run includes `ui-stack-rules`, `no-sample-data.guard`, `no-default-open.guard`).

- [ ] **Step 5: Commit**

```bash
git add sutra_app/engine/j2_studio.py sutra_app/engine/VENDORED.md scripts/record_api_shapes.py tests/engine webui/src
git commit -m "feat(webui): a part's drawer shows what it runs on: model, effort, template, skills, reason (D551)"
```

---

### Task 5: Gate, beta, push

**Files:** none new.

- [ ] **Step 1: Take in `origin/main`**

Run: `git fetch origin && git merge origin/main`. If `origin/main` now holds D551 or P89, renumber ours to the next free ones in every file of Task 3 Step 6 before going on. Resolve conflicts in `j2.py`, `VENDORED.md` and `test_engine_vendor.py` by keeping both sides; re-run Task 3 Step 7 if `j2.py` or `adaptation.md` changed.

- [ ] **Step 2: Run the whole gate in the foreground**

Run: `scripts/gate.sh` (about 15 minutes)
Expected: every Python and desktop test passes. Report any failure with its output; do not push on red.

- [ ] **Step 3: Install the beta from this worktree**

Run: `scripts/py scripts/install_app.py beta`
Expected: it installs and opens Sutra Pro Beta. Exit status 3 means the app is busy: wait, never `--force`. Report the version and commit it prints.

- [ ] **Step 4: Push the branch and wait for CI**

Run: `git push origin feat/workflow-how` (with `env -u GITHUB_TOKEN -u GH_TOKEN` if the push is refused while one is set). Wait for `sutra-pro-ci` to go green on the pushed commit.

- [ ] **Step 5: Land on `main`**

Run: `git push origin feat/workflow-how:main` (a fast-forward, as AGENTS.md step 4 says). Do not release.
