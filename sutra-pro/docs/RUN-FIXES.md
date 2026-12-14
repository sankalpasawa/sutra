# Run fixes: what real runs broke, why, and what we changed

One row per engine fix that a real run exposed. Read this before the next fix, to connect it with the earlier ones. The full
decision for each row is in `docs/DECISIONS.md`. Runs are under `~/.sutra-pro-beta/departments/<team>/runs/<run id>`.

## The rule every fix follows

Sutra is general purpose: a run should be able to do anything Claude can do. So a fix removes the obstacle in the engine.
It never adds a restriction on what a run may build, and it never hard-codes one project, such as Pulse. If a run fails
because the engine blocks normal work (a sandbox rule, a missing permission, a check that cannot pass), the engine is
wrong, not the build. A fix opens only what the work needs. For example, D637 lets a test serve on this computer, but the
internet stays closed.

## How to add a row

Add a row when a fix merges, with the run that showed the problem, what the Requester saw, the cause, the fix and its
decision, and the lesson: what pattern to look for next time.

## Fixes

| Date | Run (team) | What broke | Cause | Fix (decision, patch, PR) | Lesson |
|---|---|---|---|---|---|
| 2026-12-14 | j2-20261211-093718-c583 (slack-pulse-15); also pulse-slack-12, pulse-slack-8, pulse-main-prompt3, mailtoslack | Every package install failed (`exit 126`, `bin/python: Operation not permitted`), so no test ran, and the budget went on rework | A venv's `bin/python` links through uv's `cpython-3.11-...` folder. The sandbox let it read only the real `cpython-3.11.17-...` folder, not the link on the way | The sandbox may read every link on the way to the env's python (`runenv.link_chain`). D636, PR #427 | A sandbox that allows a real path must also allow the links to it. Look for `Operation not permitted` on a python or tool path |
| 2026-12-14 | same run | After the failed install, every test was "not rerun", even standard-library ones, so Audit had no evidence | One failed install blocked every test of the folder | A test whose imports all resolve in the form's python is rerun anyway. D636, P159, PR #427 | One failure should not hide all the evidence. Ask what can still run |
| 2026-12-14 | j2-20261214-044915-c99f (slack-pulse-15) | The Slack, Gmail and Google sign-in tests failed all 3 attempts and were escalated as BUILD_WRONG, though they pass outside the sandbox | The tests start a stand-in server on 127.0.0.1, and the rerun sandbox refused `socket.bind` | A test rerun may open a server on this computer (`allowLocalBinding`). The internet stays closed. D637, P160 | When a test passes outside the sandbox and fails inside it, the sandbox is wrong. Rerun the test on a copy, both ways, before blaming the build |
| 2026-12-14 | j2-20261211-093718-c583 and j2-20261214-044915-c99f (slack-pulse-15) | The 8,289-character Pulse brief reached both runs as 7,999 characters. The key and token rules and the hosts the real run may reach were lost | The org chat's box had `maxLength={8000}`, which cut the paste silently. The server capped messages and first requests at 8,000 too | One cap for messages and briefs, the store's 200,000, and no box cuts: over the cap, it says so and sends nothing. D638 | Compare what the Requester sent (the `tasks` row in `db.sqlite3`) with what the run got (`task.json`). A limit on input must refuse in words, never cut |

Earlier fixes from Pulse runs, by their decisions in `docs/DECISIONS.md`:

| Decision | What it changed |
|---|---|
| D629 | Three builders at a time by default (P150 amended) |
| D630 | A workflow can be built after the real run, from its output (P153, SUT-76) |
| D631 | A newer real run that checks the same items retires the older one (P154, SUT-81) |
| D632 | A builder's "blocked" is a failed attempt while attempts are left; builders are told the computer's Pythons (P155, SUT-77) |
| D633 | The validator fixes form fields itself, holds what depends on a refused row, and names every fault of a real run at once (P156, SUT-80) |
| D634 | A dollar raise approved in a project's step raises the project's own dollars (P157, SUT-79) |
| D635 | The dollar question reads a bare number as dollars and says the raise back (P158, SUT-82) |

## Seen, not fixed yet

