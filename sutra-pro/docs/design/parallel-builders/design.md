# Parallel builders: a workflow graph and a wave scheduler in the engine

Status: proposed, 2026-12-10. Design only; nothing is built. Approach A of three was chosen by the owner on 2026-12-10 (section 5).
Decision numbers (`D...`) and patch numbers (`P...`) are taken when the work is built, after a fetch (the last ones seen were D585 and P98).

## 1. Intent

Today the engine builds one workflow at a time. Coordination already names every workflow that is ready (`ready_now`). The engine
hands only the first ready workflow of Coordination's `order` to Priority and posts "The engine runs one at a time"
(`_turn_coordination` in `sutra_app/engine/j2.py`).

This design makes two changes:

1. **A graph per run.** Every workflow is a node. Its relations to the other workflows are edges that code derives, validates and saves.
2. **Waves.** When two or more ready workflows do not write the same files, their builders run at the same time.

Why: a build is mostly waiting for builders. The owner wants that wait shorter, and wants the relations between workflows to be
stated data, not something read out of a prompt.

## 2. What a real run says

The Pulse agent run of 7 December (`j2-20261207-225337-c04e`, team `pulse-fresh`, 16 builders finished) was replayed on its own
`workflows.json` and `timing.json`. Nothing was run again; the numbers are a simulation.

| Measure | One at a time (measured) | Waves, cap 3 | Waves, cap 2 | No cap |
|---|---|---|---|---|
| Builder time | 49.9 min | 38.6 min | 39.5 min | 37.4 min |
| Coordination turns | 16 | 11 | 12 | 11 |
| Speed-up | 1.00 | 1.29 | 1.26 | 1.33 |

Three facts follow, and the design is built on them:

- **The gain is real and modest.** The longest dependency chain is 37.4 minutes, so no number of builders beats 1.33 on this graph.
- **Two builders give nearly all of it.** Cap 2 reaches 1.26 of a possible 1.33.
- **The graph is close to a chain** because Adaptation declares dependencies like a sequential plan. A wider graph is the larger gain.
  It is a change to Adaptation's planning and is not part of this design (section 13).

Industry evidence points the same way: a ready rule of "all upstream nodes succeeded", a small cap, exclusive write ownership, and a
check after the join are common to LangGraph, Airflow, Claude Code and Cursor. Published results also warn that parallel writers
lose work when ownership is loose (CooperBench: about 30% lower success for agents working together), so this design keeps ownership strict.

## 3. Goals, non-goals, anti-goals

**Goals**

1. `graph.json` in every run folder: nodes, typed edges, levels, written by code.
2. Two or more builders of one wave run at the same time, up to a cap, on the tools path.
3. With the flag off, every prompt and every chat line is identical to today. The only additions are the file `graph.json` and one
   field in the run report (phase 0). With the flag on, a wave of one takes today's code path; the only prompt that differs is Coordination's.
4. One builder's failure never cancels a sibling.
5. Every changed file is attributed to exactly one builder, or the run says that it could not.

**Non-goals**

- Changing how Adaptation plans or how many dependencies it declares.
- The path of builders without tools (one page or document assembled from the sections of their replies) and the artifact path.
  Both stay one at a time. The style-guide rule that lives on that path is removed as separate work (section 13).
- Git worktrees or a merge step (D261 already rejected them for nodes, for the same reason).
- A pool where a new builder starts the moment another ends.
- Running two teams or two projects together: that is `SUTRA_NODES_V1` and is unchanged.

**Anti-goals** (a build that does these has failed, even if it is faster)

- A builder's work is overwritten and nothing in the run says so.
- A parallel run ends "Done:" with an audit that the same run one at a time would have failed.
- Coordination starts to change scope, budgets or workflow steps.

## 4. Constraints

