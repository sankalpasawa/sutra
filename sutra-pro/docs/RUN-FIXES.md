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