| Seen in | What | Note |
|---|---|---|
| j2-20261211-093718-c583, j2-20261214-044915-c99f | `run.stderr.log` has `record_warning` lines: `conflicts.json` allows at most 20 list items (the runs had 22 workflows); `goal.json` `site.facts.N` are not strings; `realization.json` has an extra `held_by_compare` field | The files are saved as written, so the run goes on. But the schemas are narrower than what runs produce: a fixed limit of 20 is the kind of cap the rule above rules out |
| j2-20261211-093718-c583 | The plan judge passed 3 workflows while naming a gap in each (`build_gmail_reader`, `build_thread_classifier`, `build_review_view`) | Planning gaps, not engine faults |
| j2-20261214-044915-c99f | In the sandbox, a bare `python3` resolved to the system Python 3.9, not the 3.11 the engine uses | Watch for version-specific failures in reruns |
| j2-20261214-044915-c99f | `scripts/py scripts/install_app.py beta` quit the running beta and stopped the run at 06:00:55 UTC ("standard input closed: stopping"), although it should refuse while a run is in progress | Until it is fixed, check that no run is going before installing a beta |

## Pulse readiness: open problems (2026-12-14)

What stops Sutra from building a working, live Pulse when a plain Claude Code session could. The list comes from four read-only reviews (34 Pulse run folders, about $630 of runs; the engine's hard-coding; the real-run path; builder rights against a plain session), and every claim was checked in code before it was listed. Line numbers are `sutra_app/` at main `606b45ac4`. Work happens on the branch `fix/pulse-readiness`, and nothing merges until a run sends a live digest.

Facts that frame the list:
- Live Gmail and Slack already work through the sandbox: pulse-main-prompt2 `j2-20261201-061907-2f03` sent a real Slack message ("Send status: sent") with both key files and the three hosts. What fails is reaching the real run, and recovering when it fails.
- In run `j2-20261214-061735-8948`, 24% of the $36.38 went to building. The other 76% went to negotiation (33%), judging (20%), planning (14%) and Audit (10%). The first code was written 32 minutes in.
- The two Pulse runs that ended "Done ... workable" (pulse-slack-test `bee5`, pulse-slack `e63d`) met small charters: a Slack-only script, and a mail digest on made-up data sent to the wrong person.

Impact: H = blocks a live Pulse, M = wastes budget or misleads, L = minor. Effort: S = hours, M = a day, L = days.

| # | Problem | Evidence | Cause (file:line) | Hard-coded | Fix direction (general, never Pulse-only) | Impact | Effort |
|---|---|---|---|---|---|---|---|
| R-1 | Builders can't run anything. Each step gets only Read, Write, Edit, Glob and Grep: no shell, no web. Yet the builder prompt says "run the test; a test you didn't run has not passed" | 8948: all 18 builder calls offered those 5 tools; W-8, W-10, W-13 and W-15 tried Bash and were denied. slack-14 W-21: "No shell is available" | `orchestrator/builder_rights.py:37` returns the same list for every step ("a shell never in version 1"); `connectors/router.py:901-903`; `engine/templates/agent/builder.md` | Yes | Give a step Bash and pip inside the srt sandbox that already fences test reruns (its folder writable, the run's env python), and read the step's rights instead of ignoring them | H | M |
| R-2 | The real run's folder can't be right. It must already exist, be written word for word in the brief, and not be the run folder, where Pulse is built. Nothing tells the planner the work folder, so it guesses. This is known issue 2 | 8948: `.../Slack_Pulse_16/pulse_app is not an existing folder` (the empty work folder `Slack_Pulse_16` would have passed). The same refusal in 3649, slack-4, slack-8; `~/keys`, `~/Library/LaunchAgents` and the product folder refused as "not named" | `engine/j2.py:1075-1123` (`real_run_problems`), `1721-1729` (`work_folder_holds`; `J2_WORK_FOLDER` is never put in a prompt) | Partly | Tell the planner the work folder. Let code create a missing folder inside it. Accept the work folder without it being named | H | S |
| R-3 | The real run comes last, and only when everything else passes. One unrelated failing item (the plist, the review view) means it never runs. At the limit, no option says "run the real run now"; a held part gets a one-option question | slack-8, slack-11 to slack-14: real-data holds, the user stopped. 8948 ended with no real run | `j2.py:9152` (`_real_run_next` only when nothing is held), `8657-8667` (limit options), `12827-12829` (one option) | Yes | Run a workflow's real run once its own checks pass. Add "run the real run now" to the limit question | H | M |
| R-4 | A real run that starts and fails is final: no fix round, no retry | pulse `b13e` (IncompleteRead), pulse-test `8be2` (PermissionError), 2f03 (1 of 5 mailboxes) all ended "Done with open items" with budget left | `j2.py:7484` (`_ran_real_run`, once per workflow), `7547`, `8879-8915` | Yes | Send a failed real run back to Adaptation as a build failure, with a retry; ask the Requester only at the limit | H | M |
| R-5 | The app's secret guard ends a step after 3 prompts hold a secret-shaped string, even a fake one the plan itself wrote. This is known issue 4 | 8948 ended at 13:22:45: W-17's plan quoted a fake `xoxb-000…` test token; the real token appears nowhere | `orchestrator/budgets.py:20` (`SCRUB_LIMIT = 3`), `connectors/egress.py:42`, `orchestrator/conductor.py:1004-1017` | Yes | Do not count a match that already appears in the brief or the plan, or that is plainly made up. Keep the stop for a real secret | H | S |
| R-6 | The real run and the dry run share the 600 s AI-call timeout. A first read of 30 days of 5 mailboxes does not fit | 2f03: 487 s, 3 mailboxes "time limit reached". slack-4: dry run stopped at 1800 s | `j2.py:903-906` (`builder_timeout`), used at `7547`, `7798` | Yes | Give the real run its own limit (a plan field or a setting) | H | S |
| R-7 | Tests run in the build folder, where writing beside the script works. The real run makes that folder read-only, so the same code fails live. The dry-run copy breaks absolute paths the same way | pulse-test `8be2`: PermissionError on `pulse_app/digest.md`. slack-4 W-22, W-30 | `j2.py:1253`, `1262` (`allowWrite: [folder]`), `933` | No (design) | Rerun tests with the build folder read-only and the cwd elsewhere, so the fault shows at test time | M | S |
| R-8 | The judge disagrees with itself, and the lower score wins. A wiring gap code could fix (`inputs_from`) blocks whole chains. This is known issue 1 | 8948: `build_email_tracker` 0.85 then 0.60 held 10 workflows; `build_settings_learning` 0.70 held 6. bee5 0.75, 0.95, 0.75, 0.95 over 3 of 4 cycles. 27 rejections "weakest: inputs" | `engine/j2_realization.py:26-27`, `430-432`; `j2.py:9991-9998` | Partly (a 0.80 gate, the lower of 2 looks) | Code adds a missing `inputs_from` itself. A held workflow does not hold the parts that only read its files. Judge again only on a real gap | H | M |
| R-9 | A validator refusal is sent to @Coordination, which cannot change a proposal, so nobody fixes it until the next Audit. Part of known issue 2 | 8948 12:59:57: `build_runner` refused; no resubmission for 15 minutes, then Audit | `j2.py` validator register path (`_register`) | No (a routing bug) | Send a refusal to the agent that proposed the row | M | S |
| R-10 | Coordination costs 3 times what building costs. Each output is its own workflow with its own proposal, judging, grant and coordination. Most of known issue 3 | 8948: $8.60 building, $27.78 the rest; 25 to 45 minutes before the first workflow in full-brief runs | `j2.py:9936-9946` (one output per workflow), `98` (`MAX_ATTEMPTS` 4) | Partly | For code forms: larger workflows (several files), no negotiation when the grant fits, the judge only on failure | H | L |
| R-11 | Credits don't track dollars. Priority grants "within limits" while the dollars are almost gone, because planning, judging and Audit spend dollars and no credits. The rest of known issue 3 | Credits against dollars used: pulse-pilot-2 18% / 83%; slack-2 25% / 81%; slack-3 46% / 99%; main-prompt1 59% / 98% | `j2.py:107` (`USD_PER_CREDIT` 0.0187, measured on website runs) | Yes | Budget in one unit, dollars, for every call | M | M |
| R-12 | Audit sees at most 150,000 characters, so test files are cut and done items fail as BLOCKED_BY_EVIDENCE | slack-3, slack-4, slack-11, slack-12: 15 warnings; slack-11 v23 was 383k, `tests/test_pulse.py` not sent | `j2.py:165` (`SITE_LIMIT`), `14362` | Yes | Give Audit each item's own files, not one cut blob | M | S |
| R-13 | Research workflows are planned with web on, but builders have no web, so research is written from memory | 8948 W-1, W-2; pulse `1200`; c583 | `j2.py:9998` (`web=llm.tools_on()`), `j2_realization.py:886-892` against R-1 | Yes | One fact: give builders web (R-1), or plan no web research | M | S |
| R-14 | Apps are spoken of as "the site": 47 strings, including the budget question ("you get the site without them") | 8948 13:16:03 options 2 and 3 | `j2.py:8948` (a noun only for documents), `8973-8979`, `6125`, `8659`, `9089`, `159` | Yes | Always use the form's noun (`self.out["noun"]`) | M | S |
| R-15 | The plan prompt tells a folder app to output `index.html` and to use document check types. It never names `test-passed` | Every realization run | `j2.py:9980-9985` (`_realization_applies` is `not self.doc`, while its docstring says website-only), `10039-10050` | Yes | Build the text from the form's own check types and output fields | M | S |
| R-16 | Website intake and charter: short briefs get "what must visitors see on the site"; `CHARTER_FMT` has `site_name` and `visitor_needs`; the neutral `OPEN_*` text exists but is not the default | — | `j2.py:8039-8108`, `6217-6230`, `8084` | Yes | Use `OPEN_CHARTER_FMT` / `OPEN_INTAKE` for every type except the page form | M | S |
| R-17 | Schema caps of 20 workflows, facts, dependencies and outputs; `goal.json` `site.facts` must be strings. Pulse plans reached 22 workflows | c583, c99f, 8948 `record_warning` lines | `library/functions.py:112, 423-426, 538, 652, 841-846`; `library/workflow.py:109, 224-229, 282`; `library/goal.py:136, 158-161, 230-233` | Yes | Lift the caps or size them from the plan; accept fact objects | M | S |
| R-18 | Fixed commands: a test is one `python3 file.py` (no pytest); a real run never starts with bash or launchctl, so `install_schedule.sh` is only checked as text; a plan that mentions `launchctl` is refused unless a charter fact names it | slack-4: "must start with python3 … not 'bash'"; c583 W-9: no pytest | `engine/artifacts/types.json` (agent `test_runner`), `j2.py:1114-1116`, `j2_realization.py:146-175` | Yes | Let the form name its test runners; check the plan's declared tool, not its words | M | M |
| R-19 | Bare `python3` is the system 3.9 in the sandbox, while the charter tells builders they get 3.11 | c99f; 8948 W-9 (no pytest in 3.9) | `j2.py:211`, `956` (`run_command` swaps only with a requirements env) | No | Swap a bare python word for `runenv.interpreter()` always | M | S |
| R-20 | "Your … is ready" is sent after a failed real run (the outcome line is right) | b13e, 8be2, 2f03; Adaptation itself called it wrong | `j2.py:8895` (`_page_ready()` default) | No (a bug) | Choose the message after the open real runs are known | M | S |
| R-21 | The read and send questions both come at the very end, and Decide-for-me never answers, so an unattended run stops twice at the finish; the send answer is kept only in memory | — | `j2.py:7733-7748`, `8819-8858`, `265`, `3580` | Partly | Ask both once the build passes, and keep the send answer as a receipt | M | S |
| R-22 | A typed answer to a choice question is not understood ("Raise the budget by $50 and keep going", "Stop here") | slack-4, e7b9 | `j2.py:6912`, `112`, `136` | Partly | Let Identity read a typed answer against the options | M | S |
| R-23 | A planning step is killed at 30 minutes of wall time | slack-6 ("this step ran out of time" at 30:00); moderate confidence | `engine/spec.py:91` (`wall_s = 1800`) | Yes | Size it from the run's own limits | M | S |
| R-24 | Builders can't read input paths the brief names (`~/pulse-inputs/*.csv`) while building, and can't ask the Requester | 8948 builders; `blockReadsOutsideWorkingDirectories` | `connectors/claude.py:495-523`, `658-667` | Yes | Allow reads of the input paths the brief names; let a builder ask through Identity | M | M |
| R-25 | Playbooks saved under the type "business" are never reused, so no Pulse run learned from an earlier one | All 6 Pulse playbooks | `j2.py:4023` (`relevant_playbooks` returns [] for "business") | Yes | Match playbooks by output form and brief words | L | S |
| R-26 | `install_app.py beta` quits the running beta and stops a run | c99f, 06:00:55 UTC | `scripts/install_app.py` | No | Refuse while a run is live | L | S |

How the four problems seen first in run 8948 map: issue 1 (the judge) is R-8; issue 2 (the folder, the refusal sent to the wrong agent) is R-2 and R-9; issue 3 (budget) is R-10 and R-11; issue 4 (the secret guard) is R-5.

Order of work, each batch tested in the beta before the next:
1. Batch A, unblock the live run (all S): R-2, R-5, R-6, R-9, R-19, R-20, R-14, R-15.
2. Batch B, the real-run loop: R-3, R-4, R-7, R-21.
3. Batch C, builder power: R-1, R-13, R-24.
4. Batch D, waste: R-8, R-10, R-11, R-12, R-17.
5. The rest: R-16, R-18, R-22, R-23, R-25, R-26.