| Constraint | Consequence |
|---|---|
| `j2.py` is vendored; every change is a numbered patch placed by anchor text (`VENDORED.md`, D13) | New logic lives in a new Sutra-owned module; `j2.py` gets a few small patches |
| The engine is one turn machine: `self.turn`, `self.handoff`, `self.write_lock`, `self.atom`, `self.thinking`, `self.wrote` are single values | Only the model call runs in a worker thread; every write to engine state stays on the engine thread |
| `llm.LAST_META` is one module-level dict ("one model call at a time per process") | It must become per call before two calls can overlap |
| `_tool_record` compares the whole run folder before and after a call and counts every change in the output folder as that builder's | Attribution needs a new rule for a shared folder (section 8) |
| After each tools call the engine deletes `.claude` in the output folder (P34) | Deleting it while a sibling's CLI runs there would break the sibling; the delete moves to the end of a round |
| Prompts are golden-tested (`test_engine_prompts`); a prompt change needs a recorded patch (D249) | Prompt text changes only with the flag on: Coordination's on every turn, a builder's only in a wave of two or more |
| The mock builder (`_mock_tools`) runs inside the model call, reads engine state, writes the same main file for every builder, and fills no tool record | In mock mode a wave's calls run one after another on the engine thread. Overlap is tested with a scripted port (section 11) |
| The branch `j2-identity-first` is changing the plan, Identity and Adaptation parts of `j2.py` | This work stays in the build path (the functions of section 10) and lands after or rebases on that branch |

## 5. Approaches

| | Approach | For | Against |
|---|---|---|---|
| **A (chosen)** | A wave scheduler inside the engine: code builds the graph, launches the wave, waits for all, then Coordination takes one turn | Fits the turn machine; the chat keeps a fixed order; small patch | A slow builder holds its wave |
| B | Each workflow becomes an orchestrator node and reuses the Conductor and its leases | Reuses built safety code | Couples the vendored engine to the host; every builder becomes a full process and task row; `SUTRA_NODES_V1` is off by default |
| C | A git worktree per builder and a merge step | Strongest isolation | Needs a merge policy and a git repository in every output folder; rejected in D261 |

The owner chose A. Inside A, one further choice is mine: **parallel calls, serial bookkeeping**. Worker threads do nothing but the
blocking model call. Reading the folder, logging, publishing, checks, chat and status changes all stay on the engine thread, in a fixed
order. This removes almost every thread-safety question from a 16,000-line file.

## 6. The graph

Code builds the graph; no model draws it. It is rebuilt at every Coordination turn and saved as `graph.json` (schema `graph/1`).

**Node** (one per workflow of the run, including done and failed ones)

| Field | Source |
|---|---|
| `id`, `name`, `status`, `stage`, `kind`, `cost` | the workflow row, as stored |
| `writes` | its `outputs`, normalised: lower case, `/` for `\`, relative to the output folder (the rule of D328) |
| `level` | longest chain of `needs` edges below it; level 0 needs nothing |
| `wave`, `round`, `started`, `ended` | set when it runs |
| `unknown_dependencies` | dependencies that name no workflow of this run (they never block, as today) |

**Edges**

| Type | Direction | From | Effect |
|---|---|---|---|
| `needs` | A before B | B's `dependencies`, resolved by id, name or proposal id exactly as `_schedule_rows` does | B waits until A is done. A failed A never blocks (P94) |
| `conflict` | none | Code: two nodes whose `writes` overlap (same path, or one is a folder that contains the other) | The two never share a wave. It delays; it never cancels (the rule of D259) |
| `revises` | fix to original | the stored `revises` and `fixes` fields | Shown only; the order comes from `needs` and `conflict` |

**Rules that code enforces**

1. A workflow with no `outputs` writes the whole folder, so it conflicts with every node and runs alone.
2. A workflow that makes a real run or a send runs alone.
3. A cycle of `needs` edges is named in full in `graph.json` (`cycles`). With the flag on it is also reported as a hold problem for
   Adaptation. With the flag off nothing is posted, so no prompt changes. Today a cycle only shows as "everything waits".

`map.json` (the Map of a run) is a different thing: it draws artifacts and hand-offs for the owner. `graph.json` holds the scheduling
relations. They stay two files; the Map may draw the graph's edges later (section 12).

## 7. The scheduler

```
Coordination turn
  code: build graph, ready set R = needs done, not held
  model: order, ready_now, holds            (as today)
  code: candidates = ready_now ∩ R, in Coordination's order
        wave = greedy pick: skip a node that conflicts with one already picked, stop at the cap
  wave of 1  ->  Priority envelope -> the workflow's turn        (today's path, unchanged)
  wave of 2+ ->  wave turn
                   envelopes (code) -> round 1 calls together -> settle in order
                   -> round 2 for failed checks -> ... -> join check -> back to Coordination
```

- **Who decides.** Code decides what *may* run together (edges). Coordination decides what *does* (it can leave a workflow out or hold it;
  it cannot add one that code refused). This keeps its role and its veto over collisions that paths cannot show.
- **Cap.** `J2_PARALLEL_BUILDERS`: unset or 1 is off, 2 to 4 is the cap, a larger value is treated as 4. The recommended first setting is 2
  (section 2). The row goes in `docs/ENVIRONMENT.md`.
- **Coordination's prompt.** It is sent before the wave is known, so it changes whenever the flag is on: the role file's "Code runs them
  one at a time" and the task's "Code runs one workflow at a time" are replaced by "Code runs the ready workflows you name together, up to N".
- **Envelopes.** Before launch, code runs Priority's numeric envelope check for each candidate, in order, and charges each one that passes.
  A candidate over a limit leaves the wave and stays `registered`. On Coordination's next turn code offers it alone, first, down today's
  single path, where Priority's model is asked as today. If its removal leaves one member, that member runs down today's single path.
- **Rounds.** A round launches one model call for every wave member that still needs an attempt, then waits for all of them. A member
  whose checks fail gets its next attempt in the next round, up to `MAX_CHECK_ATTEMPTS`, exactly as today.
- **A wave of one** goes down today's path with no new code on it.

## 8. Writes and attribution

Builders of a wave share the output folder. Ownership is by declared scope, checked after each round.

**Before the round**, the engine thread records the folder's file states once.

**During the round**, each builder's task gains one paragraph, only in a wave of two or more:

> Other builders are working in this folder right now: W-6 writes slack_client.py. Write only gmail_client.py. Do not create, change or
> delete any other builder's file. Do not run a command that rewrites files across the folder. Run only your own test file.

**After the round**, with no builder running, code attributes every changed path. A member "wrote" a path when one of its file-writing
tool calls (Write, Edit and the like) names exactly that path, normalised as `writes` are. A read, a search or the text of a shell
command never counts. The rows are tried from the top; the first that matches wins.

| # | The changed path is | Then |
|---|---|---|
| 1 | outside the output folder | today's `outside_write` fault, for the member that wrote it; for every member of the round if none did |
| 2 | in member B's `writes`, and member A wrote it | `sibling_write`: A's attempt fails with that evidence; B's own checks decide B |
| 3 | in exactly one member's `writes` | that member's file |
| 4 | in no member's `writes`, and exactly one member wrote it | that member's file (a helper file, allowed as today) |
| 5 | in no member's `writes`, and two members wrote it | `shared_write`: recorded and warned; the join check decides |
| 6 | in no member's `writes`, and no member wrote it | `unowned`: recorded and warned, attributed to the wave |

- **What a `sibling_write` costs.** The attempt fails and the member gets its next attempt, as after a failed check. It is not the end
  of the workflow, unlike `outside_write`.
- **Running alone.** After a `sibling_write`, a `shared_write` or a provider's refusal for load, a member's remaining attempts run in
  rounds of one, at the end of the same wave turn, after the other members have finished their rounds.
- **A fault of the whole round.** A `requirements.txt` that cannot be installed is the evidence of the members that wrote it; they skip
  their checks, and the other members' checks run on the environment as it was. If no member wrote it, every member gets the evidence.
  A folder over the file or byte limit is the fault of the members whose files grew it in that round.

Known limits:

- A shell command of builder A that rewrites builder B's file leaves no file-writing tool call, so row 3 gives the file to B. B's checks
  and the join check are the only net. Narrowing each builder's tools to its scope closes this (section 13).
- Two builders that both append to an undeclared shared file (`requirements.txt` is the likely one) can lose a line. Row 5 makes it
  visible, and the install and the join check catch a missing package. A workflow that declares the file in `outputs` gets a conflict
  edge and never shares a wave.

## 9. The wave turn, step by step

All steps run on the engine thread except 3.

1. **Prepare.** For each member in Coordination's order: status `running`, build the brief and the prompt (`self.context`, system prompt),
   take the next call number. Every member sees the chat and the folder as they were when the wave started. A member served by
   `_reuse_folder` makes no call in round 1.
2. **Launch.** Submit one call per member to a thread pool, spaced by `call_delay()`. Fire `turn_started` for each.
3. **Call (worker).** Run the model call inside a copy of the context with the member's own tag
   (`llm.tagged(function=<id>, ...)`). The worker keeps today's timeout rule (stopped, retried once). It returns the raw reply or the
   exception, the call's meta, the seconds, and the notes it would have posted. It posts nothing and changes no engine state.
4. **Barrier.** Wait for every call of the round.
5. **Record.** Delete `.claude` once. Compare the folder with the state from before the round and attribute changes (section 8).
6. **Publish** one new version of the output for the round, before any check, as today (`_publish_out`, then `_run_checks`). Every member
   settled in that round carries that version number. Install the environment once if `requirements.txt` changed.
7. **Settle,** one member at a time, in Coordination's order: post the worker's notes, log the call, raise faults, run the member's
   checks on the published version. Failed checks give the member its evidence for the next round.
8. **Next round** for members with failed checks and attempts left, then the rounds of one (section 8).
9. **Join check.** Re-run the checks of every member that passed in an earlier round than the last. A regression is posted with the
   members that wrote in later rounds and goes to Adaptation as a failed check.
10. **Report.** Each member posts its own message to Coordination, in order, as today. One system note states the wave: members, rounds,
    seconds, and the seconds saved against the sum. One line is appended to `waves.jsonl`.
11. **Hand on.** Failures queue. Code hands the first to Adaptation (`atom_failed`, as today) and the next ones on Coordination's following
    turns. With no failure the turn goes to Coordination.

**Failure rules**

| Event | Result |
|---|---|
| One member fails | Siblings finish. Workflows that name it follow today's rule unchanged: a failed dependency never blocks (P94), and a member whose checks failed on every attempt ends `done` and goes to Adaptation |
| In mock mode | The wave's calls run one after another on the engine thread; everything else is the same |
| The budget is reached in one call | No new call starts. Calls in flight end. Finished members are settled, then the stop is raised as today (P51) |
| The owner stops the run | Every call in flight is stopped the way one call is stopped today |
| The same build failure twice in a row (P28) | Counted in settle order; two siblings failing the same way stop the cycle |
| A provider refuses a call for load | That member's next attempt runs alone |
| The process dies mid-wave | On rehydrate each member that was `running` is treated as one running workflow is treated today |

## 10. Changes by file

| Where | Change | Kind |
|---|---|---|
| `sutra_app/engine/waves.py` (new, Sutra's own) | Pure functions: build graph, levels, cycle, conflict edges, pick wave, attribute changes. No engine import | new module |
| `sutra_app/engine/llm.py` (Sutra's own) | Call meta becomes per call: a context-held dict behind `LAST_META`, so two threads never share it | edit |
| `sutra_app/engine/run_budget.py` (Sutra's own) | The charge of `RunBudget` and `CallGate` is safe from two threads | edit, after a check |
| `j2.py`, `call` | Split into prepare, ask and settle. `call` runs the three in order and behaves as today | patch |
| `j2.py`, `_tool_record`, `_log_call`, `_count_usd` | Take the call's own meta, call number and atom as arguments; the `.claude` delete moves out of `_tool_record` in a wave | patch |
| `j2.py`, `_run_tools` | Split into prepare and settle around the call, so a wave can run them apart | patch |
| `j2.py`, `_priority_envelope` | The numeric check and the charge become a function the wave turn can call per candidate; the turn itself behaves as today | patch |
| `j2.py`, `_budget_stop` | Names every member in flight, not one workflow | patch |
| `j2.py`, `_turn_coordination` | Save the graph; with the flag on, the prompt of section 7, and a wave of two or more is handed to the wave turn | patch (prompt) |
| `j2.py`, `_dispatch_turn` and a new `_turn_wave` | Route and run the wave turn | patch |
| `j2.py`, snapshot | Add `running` (list of ids) and `wave`; keep `write_lock` and `thinking` as the first member so old readers work | patch |
| `agents/j2/coordination.md` | Step 4's "Code runs them one at a time" is replaced when the flag is on (section 7) | patch (prompt) |
| `engine/host/publisher.py`, `engine/host/loop.py` | Show several running builders; accept overlapping `turn_started` and `turn_finished` | edit, after a check |
| `docs/schemas/` | `graph.v1.json` | new |
| `docs/ENVIRONMENT.md`, `docs/DECISIONS.md`, `docs/diagram/decisions.json`, `VENDORED.md` | The flag row, the decisions, the patches | docs |

## 11. Tests

One test per rule (PROTO-000). None spends model quota. Tests of the wave turn's bookkeeping run in mock mode. Tests that need two
calls to overlap, or a tool record, use a scripted port (`llm.ScriptedPort`) that writes each member's own file and returns its tool
calls. Attribution is tested on the pure function with made-up tool calls.

| # | Test | Proves |
|---|---|---|
| 1 | Prompt goldens with the flag off; the run folder gains only `graph.json` | Goal 3 |
| 2 | Flag on, every wave of one: chat and `workflows.json` equal the flag-off run, and `calls.jsonl` differs only in Coordination's prompt | Goal 3 |
| 3 | `waves.py` unit tests: ready set, conflict by same path, by folder containment, by case and separator; no outputs runs alone; cap; cycle named | Section 6, 7 |
| 4 | Replay fixture shaped like the 7 December run (names replaced): 11 waves at cap 3, 12 at cap 2 | Section 2 |
| 5 | Two members with a scripted port that delays: B's call starts before A's ends; chat order equals Coordination's order on every run | Goals 2, order |
| 6 | Attribution: each row of the table in section 8, including `sibling_write` failing only the offender | Goal 5 |
| 7 | One member fails, its sibling ends done, a workflow that names the failed one is scheduled as today, and the failure reaches Adaptation | Goal 4 |
| 8 | Budget reached mid-wave: finished member settled, stop raised once | Section 9 |
| 9 | Timeout in a worker: retried once, notes posted at settle, nothing posted from the thread | Section 9 |
| 10 | Join check: a round-2 write breaks a round-1 member's check and is reported | Section 9 |
| 11 | Two threads calling `llm.ask`: each reads its own meta | Section 4 |
| 12 | `.claude` is deleted once per round, never during a call | Section 4 |

## 12. Rollout

| Phase | What ships | Risk |
|---|---|---|
| 0 | `waves.py`, `graph.json` and one field in the run report: how many waves the run had and about how many minutes waves would have saved. On with no flag. No parallel call, no new chat line, no prompt change | none: read-only |
| 1 | The wave turn on the tools path behind `J2_PARALLEL_BUILDERS`, off by default; the owner sets 2 in the beta | contained by the flag |
| 2 | The live view lists running builders; the workflow graph (React, Three.js, as `AGENTS.md` requires) draws `needs` and `conflict` edges and the waves | UI only |

Phase 0 measures the width of every real graph before any thread exists. If most runs are chains, the owner sees it in the report
and can stop at phase 0.

**Done when (phase 1):** tests 1 to 12 pass; in five beta runs at cap 2 every changed path falls in rows 3 or 4 of the attribution
table or is reported, no audit is worse than the same brief one at a time, and builder time is lower on any run whose graph has a
wave of two or more.

## 13. Left out, on purpose

- **A wider graph.** Adaptation could declare a contract first and make modules depend only on it. On the 7 December run that might
  reach about 1.6 (an estimate; nobody checked which dependencies are truly needed). It needs its own design.
- **The style-guide rule** (owner's direction, 2026-12-10: remove it). It is separate work with its own short design, because it
  changes prompts and goldens that waves do not touch. What the code says today:
  - It is a website rule in code: the first page builder to run also writes the style guide, code turns it into CSS variables and
    the classes `j2-btn` and `j2-card`, inserts it as a section named `style`, and every later builder is told to follow it.
  - It runs only when builders have no tools: a provider without tools (Codex), `J2_AGENT_TOOLS=0`, and mock runs, which
    most tests and the prompt goldens are. With Claude, every type, a website too, gets `builder_tools` and builds on the tools path,
    where no style-guide rule exists.
  - So waves never meet it. On the tools path a shared look is already an ordinary workflow that Adaptation plans and that other
    workflows name in `dependencies`: a `needs` edge in the graph, with no rule in code.
  - The removal makes the path without tools work the same way: delete the "first builder" rule, the `style` section, the
    `STYLE GUIDE` text in builder and Audit prompts, `style.json`, and the places that skip a section named `style`. `j2.py` mentions
    style about 100 times and the engine about 220 times in 28 files; some of those are plain CSS handling and stay.
  - After it, no hidden edge is left on that path, and it can join waves in a later step.
- **A pool** in place of the barrier. It would save about one minute on the replayed run and costs the fixed chat order.
- **A fence.** Narrowing each builder's edit tools to its scope (built for nodes) would stop a `sibling_write` before it happens.

## 14. Left to the builder

1. How `LAST_META` becomes per call (a context variable is the suggestion) while every existing reader keeps working.
2. The exact predicate for "makes a real run or a send" (rule 2 of section 6).
3. Whether Adaptation's `atom_failed` path always returns to Coordination, which the failure queue relies on.
4. Whether the host's live view and the React app assume one turn at a time, and the smallest change if they do.
5. Whether the engine's model port (`connectors/engine_port.py`) is safe to call from two threads; a lock around what is not.
6. What stops a running call when the owner stops a run, so the wave can stop each of its calls the same way.
