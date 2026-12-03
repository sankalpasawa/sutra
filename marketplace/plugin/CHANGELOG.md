# Changelog

**status**: active · **updated**: 2026-09-28

## 2.308.0 (2026-12-03)

- Released from v2.307.1-desktop..HEAD: 1519 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - feat(defaults): cap-119 input_file_verification — agents re-check path-referenced inputs, never anchor on a stale "missing"
  - D500: library follow-ups: lean catalog, names only, not_continuable, Open file and Show in folder (#251)
  - D487-D489 (P68-P70): paths with spaces and the working folder; a real run that sends runs dry and asks first; a project step's dollars are checked before every call (#253)
  - D483-D486 (P64 amended, P65-P67): judge repeats count resends and renames; a real run may use a named file's folder; the brief's paths are charter facts; built names pass facts-present (#252)
  - D480-D482 (P62-P64): the judge's known gaps are said and reach Audit; a late proposal reads its stage's done work; producing workflows come first after an inputs rejection; the judge's rejections count toward the same failure twice (#250)
  - D479 (P61): the plan's assumptions reach Audit; what is built differently is kept in the audit and said in the chat (#249)
  - The prd golden scenario gets a budget of 200: an eleven-section PRD costs 148 (D457); prompts_prd.json re-recorded (#248)
  - D478 (P60): the charter's facts reach the planner and the judge word for word; a fact to be confirmed is named as not confirmed
  - Goldens stale since D457 are re-recorded: prompts_design_docs.json and run_events.jsonl; prompts_prd.json is left red
  - B10: an app that sends when it runs gets no send warning (test only); B9 closed by D470 (#246)
  - D477 (P59): a check that did not run is not a failed build; its cause decides who hears of it (#245)
  - D476 (P58): Audit is told what it did not receive; a cut of its input is never silent (#244)
  - renumber D474 -> D475
  - Library (D474): a program is told from its form's own data, not from a form's name
  - D474: the decision also records the file viewer, a program's scripts and the Workflow outputs shelf (E42)
  - Library (D474): an empty Workflow outputs shelf says why nothing is shown
  - Library (D474): a program artifact shows its scripts first, grouped by what the run recorded
  - Library bug 15, E42 (D474): a file of an artifact opens in the detail pane, shown by its kind
  - D474 (P57): a requirements.txt that names no package gets no environment and no install (#242)
  - Library bug 17 (D474): the Start button of the library's box is the page's own button
  - D474: the library page works at any window size, says how a run ended, and "Start from this" continues a finished run
  - Library bug 5 (D474): the library page's tabs answer the arrow keys and name their panels
  - Library bug 13 (D474): the catalog shows a run's library folder only when it is this app's own
  - Library bug 12 (D474): a table header in the library's detail pane is never cut inside a word
  - Library bug 10, E41 (D474): the library page no longer asks for a run's timing
  - Library bug 6, E40 (D474): an empty Artifacts shelf says why and what to do next
  - Library bug 4, E39 (D474): the Use buttons are disabled, with a plain reason, while run templates are off
  - Library bug 3 (D474): the left rail fits a short window
  - Library bug 17, E38 (D474): "Start from this" continues a finished run with the owner's words
  - Library bug 16, E37 (D474): an artifact's badge says how its run ended, not "live" for everything
  - Library bug 7 (D474): a template opens for a team that has a run
  - Library bug 14 (D474): an artifact's list of 27 files scrolls to its last file
  - Library bugs 1 and 2 (D474): the list and the detail of all three shelves scroll inside the pane; Tab no longer scrolls the tabs and the search away
  - E36 (D474): the workflow-outputs shelf is recorded as port edits, so a fresh port gives the committed page again
  - D473: tests choose project work explicitly; the named-document key has one owner
  - D473: no rule reads the brief before the planner; the project word picker is removed
  - D472 (P56): vendoring record follows the review fixes
  - D472 review fixes: no unfixable website fault, page-run documents, paths inside the run, one artifact per run
  - D472 (P56): vendoring record, re-recorded goldens and the decision
  - D472: a new run's named documents show in the Documents tab, each with its .docx
  - D472: the library page lists every team's workflow outputs (a third shelf)
  - D472: artifact_store keeps every passed workflow output in the shared library
  - P56 (D472): every passed workflow output is an artifact of the run, with its workflow, stage and zone
  - P56 (D472): a send reads the newest named document
  - P56 (D472): named documents are planned, proposed and written in the product (offline mocks too)
  - P56 (D472): the charter plan must write every named document once; Identity records an item for each
  - fix(needs-you): a question of a project the owner deleted is not Needs you (D426)
  - P56 (D472): the plan's product is the run output; documents are its files, never stages
  - P56 (D472): the planner names documents as files; no prompt steers to PRD, HLD or LLD
  - P56 (D472): a notes folder form for briefs that ask only for writing
  - P56 (D472): a document form is not offered to the planner, the start page or a new type
  - docs: design, plan and baseline for plan-runs-documents (D472)
  - Run blockers: check targets, removed stages, planner sends, the real run's receipt decides (D470, D471) (#241)
  - D468: a repeated hold or rejection changes something instead of looping (P52, SUT-21) (#239)
  - D467: a run's dollar budget is a hard limit, checked by code before every process (P51, E35, SUT-20)
  - D469: the install step starts pip in the environment's own folder
  - D466: real runs make every built-file argument absolute, except the run's expected outputs (fixes python3 -B agent.py; amends D463)
  - P50 (D465): the builder is told a script reaches the internet through its environment's proxy settings
  - P49 (D464): the room for an open teammate panel is the pane's alone, not the frame's too
  - P49 (D464): the Result tab wraps beside an open teammate panel; the summary shows the home folder as ~
  - P49 (D464): the time-limit test names its capture argument
  - P49 (D464): the route-table contract counts the five real-run result routes as Sutra's own; the page names the two POST paths in full
  - P49 (D464): three fixes to the Result tab and the summary
  - P49 (D464): the Result tab shows what a real run left: Your result, the summary, the file by its own kind, the folds
  - P49 (D464): the copied result as a page for a frame; the record says the folder with ~ and counts a text result's lines
  - P49 (D464): Audit is shown the real run's result file in the call it already makes, and writes the summary
  - P49 (D464): Open file no longer takes HTML or SVG; D464 says so, and its known limits name the secrets a script fetches at run time
  - P49 (D464): a file expect.created names that was already there and is written again is the result, and expect is satisfied
  - D464 recorded: every real run that started leaves a record and a whole copy of its main result (P49)
  - P49 (D464): routes for what a real run left: its record, its copied result in parts, Open file and Show in folder
  - P49 (D464): every real run that started leaves its record, and its receipt row says where
  - P49 (D464): runout.py, the record code keeps of a real run: files it created, changed and deleted, the tails, the main result from expect.created and its whole copy up to 5 MB
  - E34: an email address keeps its domain in the question cards and on the Map
  - D463: known limits name a {target} that is a folder or zip; a folder the run cannot start in is not run (review R1-1, R1-3)
  - D463: a real run under the real bundled srt writes ./out.txt into the plan folder, not the build folder (P48, review R1-2)
  - D463: the two P48 tests that unpack a folder they do not use name it _real (ruff RUF059)
  - D463: a real run whose plan folder it cannot enter is not run, never a crash (P48, review R1-1)
  - D463: real_run.md tells the planner the command runs with "folder" as its working directory; P48's row in VENDORED.md (P48, T3)
  - D463: a real run starts in its plan's folder; only the argument at the runner's {target} is made absolute, and a missing folder is not run (P48, T2)
  - D463: record the decision: a real run runs in its plan's folder; only the runner's {target} argument is made absolute (P48) (T1)
  - D462: the j2.py row of engine/VENDORED.md carries the hash vendor_j2.py writes, so vendor_j2 --check is back to main's 25 problems (review R1-2)
  - D462: on Windows the bundled srt is refused with a clear message, never the app run as node; a failed node probe is tried again (review R1-1, R1-4)
  - D462: prove S1 and S2 by upstream PR #377's method: a slow Unix-socket reader of a 1 MiB close-after-write stream through the bundled CONNECT proxy and SOCKS5 relay
  - D462: the sutra-pro-ci test job sets up Node 22, which the bundled srt needs (T8)
  - D462: record the decision: Sutra ships its own srt 0.0.83 with S1, S2, launched through llm.sandbox_cmd (P47) (T7)
  - D462: regression tests through the real bundled srt (CONNECT 9 cases, SOCKS 500 KB), fail-closed and override tests; real-srt tests run the bundle (T6)
  - D462: the desktop app hands its own executable to the server as SUTRA_ELECTRON_NODE, so srt runs on Electron's node (T5)
  - D462: P47, J2's real run, test rerun and install step (P42 amended) launch llm.sandbox_cmd() (T4)
  - D462: llm.sandbox_cmd() runs the bundled srt and fails closed when it can't start; J2_SANDBOX_CMD overrides with a warning (T3)
  - D462: vendor srt 0.0.83 and its four dependencies with S1, S2 under sutra_app/vendor/srt, shipped as package data (T2)
  - D462: scripts/vendor_srt.py vendors srt 0.0.83 with patches S1, S2 and checks the tree offline (T1)
  - D461: a resumed run's Files list adds the deliverables built after artifacts.json
  - D460: the reader shows a list as the table, flow or coverage matrix it already is
  - D459: the architecture is drawn from a data flow written as steps too; an outside source sits next to what it feeds
  - D457: an offline PRD run writes all eleven sections; the views tests fund an eleven-section PRD
  - D459: the reader draws Key flows, the context and a design's architecture from the document's own words
  - D457, D458: the PRD template and the agent document types recorded, with their diagram labels
  - D456: a teammate's line in Your team is their own; the step shows only on the person whose step it is
  - D458: agent PRD, agent HLD and agent LLD document types; the website documents are named as such
  - D457: the PRD template is for any product, with eleven sections: Problem to Out of scope
  - Engine fixes from the Pulse run audit: summaries keep what was not done, the report says who raised the budget, charter folders count
  - D455: Files shows a Markdown file in a document reader
  - SUT-26: D454 review.md round 2: approved, no new findings
  - SUT-26: D454 implementation.md and review.md: fix-up round 1 (R1-1, R1-3 fixed; R1-2 checked in the beta; gate)
  - SUT-26: D454 a deleted project or inactive team is refused before the follows call, so no model call is spent (review R1-3)
  - SUT-26: D454 the unused TaskStore.latest_in is gone and the follow-up code is shorter: briefer docstrings, inline status list and brief text, run_lines ends with or (none) (review R1-1)
  - SUT-26: D454 implementation.md: rebased onto origin/main b5a9bdf9 (D453 and D454 kept), gate after the rebase
  - SUT-26: D454 implementation.md: gate, line count, beta 3a3ed22 and the live test (T8)
  - SUT-26: D454 the live smoke's dry run starts its follow-up with an explicit follows, since a fake model cannot judge a team-chat line (T6)
  - SUT-26: D454 recorded (amends D21); the orchestrator design, spec and plan follow it and the owner's rulings (T7)
  - SUT-26: D454 the app asks the chat agent for team-chat follow-ups; end to end, a stopped or closed run's brief reaches the new run and its folder is untouched (T5)
  - SUT-26: D454 tests: an unrelated brief, a failed or foreign pick, the picked run's own question, the newest five runs, a chain of stopped runs, no call without a run, Busy during the call (T4)
  - SUT-26: D454 a team-chat line continues an earlier run only when the chat agent picked it; framing is that run's own question and a stopped run's brief comes along; '+ New run' still closes the question it left open (T3)
  - SUT-26: D454 the chat agent answers in one call whether a team-chat line continues one of the team's earlier runs (T2)
  - SUT-26: D454 the chat agent's prompts say to set follows only for a real continuation, and a new follows prompt lists a team's earlier runs (T1)
  - docs(live-view): implementation.md records the rebase onto ef69d36b, its conflicts and the gate (D453)
  - fix(live-view): a live tool line is an action and a file only: Reading/Writing/Editing a relative path, Running a program, Using a tool (D453)
  - fix(live-view): sCrew reads the live rows first, so a new run's crew shows nothing of the last run (D453 R2-1)
  - docs(live-view): implementation.md records review round 1, the gate rerun and the size (D453)
  - refactor(live-view): mapLive returns a copy, the crew shows tool lines as they are, LIVE.p goes, and the review's comment and line cuts (D453 R1-5, R1-6, R1-7)
  - fix(live-view): the page loads raw_chat.js before its script, so the names are right on the first poll (E32f; D453 R1-4)
  - fix(live-view): the state's live key leaves out the agents' text (D453 R1-3)
  - docs(live-view): the host's Redactor knows .env values only; a split environment secret is a known limit (D453 R1-2)
  - fix(live-view): the crew's live memory is for the running run only, and a new run clears it (D453 R1-1)
  - docs(live-view): implementation.md follows the fix-ups: names, chip chain, gate rerun, size (D453)
  - docs(live-view): spec, architecture, plan and impact (D453)
  - fix(live-view): live names come from raw_chat.js PEOPLE and the Your team names, so Asha and Nora show busy; the Map chip falls back through the crew's chain (D453 E32)
  - docs(live-view): implementation.md with commits, deviations, results and the live test (D453)
  - refactor(live-view): E32a takes its anchor inline and drops the repeated comment block (D453 T8)
  - feat(live-view): the crew says what the live agents do; its fixed sentences go (E32b; D453 FR-10, T6)
  - feat(live-view): chat and the Map say who works now and what, from agent_live.json (E32a, E32c to E32e; D453 FR-3, FR-4, FR-6, FR-8, FR-9, T5)
  - feat(live-view): the state of a live run carries the agents at work now, redacted (D453 FR-2, FR-7, T4)
  - feat(live-view): agent_live.json is redacted before it is cut and records the call's step (D453 FR-5, T3)
  - test(live-view): the live fixture, and a planner or judge call is keyed by its function (D453 FR-1, FR-11, T2)
  - docs(live-view): record D453, the team page shows who works now and what (D453 T1)
  - D452: the "Done:" net runs straight after the loop, so the run summary panel never shows "Done:" while a required real run is open; architecture.md says where the check runs and that only old rows keep `approved` (review R2-1, R2-2)
  - D452: implementation.md: review round 1 fixes
  - D452: no chat line or ending says "Done:" while a required real run is open; its row is written even when a file is unreadable or Audit fails; old approved rows keep their words (review R1-2, R1-3, R1-5, R1-6)
  - D452: tests: real srt refuses a write outside the plan's folder, the checks refusals kept, AC-29 through rehydrate, dead helpers gone (review R1-4, R1-7, R1-8, R1-9)
  - D452: the tools builder's prompt and the atom rules no longer promise approval, copies or a refusal (P46 data edits; AC-25 scans both; review R1-1)
  - D452: implementation.md with results, deviations and line counts (T12)
  - D452: records: D434, D435, D449 superseded, D447 and D448 in part, D436, D438, D446 amended; VENDORED intro and stale comments (T11)
  - D452: prompt text and the two data files say what code now does (P46 data edits; Identity's system digests re-recorded) (T10)
  - D452: an answer can confirm a real-run item (P43 trimmed to the Requester's own pick) (T9)
  - D452: a run never ends "Done:" while a required real run has not passed (FR-40: _real_run_open in _goal_done, _ship_outcome and _write_summary) (T8)
  - D452: the real run runs unasked, once per workflow id; the rows lose the gate keys; E28 deleted, E31 says it ran automatically (T7)
  - D452: a build's packages install without a question (P42 amended: _env_install) (T6)
  - D452: no dry run; the real run's own before/after diff is checked against expect (P32 retired; P31, P33, P35, P41 amended) (T5)
  - D452: the two rules that existed only for the dry run go: no folder-argument rule, no real-path refusal (P46, P28 and P42 re-anchored) (T4)
  - D452: hosts are listed by the planner and checked for their syntax only; no host question, no offline (P44 retired, P46, E29 deleted) (T3)
  - D452: vendor_j2.py applies a patch's edits to a vendored data file (T2)
  - D452: record the decision that a planned real run runs without approval, a dry run or internet rules (T1)
  - Sutra Pro 0.9.0: project files, instructions and memory (D451)
  - docs(project-files): implementation.md with results, deviations and the mutation proof (D451 T17)
  - test(project-files): two older tests follow v10 and the project block in node_context.json (D451)
  - feat(project-files): the owner's line to a team says what the team was given (D451 FR-5)
  - test(project-files): the browser test of the composer follows D451 (a paste in Plan with Sutra stays there; not run: opt-in)
  - test(project-files): the duplicate rule and the planner digest are pinned by mutation (D451 T17)
  - test(project-files): the carry-over still drops the owner's own line when excerpts were added to the message (D451)
  - docs(project-files): D451 (DECISIONS.md and decisions.json), the 0.9.0 release note, the SUTRA_PROJECT_CONTEXT row and troubleshooting lines (D451 T16)
  - feat(project-files): files with a request to the org chat: the planner reads their digest, every task it makes is given them (D451 T15)
  - feat(project-files): files on every start box (E30 on the team page: start and follow-up, Attention, Create project), the Project files and memory panel, the project menu entry (D451 T9, T11, T12, T13, T14)
  - feat(project-files): attach_bar.js, the shared chip controller; the composer and the team send carry files, D440's TEAM_FILES refusal is gone (D451 T8, T10)
  - feat(project-files): chat delivery of a project (stable block in the system text, excerpts in the message, Codex thread rule) and the project routes with the preview (D451 T6, T7)
  - feat(project-files): files on /api/say and /api/tasks, the run's inputs/ folder, the project block through the system addendum (D451 T5)
  - feat(project-files): instructions and earlier-context memory per project, written by code when a run ends or a chat is archived (D451 T13, T14)
  - feat(project-files): project_context, the pure composition of what a project hands to a model (D451 T4)
  - feat(project-files): schema v10 and the ProjectFiles store with limits, duplicate rule, soft remove and byte release (D451 T3)
  - docs(project-files-context): T2 spike: the framing line never reaches a real builder; the system addendum does (D451)
  - test(project-files-context): failing tests for the run path, project files, composition, memory and chat delivery (D451 T1)
  - docs(project-files-context): PRD and architecture for project files, instructions and earlier-chat memory, files on every start box (proposed D451)
  - SUT-28: D449 keep the deliverables planner's unreadable replies in deliverables.json (P44)
  - SUT-28: D449 known limits from review round 1 (R1-2, R1-3, R1-5)
  - SUT-28: D449 review fix, a document run asks about the hosts as written (R1-1, P44 amended)
  - SUT-28: D449 review guard, asking the host question loses no other workflow of its batch (R1-4)
  - SUT-28: D449 planner and builder are told how hosts, the offline command and the read-only first call work (P44)
  - SUT-28: D449 proxy variables join the fixed guardrail list (D446 amended, P41 amended)
  - SUT-28: D449 pin that a real run is never run again without its own Run press
  - SUT-28: D449 the host question has Allow and Don't allow buttons; any other answer keeps it open (P44, E29)
  - SUT-28: D449 a failed dry run never makes built work "not built" (P30 amended)
  - SUT-28: D449 P35 compares the offline dry run's files unless the plan says it can't (P35 amended)
  - SUT-28: D449 the Run card names the internet hosts and what the dry run could not check (P44)
  - SUT-28: D449 the dry run runs the offline command; only the approved real run reaches the named hosts (P44)
  - SUT-28: D449 hosts the Requester has not named are asked once, as a pickable option; a decline leaves the real run out (P44)
  - SUT-28: D449 a real run names its internet hosts and an offline dry-run command, checked at registration (P44)
  - SUT-27: D450 review fix, a part click on a website with no version yet opens its record instead of looping (R1-2, R1-4)
  - SUT-27: D450 a file made by three or more parts keeps the page's title
  - SUT-27: D450 readable Download links, and each made file is titled by its part
  - SUT-27: D450 record the decision
  - SUT-27: D450 a document set's toasts and plan cards, checked in the browser
  - SUT-27: D450 the finish bar downloads the main result on non-page runs, and a copied link says it opens on this computer only
  - SUT-27: D450 finished plan cards show the builder's line and their files; wording follows the output
  - SUT-27: D450 the page loads result_view.js; every run gets Result, Files, How it was made, and each file opens in its viewer
  - SUT-27: D450 Copy share link is hidden with no main file or a real-run result (Q-4, docs)
  - SUT-27: D450 the real-run result is read from the receipt row's own result and run_output keys
  - SUT-27: D450 the pure core of result_view.js and a script-run fixture, not loaded by the page yet
  - SUT-25: D448 review fix, known limits for R1-3, R1-4 and R1-6; part 3 names R1-1's per-text check (P43 amended)
  - SUT-25: D448 review fix, a typed bare option number is the Requester's pick (R1-5, P43 amended)
  - SUT-25: D448 review fix, a held answer still clears the item's to_be_confirmed entry (R1-2, P43 amended)
  - SUT-25: D448 review fix, a folder the Requester names is read in its own text (R1-1, P43 amended; P22, P31, P41 call sites)
  - SUT-25: D448 a folder or secret file is named only whole (P31, P41 amended)
  - SUT-25: D448 a picked option counts as the Requester's answer with its full text (P43)
  - SUT-25: D448 an answer never confirms a real-run item, planned or not yet (P43)
  - SUT-22: D446 the card's basics line names the new base names (P41 amended)
  - SUT-22: D446 the base environment adds USER, LOGNAME, SHELL, TZ, TERM; scripts are told to name any other variable (P41 amended)
  - SUT-22: D446 srt's own local-proxy variables are named; a real-srt test pins them (P41 tests)
  - SUT-22: D446 review fix, D446 drops the repeated guardrail sentence, records the review fixes and the known limits (a script can print a secret it reads; the file can be swapped after the check), and the Windows note says srt 0.0.81 has a Windows path (R1-7, P41 amended)
  - SUT-22: D446 review fix, both app channels' data folders are locked whichever channel runs, so the beta never hands a script the stable app's .env (R1-5, P41 amended)
  - SUT-22: D446 review fix, a setting or secret file value with a CR or LF is refused, so it cannot add lines to the approval card (R1-4, P41 amended)
  - SUT-22: D446 review fix, the dry run's sandbox denies each real secret file, so model code cannot read one outside the home folder before approval (R1-3, P41 amended)
  - SUT-22: D446 review fix, a secret file named through a link is stored as the real file, so the card, the env and srt's allowRead name what the script opens (R1-2, P41 amended)
  - SUT-22: D446 review fix, a secret file is checked against the sign-in folders, the repo and the run folder by file identity, so a case variant of the path is refused too (R1-1, P41 amended)
  - SUT-22: D446 the real-run card lists every setting and secret file before approval (P41)
  - SUT-22: D446 a real run states settings and secret files; _register checks them and refuses loader names (P41)
  - SUT-22: D446 the test rerun gets the clean base environment (P41)
  - SUT-22: D446 the real run and the dry run get a clean environment; the dry run gets empty placeholders for secret files (P41)
  - SUT-22: the run environment allowlist, the loader guardrail list and the login homes in the llm shim (D446)
  - Sutra Pro: P36 (D441), a built script's packages get their own environment, installed only after RUN <code>
  - Sutra Pro 0.8.3: chat attachments reach the model (D440)
  - docs: node test file count
  - docs: implementation notes for chat attachment context (D440)
  - test: the orchestrator attachment sentence names Word (D440)
  - docs: D440 and the 0.8.3 release note (T10)
  - feat: the owner's line records its files and a new model session is given their text again (T8+T9, FR-9 FR-12 FR-13, NFR-2)
  - feat: Word files, more source types, UTF-16 and Windows-1252 text, secret-bearing names refused; the page reads the server's list (T7, FR-6..8)
  - feat: the page says what the model received of each file under the owner's line (T6, FR-5)
  - fix: a PDF is judged by the provider that will run, so a router fallback never meets one it cannot read (T5, FR-11)
  - feat: /direct refuses an undeliverable file before it stores anything and answers with a receipt per file (T4, FR-4 FR-10)
  - fix: a team send with a file in the box is refused with a sentence; the page and the home box (T3, L3)
  - fix: a refused or failed file is a chip that stays and blocks Send; the file bar shows in Tell the team (T2, L1 L2)
  - test: chat attachment context -- failing tests for the failed chip, team files and the /direct receipt (T1, red by design: FR-1..4, FR-10)
  - docs: chat attachment context -- PRD, root cause and implementation plan (files lost silently at five points)
  - Sutra Pro 0.8.2: release; sutra-pro-ci tests paused (manual dispatch only)
  - Sutra Pro: the working arc is calm: one turn in 2.4 s, a soft tail and no hard ends (D439)
  - Sutra Pro: while a run is going and the team page marks nobody busy, the working arc is around Asha (D439)
  - Sutra Pro: a rail avatar fills its 40 px slot, so the ring and badge sit around it (D439)
  - Sutra Pro: D439, team avatars: the decision and its diagram label (task 5)
  - Sutra Pro: Team avatars in Settings & logs > Appearance, and one ring and badge for what a teammate is doing (tasks 3-4)
  - Sutra Pro: avatars.js draws the team in the chosen style (task 2): the portrait artwork from 32 px, a compact mark below, classic unchanged and the default
  - Sutra Pro: the team avatar style is kept for the app profile (task 1): ui/appearance.json, GET/PUT /api/appearance, and Home and the team page are told it in their boot block
  - SUT-18: D433 beta fix, finishing as it is at a stage gate names the earlier stages' blocked items (review R6-1, P30 amended)
  - SUT-18: D433 beta fix, a blocked item from an earlier design-document stage says start a new run with it to finish (review R5-3, P30 amended)
  - SUT-18: D433 beta fix, a follow-up keeps a to-be-confirmed entry unless Identity's charter lists to_be_confirmed (review R5-5, P30 amended)
  - SUT-18: D433 beta fix, a test for the 8b10 shape: a folder run ended by fix d takes the missing fact from a follow-up through Identity's intake (review R5-4, P30 amended)
  - SUT-18: D433 beta fix, a follow-up does not ask again about brief items the Requester already agreed to drop (review R5-2, P30 amended)
  - SUT-18: D433 beta fix, every chain ending names a stage's blocked items, so a chain ending in a send, a stage-gate "leave out" or a run template's stage end never ends Done with them (review R5-1, P30 amended)
  - SUT-18: D433 beta fix, a blocked reason ending in a period no longer reads "needs X.. Send it" (review R4-3, P30 amended)
  - SUT-18: D433 beta fix, api_shapes.json re-recorded for the item_checks and item_status maps (review R4-2)
  - SUT-18: D433 beta fix, a stage left with blocked items is named in the run's outcome, so a design-document chain never ends Done with them (review R4-1, P30 amended)
  - SUT-18: D433 beta fix, a follow-up to a run with to-be-confirmed items goes through Identity's intake, so the missing fact can finish it (P30 amended)
  - SUT-18: D433 beta fix, a blocked item with no real run ends the run at once, Done with open items naming each missing fact (P30 amended)
  - SUT-18: D433 beta fix, written but never sent comes back as blocked, not built (P30 amended)
  - SUT-18: D433 beta fix, a to-be-confirmed charter item is blocked with its missing fact as the reason (P30 amended)
  - SUT-18: D433 beta fix, a real-run item is never decided by a builder's blocked status; the blocked item is listed once (P30 amended)
  - SUT-18: D434 beta fix, a real-run folder written ~/x is the folder it names: absolute, named in the brief either way, stored written out (P31 amended)
  - SUT-18: D433 beta fix, a blocked item does not hold back the real run; the run ends Done with open items naming it and its reason (P30 amended)
  - SUT-18: D433 T5 gate fix, a charter refused twice for items with no runnable check stops and asks the Requester, never starts work (P30 amended)
  - Sutra Pro: P30 (D433) gains a real run's hosts
  - Checkpoint: before Sutra Pro P30 gains a real run's hosts
  - Test: real_run_fix_test.py, a real run's hosts (29 more checks, 110 in all)
  - Checkpoint: before the tests for a real run's hosts
  - j2.py (needs owner review): a real run's hosts are approved before anything is allowed, and the approval card lists them
  - Checkpoint: before j2.py asks for a real run's hosts and lists them on the approval card
  - j2.py (needs owner review): a real-run plan names the hosts it must reach, and the sandbox allows only those
  - Checkpoint: before j2.py lets a real-run plan name the hosts it needs
  - SUT-18: D433 T5 gate fix, the goal schema export gains item_checks and ItemCheck (regenerated, nothing else moved)
  - SUT-18: D433 review round 1, the legacy DOC_RUN_GOLDEN is re-recorded for P30's prompts and fields only, compared field by field with origin/main (re-pinned)
  - SUT-18: D436 review round 1, the legacy real_run_checks audit carries cycle, version and all_pass, as every audit does (fixture only, re-pinned)
  - SUT-18: D434 review round 1, a failed dry run shows one plain info line, "Dry run failed, sent back to the builder", never a question or card (P31 amended)
  - SUT-12: D438 review round 1, expect names files: a leading ./ or a trailing / is refused, and the rule says file paths (P35 amended)
  - SUT-18: D434 review round 1, a failed dry run is never shown to the user: no chat line, the receipt and event keep it (P31 amended)
  - SUT-18: D433 review round 1, an item a real run decides is not a builder's; the real-run check reads Audit's verdict per item; inside-folder is no item check; a served section carries the earlier run's status (P30 amended, P33)
  - SUT-12: D438, a real run states what it creates, changes and deletes; the dry run must match it and leave read-only folders alone (P35)
  - Sutra Pro: the three P30 tests that install with the fake interpreter are skipped on Windows
  - Checkpoint: before the P30 tests that need the fake interpreter are skipped on Windows
  - SUT-12: D437, build outputs hold only built files: the CLI's .claude folder is removed, and no copy carries .claude (P34)
  - SUT-18: D436, Audit judges a real run's result: exit 0 alone never passes an item (P33)
  - SUT-18: D435, the dry run never has network: it always runs inside the sandbox runtime, or it is not run (P32)
  - SUT-18: D434, the real run really happens: a failed dry run goes back to the build, and only Run or Don't run answers the real-run question (P31, E28)
  - SUT-18: D433, done means built: every done-when item has a runnable check and a builder-set status; Done only when all are built and pass (P30)
  - Sutra Pro: P30 (D433), the real-run fixes in the vendored engine
  - SETUP.md and .env.example: J2_RUN_PYTHON and J2_DATA_DIR, the two settings of a built script's environment
  - Checkpoint: before SETUP.md and .env.example name J2_RUN_PYTHON and J2_DATA_DIR
  - Checkpoint: before Sutra Pro P30 (the real-run fixes in the vendored engine)
  - j2_runenv.py: the interpreter lookup also takes the one the engine runs on, when it is Python 3.10 to 3.13
  - Checkpoint: before j2_runenv.py also takes the interpreter the engine runs on
  - Test: real_run_fix_test.py (81 checks: failing dry run, the approval, the outcome, receipts, environments, imports, the sandbox); j2_flow_test.py follows the open question and the new outcome wording
  - Checkpoint: before the tests for the real-run fixes
  - j2.py (needs owner review): a build with a requirements.txt gets its own environment, installed only after RUN <code>
  - Checkpoint: before j2.py installs a built script's packages in its own environment, only after approval
  - j2.py (needs owner review): a dry run that does not exit 0 is never offered; it goes back to the builder with its stderr
  - Checkpoint: before j2.py never offers a failing dry run
  - j2.py (needs owner review): a run never ends ready while a planned real run is pending, unapproved, declined or failed
  - Checkpoint: before j2.py never ends ready with a planned real run that did not run
  - j2.py (needs owner review): a real-run reply that is not RUN <code> or a decline keeps the question open
  - Checkpoint: before j2.py never loses an approval (RUN <code>)
  - j2.py (needs owner review): real_run, real_run_dry and sandbox_rerun keep the exit code and the last 2,000 characters of stdout and of stderr, and take an environment's python
  - Checkpoint: before j2.py keeps exit codes and output tails and takes an environment's python
  - j2_runenv.py: the environment a built script runs in (interpreter, requirements hash, cached venv, PyPI-only install, import check, output tails)
  - Checkpoint: before j2_runenv.py (the environment a built script runs in)
  - Sutra Pro: D432, the beta on Windows: AGENTS.md, RELEASE.md, the decision and its diagram label (task 4)
  - Sutra Pro: install_app.py beta runs on Windows (D432, tasks 2-3): folder app, PowerShell process list, closed by its window (never forced), copied whole, started by its exe, a Start-menu shortcut; --pull follows origin/main
  - Sutra Pro: the beta builds for Windows too (D432, task 1): builder and packager allow it, the proof starts the exe build-info names, its own icon with the BETA band
  - Release: version 0.8.1 (pyproject, package, desktop package and lock)
  - Sutra Pro: the packaged-app proof looks for the Web team's engine run, not two processes (since D427 the org chat adds no team for "hello there"); notes 0.8.1
  - Release: version 0.8.0 (pyproject, package, desktop package and lock)
  - Release notes 0.8.0: what ships (no Let Sutra choose; dollar budget, Stop, the same-failure guard)
  - Sutra Pro: SutraCtx.api lists patch (named projects' rename uses it); the pinned surface test and ui.md follow
  - D431: the summary record accepts each validator rejection's code-set key
  - P22 amended (D431): every validator rule has its own rejection key, checked from the code
  - D431: record the review round: charter-only condition repeat, asked lone "Stop here", rejection keys, queue resume
  - P28 (D431): "keep going" after a repeat stop builds the waiting queue, as P22's repeat does (R1-5)
  - P22 amended (D431): every rejection carries a code-set key, and the repeat compares keys (R1-2)
  - P29 (D431): with nothing built, a lone "Stop here" is asked, never applied without the Requester (R1-3)
  - P29 (D431): only a condition the charter decides stops on a repeat; it says the charter needs fixing (R1-1)
  - D431: renumber this branch's decision from D425 (main took D425 to D429; D430 is reserved)
  - P29 (D425): the same necessary condition unmet for the same reason in two audits in a row asks the Requester
  - P28 (D425): cause_change only for a proposal that replaces the failed workflow or covers its items
  - D425: record P28, the P22 amendment and P29 (T6)
  - P29 (D425): Decide for me never answers a limit question, the same-failure question among them (T5b)
  - P29 (D425): with nothing built, no "Leave out" that leaves nothing to build, and never Done (T5)
  - P22 amended (D425): the validator's repeat stop compares rejection reasons, not workflow names (T4)
  - P28 (D425): a redo of a step that failed the same way twice must state its cause_change (T3)
  - P28 (D425): the same build failure twice in a row, across workflows, stops the cycle (T2)
  - P28 (D425): every build failure records a code-made signature, read by build_failure (T1)
  - Sutra Pro: the version stays 0.7.0 until 0.8.0 is released (the release was stopped); its notes stay for that release
  - Sutra Pro: no Let Sutra choose; the project name in the heading is underlined text, not a box; the Create project box opens only on a click
  - Release: version 0.8.0 (pyproject, package, desktop package and lock)
  - D430: the record models take what J2 really writes (SUT-11, records part)
  - Sutra Pro: a team's chat runs in its project folder (e2e test follows D425); the node gate names the failing node tests
  - Sutra Pro: CI fixes for named projects: the Documents override and name_taken are documented, export names no form, the offline demo and e2e tests say yes to a new team
  - Sutra Pro: decision D429, a follow-up continues any finished run and edits the project folder in place
  - Sutra Pro: a follow-up starts from the project folder's files and writes back only what it changed (named projects 13 and 14)
  - Sutra Pro: a follow-up continues a finished run of any output kind: project work and a built app, not only a page or a document chain (named projects 12)
  - Sutra Pro: review fixes for named projects: a deleted project takes no work, an app is exported whole and before the catalog, a vanished project folder is not replaced by the app-wide one, delete is all or nothing
  - Sutra Pro: decisions D425 to D428 and the UI notes for named projects
  - Sutra Pro: a finished run saves its results into its project's folder, guarded by a manifest (named projects 9, D428)
  - Sutra Pro: Create project box, Rename and Delete in the menu, the project picker in the start heading (named projects 5 to 8)
  - Sutra Pro: the owner makes, renames and deletes projects; the org chat asks for a name first (named projects 3 to 5, D426, D427)
  - Sutra Pro: a working folder no longer turns a run into project work (named projects 2)
  - Sutra Pro: a working folder per team, the app-wide folder as fallback (named projects 1)
  - Sutra Pro: the named projects plan (Phase 1 and 2), checked against main 06ea534c
  - P27: main's j2_artifacts fix (c9d4e662) recorded as a vendor patch, so the vendored hashes match again
  - D424: the project page names the project's own dollars beside its spend
  - Sutra Pro: a run's file list skips folders that a type's file pattern matches
  - D424: the fake's project stop route is in the write-route list
  - D255: the usd_basis refusal test sets USERPROFILE too (Path.home() on Windows)
  - D255: the dollar constants are calibration values, measured 2026-11-20 on beta runs
  - fix: the citation check gives the same answers on Windows (a folder is not a file, a trailing dot is not a name, a spent budget is spent on a coarse clock)
  - fix: a stop switch folder that is a file stops everything on Windows too
  - test: the ask setup test compares threads, not thread numbers (a number is reused once a thread ends: red on one CI run in two)
  - test: a Windows runner is an administrator, so tests see an ordinary process; a stop test no longer ends the run on Windows
  - D256 R2-2 review fixes: a typed ruling amount raises only on a yes, and never short of the ruling
  - D257: the Custom pill is the budget box; its own focus ring; a bad amount says why under the row
  - release: version 0.7.0 and its release notes
  - D256 review round 2 (R2-1, R2-2): one dollar rate both ways; the envelope check tops up; the ruling card takes a typed amount
  - docs: D415 to D419 for the review of D398 to D409; D405, D409 and D402 annotated; OPERATIONS says honestly what the per-call cap bounds; known limits r-8 to r-10
  - fix: a project title is never empty, never dangles on any run of connectors, is not split at an abbreviation and is not cut inside a glyph; the runner's use of it is pinned by a test (r-7)
  - fix: a file called constructor or __proto__ is shown by its name, and the tool rows say 'a project file' instead of claiming 'its report' for a name that may be the owner's own (r-6)
  - test: a step that finished with open items in a project that still runs has no Try again (r-5)
  - test: Decide for me is shown never to answer a step's engine question through the real path (a real open question, the owner's switch and the rule table's pass), and the rule table has no kind such a question could have (r-4)
  - fix: a hand-made KILL file is enforced first and the resume audit second; a failing audit write is logged, keeps the marker and never stops enforcement or the app's start (D416, r-3)
  - fix: the buttons of a step's question are the host's (only the closing numbered run; the real text is always shown), and the page answers through a project route that refuses an answer when the question is no longer open, so a stale card never becomes a new ordinary task (D415, r-2 and r-11)
  - fix: the engine's real open-items shapes (done-when item, design and document rubric, rubrics, necessary condition, the render check, 'finished as it is') lose their ids and code words, 'the Requester's decision' is 'your decision' (D402 completed, r-1)
  - fix: what one builder call may spend is read on every call, not frozen at the step's start: min(the month's remainder, the project's remainder divided by the steps that run now), read-only from the database in the step's own process; arithmetic tests for siblings, staggered starts, a held step and two projects (D409 reworked, R-2)
  - fix: the tool audit records every call, including one whose path has a .git in it: no server-side filter; only the page rewords a read of the repository's own files for the owner (R-1, corrects D405)
  - docs: D410 to D414 for the fourth real run, dev-notes N87 to N90 (the results, what it did not see, what ships), OPERATIONS says plainly what is off, read-only and unproven
  - fix: each step of a project is told to do only its own job and not the next step's: in the step-request prompt and in the step's framing; a single request keeps its framing (D414, run 4 item 5)
  - fix: the 'Live' badge on the project page shows only while the project runs (D413, run 4 item 4)
  - fix: Home's row of a step of a project opens the project's page (and keeps the team's beside it); an ordinary row has no project key (D412, run 4 item 3)
  - fix: a read of the step's own output or an engine file reads 'its own notes', not 'project.md' (D411, run 4 item 2)
  - fix: every outcome sentence the engine can end a step with is said in plain words on the card ('Done. Every check passed.'), and a test scans the engine's own sentences for its jargon (D410, run 4 item 1)
  - docs: D398 to D409 (the code review of D386 to D397 and the third real run), dev-notes N82 to N86, what a project costs, a step waiting for an answer
  - fix: steps that start together share the dollar remainder, so together they cannot pass the limit by steps times the remainder before the tick sees it (D409, m-13)
  - fix: the resume hint a step stores holds no path (no home folder name); the terminal still prints the exact command, which was tried read-only against the installed app's own Python and runs (D408, m-12)
  - fix: the page links the app's own project address in the org chat only, on every kind of line, and both guards of the reply's address (the project exists, a look-alike is made plain) each fail a test when removed (D408, m-9 m-10)
  - fix: a router is made for a node by its node block, not by the tiers in it (D407, m-8)
  - fix: the reviewer's fence carries a word the step cannot know, the text is scrubbed before it is cut, and the reviewer is told what was cut and what was not shown (D407, m-7)
  - fix: a step whose calls carry no price shows 'no price yet', not 'about $0.00' (D406, m-6)
  - fix: a close of the app while the reviewer runs gives the review a fresh attempt instead of ending it as failed (D406, m-2)
  - fix: the resume audit row is written before the marker is removed, once however often it is read, and a resume written meanwhile is kept (D406, m-3)
  - fix: the owner's stop always wins over the app's mark, and the marker half of the close rule is pinned: owner and kill stops cancel even when the engine answers its stock sentence (D406, m-1 m-4)
  - fix: the page says a step's work in the owner's words (its report, the folder's history) and a read inside .git is no tool row (D405, run 3 item 6)
  - fix: the project's title is a real short phrase (first sentence or a clean cut with an ellipsis), and the page shows the whole request (D404, run 3 item 5)
  - fix: a step that finished in a project that was stopped or could not finish is not 'just finished' on Home (D403, run 3 item 4)
  - fix: the engine's 'done with open items' sentence on a step's done card is said in plain words, no rubric id, code word or 'Requester' (D402, run 3 item 3)
  - fix: a step that waits for an answer to its engine's own question makes the project page say 'Waiting for your answer', with the question and its buttons answered through the team's chat route; Decide for me still never answers it (D401, run 3 item 2)
  - fix: the card of an attempt the project replaced: the project is found through the task's own chain, so no 'stopped' card is posted for a step that starts again (one plain line with the link instead), and the next card links (D400, M-C, run 3 item 1)
  - fix: one list of the engine's own files for the page, the hand-off line and the reviewer (report.md and summary.txt included); a test keeps the two languages equal and plumbing never uses the reviewer's budget (D399, M-B)
  - fix: a step is never tried again by hand: Heads up offers no Try again for any task that is or was a node's, and TaskService.retry refuses it with a plain 409 (D398, M-A)
  - docs: D390 to D397 for the second real run, dev-notes N78 to N81 (the planner does not split reliably; cost of a step; what run 2 did not see), operations and checklist
  - fix: a graceful shutdown leaves the project resumable: a step the app's own stop ladder ended gets a fresh attempt that spends no retry, like a crash found at the next start; the owner's stop and the kill switch still cancel (D397, run 2 item 8)
  - fix: the project page follows the computer's light or dark live while open, and another tab's choice; the owner's explicit choice from Home or a team page still wins (D396, run 2 item 6)
  - feat: the project page shows what each step used: calls, minutes from its first start, about how many dollars (D395, run 2 item 5)
  - fix: the words of a step's cards and page: plain stop on the done card, every card of a step links to its project, no plumbing file or file count, no PROPOSE, 'the step before it did not finish', the request's own title, no 'tools none' in the grant line (D394, run 2 item 4)
  - fix: the reviewer's question says 'Send them back' / 'Leave as it is', and the reviewer reads what the steps wrote (bounded, wrapped as data, scrubbed), not only their file list (D393, run 2 item 3)
  - fix: the kill hint names the resume command of this install: the app's own Python for an app, sutra-pro otherwise (D392, run 2 item 7)
  - fix: 'nodes status' only looks: only the running app takes the resume marker and writes the audit row; two resumes are two rows (D391, run 2 item 2)
  - fix: no step of an ended project (failed, done, stopped) is a 'Try again' on Home (D390, run 2 item 1)
  - docs: the web and shell words of the guardrails, architecture and checklist follow D386 and D387
  - docs: D386 to D389 for the review of the tool-narrowing round; D298, D299, D325, D327, D339, D380 annotated; Codex has no dollar figure; a step cannot run its tests
  - fix: the reply links only a project that exists, only in the org chat, and a look-alike address in a model's word is made plain (D389, m11)
  - fix: a Codex call of a step with no folder is read-only whatever the policy's sandbox says (D387, m9)
  - fix: the grant line is shorter, so no case is cut mid-word, the longest included (D387, m7)
  - fix: the confining rule is spelled for the system and escapes glob and rule-syntax characters in the folder's name; Edit(./**) is the rule that confines (D387, m2)
  - fix: a router made for a step's process narrows every builder call whatever its tag says; one test follows the rights from the port spec to the command line (D387, m1)
  - fix: no shell level and no unused owner_words in the builder-rights rule: nothing in code or in a stored grant can open a shell (D387, m8)
  - fix: the project's dollar limit counts only what the project spent, ignores a removed limit or a new month, says so when its starting figure runs out, and holds a step at zero (D388, m3 m4 m5)
  - fix: one builder call is started with the dollars the step has left, not the engine's $2: the router lowers --max-budget-usd to the meter's allowance, and starts nothing at zero (D387, M2)
  - fix: no web tool for a step's builder call, whatever the grant holds: tier 4 is 'Read GitHub, read only' and travels its own tool path (D386, M1)
  - fix: the builder-tools rule is pure in orchestrator/builder_rights.py so the Gatekeeper's grant line imports no connector code; pin PortSpec fields in the engine contract test (D380)
  - docs: the first real run: D380 to D385, the checklist corrected (token, command line, one-step case, P4 sample, monthly limit), what run 1 did not see, how the two tool counts differ, what a step may do (items 6 to 8)
  - fix: 'nodes status' labels this shell's settings and asks the running app for its own; 'nodes resume' leaves an audit row (D384)
  - fix: the project page speaks plainly: step titles, plain hand-off lines, stop reasons, tool words, the whole cost, a phone-sized picture, the computer's light or dark; a stopped project's steps are not 'try again' on Home (D383)
  - fix: the org chat's reply to a project ends with the project's address and a step's card links to it, for a typed line and for POST /api/projects alike (D382); pin the two new PortSpec fields of D380
  - fix: the monthly dollar limit stops a running project: its limit is what is left of the month, each step's cap too (D381)
  - fix: a step's builder tools are taken down to its grant: reads always, writes only in its own folder, no shell, no web unless tier 4 (D380)
  - D257: Home's browser tests know the Budget chip's settings read
  - docs: operations says where Work and Recipes are on Home
  - docs: the DV-2 and DV-3 review round: D365 to D367, the dev-notes with the migration check on a copy of real data
  - fix: the search box keeps its caret when the list is drawn again (DV-2 review 12)
  - test: the newer-database pin follows this build's schema version; operations says the version is 8 for every install and how to go back (DV-2 review 15, architect)
  - feat: Home gets a row for Work and for Recipes at serve time only while that page is mounted; with both off the page is the file as it was, byte for byte (DV-2b, DV-3b)
  - fix: recipes refuse hidden text and a recipe that could never start, write a dollar as $$, list with one query and save as a file in any language; the page says a recipe is words, not a lock; the starter label says cannot be changed (DV-3 review 2, 4, 8, 9, 10 and the architect's rulings)
  - fix: /work shows dollars and the owner's word for every step's state, says it shows the newest 200 and offers Show more, and holds a search of at most 200 characters (DV-2 review 6, 11)
  - fix: the Work list hides every attempt of a retried step, filters and pages in the database, the summary counts minutes from the first attempt, names steps by their title and says real retries; a tag is checked as typed and never echoed (DV-2 review 1, 3, 5, 7, 10)
  - docs: the architect's final check for DV-2 and DV-3: D363, D364, the merge plan, the file renamed devin-parity-dev-notes-dv2-dv3.md
  - D254, D257: Settings tests in dollars, the budget cap hint, decisions recorded
  - D257 review fixes: the budget popover opens below the pill; Home holds a typed raise
  - D256 review fixes (P26): every shortfall asks in dollars; a big raise confirms from the card
  - fix: a tool list is only owed when a log exists, so a step that used no tool leaves no pending row (N-7)
  - docs: D348 and D349, dev-notes N72 and N73, operations words for the fix round
  - feat: the server empties the tool inputs in the record of a step that was force-stopped or crashed, once its task is over (F-1, R11)
  - test: the retention test of the tool log reads the list the command prints as data (N-15)
  - feat: prune removes the tool log of an old finished project step with its run (N-15, F-3)
  - fix: a whole list past the cap is not given and so never reads as complete; a failed blanking is named in the trace and leaves no temp file; the accent test covers the path side; the tool log docstring says only what is true (N-9, N-10, N-11, N-12)
  - fix: plain words in the audit for a step that went quiet and a permission that was asked (N-8)
  - fix: the tool rows owed after a restart are a durable row written with the transaction and paid once after it (N-7)
  - fix: a place with a bracket or ! in its name is refused in plain words, not as a wild-card (N-5)
  - fix: a link to another drive or to the folder itself makes a scope the whole folder; links are followed before the start transaction (N-6)
  - DV-1 review: decisions D354 to D358, truthful owner words, the review table and m5 in the developer notes
  - test: the slot refund is proved through a real router and the node's meter (N-4)
  - fix: no Continue button while a question about files holds the project; the page says why (N-3)
  - fix: a pause and a sleep that overlap are left out of the wall time once; a closed app is left out too, found at restart (N-1, N-2, D348)
  - DV-1 review m4: an Ask turn that made an edit or web tool call says so on its card (tool_kinds)
  - docs: the architect's final check for the nodes: D346, D347, the beta run checklist, build-plan, guardrails, operations; registers rebuilt
  - DV-1 review m7: plain words for the limit message and for the reasons on the card
  - DV-1 review m8 (page): Turn this into work tells the owner when the box is closed
  - DV-1 review m9 and m8 (server): Ask follows Do on the monthly limit, begin runs off the event loop, a lost session is gated
  - DV-1 review m3: an Ask with no working folder is still read only on Codex
  - DV-1 review M4: the dollars of an Ask turn reach the Claude process as --max-budget-usd; Codex is said to have no such cap
  - DV-1 review M3: a Codex thread is one mode, so the Ask words never reach a Do turn and always reach an Ask turn
  - DV-1 review M2: the mode is stored with the owner's line, and a retry can only narrow it
  - DV-1 review m2: /direct and /direct/retry are registered where they were, so the flag-off OpenAPI document is byte-identical
  - DV-1 review m1: a lone surrogate or an unparsable body is a clean refusal, and the token still comes first
  - DV-1 review m6: only text that looks like a path is a citation
  - DV-1 review M1: a path is refused by its spelling before any file-system call
  - D257 (2/3): the budget chip as a pill and popover
  - test: the contract world holds the Work and Recipes routers, and the nodes migration is the sixth, not the last (DV-2, DV-3)
  - DV-1: the decisions are D350 to D353 (D253 to D345 are used on the nodes branch)
  - DV-1: decisions D340 to D343, the flag and the user note in the docs, the developer notes, traceability
  - DV-1: draw the Ask switch once the pill says Ask exists, and let Turn this into work leave Ask before it fills the box
  - docs: Devin parity DV-2 and DV-3: developer notes, decisions D360 to D362, the two switches, operations
  - DV-1: the Ask | Do switch, the sources card and a draft-only "Turn this into work"
  - feat: the Recipes page /recipes: list, one recipe, start with blanks, change, versions, copy a starter, read a file (DV-3, SUTRA_RECIPES_V1)
  - feat: Recipes behind SUTRA_RECIPES_V1: the service, versions that only grow, four starters, Markdown by the owner's action, start as a plain request, a draft from a project (DV-3)
  - DV-1: Ask mode of the direct chat: read-only turn, limits of a function's question, one card of checked sources
  - feat: the Work page /work: one list, tags, find, How did it go? (DV-2, SUTRA_WORK_V1)
  - feat: the Work list, tags and How did it go? behind SUTRA_WORK_V1: migration v7, the service, the routes (DV-2)
  - docs: Devin parity: what we take, what we leave, and the packages DV-1 to DV-13 (the architect's analysis)
  - docs: what was run in the beta for the phase 4 review round, and what was not seen
  - DV-1: the flag SUTRA_ASK_V1 (default 0), listed in ENVIRONMENT.md; an off flag is not in the public settings
  - DV-1: citations checker, a pure module that checks every [path:line-line] mark by code
  - docs: the phase 4 review round: dev-notes N67 to N69, build-plan ticks, operations and environment words, a release note draft, D342 to D345 registered
  - feat: the Mac probe also looks at iCloud Drive and at a folder on another disk; Windows with Controlled folder access on says once that the claude and codex programs are judged apart (R1, R10)
  - feat: a way back into a project: notes end with its address (shown as a link), a finished project leaves a note, GET /api/projects takes client_id (R6)
  - fix: a verdict that names no step asks nothing; the reviewer's approve is an opinion in the chat and on the page (R5)
  - fix: owner words: no 'node', 'lease', 'ceiling', 'hand-off' or machine rule names in what the owner reads; 'other writers' is 'other steps of projects' (m13, R3, R10)
  - fix: the project page says every audit action in plain words and leaves out reasons that are not (PB-18)
  - fix: scopes compare accents written either way as one place, follow links inside the folder, treat a link that leaves it as the whole folder, and refuse ! ( ) in a scope (PB-17)
  - fix: no file is read inside a write transaction: the folder setting is read once in a moment, and tool rows that were not read ahead are written by the next tick (PB-16)
  - fix: slot waiters are served in order within a process and look again at random times; a wait that gave up is not a call for the node's meter (PB-14)
  - fix: a reviewer that could not run no longer makes a finished project read as 'some steps did not finish'; the page says the review could not run (PB-13)
  - test: the sleep test of the wall time keeps to what it proves (PB-12)
  - fix: the time the computer slept is written down and left out of a project's wall time (PB-12)
  - fix: a stop, a kill or a closed-laptop refusal ends a step held for a scope question instead of leaving it waiting in a stopped project (PB-10)
  - chore: align decision numbers in comments
  - feat: the inputs of a node's tool calls are emptied in calls.jsonl and snapshot.json when its run ends; names and results stay (R11, D345)
  - fix: the tool log lives outside the step's own folder and is made safe again when it is read (PB-6)
  - fix: a step keeps its lane across a retry, a restart and a send-back, and the reviewer is in the lane of the first step it checks (PB-5)
  - fix: drop the dead ceiling scaling in reserve; the ceiling is the number the owner agreed to, and the test says so (PA-2)
  - fix: turning Decide for me on from the settings route releases waiting steps through the thread-safe kick (PA-1)
  - fix: the 'Your computer did not allow it' prefix is written only by the run of a project step; an ordinary run's crash text is what it was (G24)
  - feat: the scope check reads every changed path up to 5000, checks a step that ran alone against its own scope, and says scope.unchecked when it cannot check; the host's files are not handed on (PB-4, G26, R2, G23)
  - fix: a reviewer's question that ran out, met a sleep or a restart counts as a no: the project ends as it is, never stopped; allow for the project is refused for it (PB-3, PB-11)
  - fix: the reviewer's host finds its data folder from its run folder, records its call as usage and takes slots; its independence is the Conductor's fact (PB-2, G25)
  - fix: Continue cannot lift the hold of a scope question, and a step that follows a held step never starts (PB-1)
  - docs: architect's phase 4 review: D332 to D341, the beta and publish lists, architecture and guardrails updates
  - Docs: the dollar budget's environment variables (D256, D257)
  - D257: the fake's chat body message names usd_budget (fix for T6)
  - chore: drop an unused import in the tool log
  - D257 (3/3): both raise cards take a typed amount in dollars; every amount says API price
  - docs: phase 4 as built: D326 to D331, dev-notes N59 to N64, build-plan status, environment and operations
  - feat: the tool-call audit: each node's tool calls as names and kinds in the audit, never inputs (MAN-14, D325, D327)
  - D257 (2/3): the Budget chip on the home box and the team page (API price; half, default, double, custom)
  - feat: the project page at /p/<id>: questions with buttons, the steps and their order, spend, what Sutra decided for you, why it stopped and the audit (MAN-13, D326)
  - feat: POST /api/projects with failure_policy and the app-location note (MAN-13, D310 c, D322 d)
  - fix: the server router gets its slot pool in the wiring, not in the connector factory (MAN-12)
  - feat: machine-wide provider slots, heartbeat coalescing for nodes and a load test (MAN-12, SUTRA_NODES_SLOTS)
  - feat: the reviewer node in a project: made after the workers, read-only, independent of the builders when it can be, its verdict informs and the owner decides (MAN-11, D256, D315)
  - feat: the light node host: a reviewer process that reads what the steps handed on and writes a typed verdict (MAN-11, D256)
  - feat: scope enforcement: the hand-off names the paths the host saw change; a path nobody owns holds the step, pauses the project and asks; no sets it aside; edit tools are narrowed to the scope (MAN-10, D303)
  - feat: same-team lanes: two steps of one team may run together with SUTRA_NODES_LANES; ordinary tasks keep the one-live-task rule (MAN-10, D258)
  - feat: write-scope leases are enforced for every project: overlapping writers never run together (MAN-10, D260, D323)
  - D257 (1/3): the team default and each request's budget are in dollars (API price); Settings hides the credit fields
  - D256: patch P26, the dollar budget: credits follow the dollars left, only the dollar limit asks the Requester
  - docs: D324 and D325, developer notes N52 to N58, ENVIRONMENT.md, the before-phase-4 list ticked (G22)
  - fix: plain words in what the owner reads: permissions, results not accepted, the project's spending, the steps a card holds (m13)
  - D254: the route contract knows the Stop button's two orchestrator calls
  - fix: permission steps say Sutra Pro and name the claude and codex programs; the card promises no button that is not there (m4)
  - fix: nodes resume lets a running app drop a switch it holds in memory; a nodes path that is a file gives a plain error (m11)
  - fix: superscript device names are refused and write scopes compare without case (m7); the egress file is read before the write transaction and its row is written once (m8)
  - fix: only the word the engine host writes counts as a permission need, never the words of a node (m5, D322)
  - fix: the app's own data (the sutra tool profile) is only a question to the owner, never a planner's say and never answered by Decide for me (D325)
  - feat: the ceiling is real: make_slices runs with it, a retry or restart gets its slice minus earlier spend, spend counts the whole task chain; move_unspent is removed (M5, D324)
  - fix: a node ended by the contained-error path has its task stopped: a start is refused, a queued task is cancelled, a live one goes through the stop ladder (M3)
  - fix: a skipped permission cancels every step it names and an answer never releases a step a permission question still names (M1)
  - feat: after a late permission card clears the failed step starts again without spending its retry; a late card does not stop healthy steps; answers are audited as refusals when late; the generic route refuses permission questions (P3, m1, m2, m3, D322)
  - feat: turning Decide for me on answers the open questions at once; turning it off applies to the next project (P2, D319)
  - feat: a no to one step's question cancels only that step; the card says so (P1, G21, D315)
  - fix: a grant rewritten by an answer keeps the words output auto (G20, D307)
  - fix: Check again on the late permission card probes again and clears only when nothing is found (G17, D322)
  - fix: the permission probe has a 45 s limit and any failure of it leaves the tasks; link_task refuses for an ended project (G16, D322)
  - fix: a project's wall time counts from its first node start and leaves out paused time (G15, M2, D321)
  - fix: a node that hit its cap ends crashed, the meter takes a call under a lock, caps say plain words (G14, D321)
  - fix: Decide for me for a project also reads the owner's own switch; the request field is not stored with the flag off (G13, D319)
  - fix: the plan gate asks above 400 work credits, so five default steps ask (G18, D318)
  - P26 part 1 (D256): the engine sums each run's cost from its AI calls, estimating calls without a price
  - feat: the question of a project is a card in the org chat and counts in needs_you (G12, D317)
  - D255: a run's cost is each AI call's API price; unpriced calls are estimated; the measured dollars per credit
  - docs: architect rulings D315 to D323 after phase 3 (design docs, before phase 4 and before publish lists)
  - D254: a Stop button on the team page and the home box (the existing stop ladder, after a confirm)
  - test: the host meter tests use the j2 fixture so the engine's environment is put back; the make_port contract lists PortSpec.tools
  - docs: developer notes N44 to N51 and the built lines of MAN-8, MAN-9 and MAN-15
  - feat: the system permission gate: probe after reserve, awaiting_system, the card, check again and skip, a late refusal, an elevated process (MAN-15, D295, D296)
  - feat: syspermissions: what the computer has allowed, explained in plain steps for macOS and Windows (MAN-15, D295)
  - feat: project ceilings and the automatic triggers: wall time, dollars, a cap reached, prompts scrubbed three times (MAN-9, D303)
  - feat: the node meter: a node's calls, dollars and wall time are cumulative and checked before every call (MAN-9, D272)
  - feat: slices and the project ceiling: budgets.py, a slice per node, the run starts with it and cannot go past it (MAN-9, D271, D300)
  - feat: tier 4 reaches an engine worker: the node block carries tool_profile, PortSpec has tools, the RouterPort puts them on agent-turn calls only (MAN-8, D298)
  - feat: approvals, the plan gate's answer path, plan_estimate and Decide for me as a rule table (MAN-8, D294, D306, D308)
  - feat: the node plan stage, a separate small planner call for a project's step requests (MAN-8, D306)
  - docs: developer notes N32 to N43 and the before-phase-3 list ticked
  - fix: an app that was closed is not a node that failed: a fresh attempt that spends no retry, at most two (D314)
  - fix: with the flag off, the waiting steps of a project stay on hold and are never started as ordinary tasks (Minor 7, D313)
  - fix: an expired node whose stop failed is stopped again by the next tick and holds its slot (Minor 6)
  - fix: the files of a hand-off follow the Windows name rules of a write scope (Minor 5)
  - fix: hand-off temp files have a unique name made with O_EXCL and are renamed through oslayer (Minor 4)
  - fix: a KILL file that cannot be written is held in memory, and a path that is not a folder fails closed (Minor 3)
  - fix: a stop the app decided (lease, kill, system project stop) is not recorded as the owner's stop (Minor 2)
  - fix: a cancel announces task.updated once, as before nodes existed (Minor 1)
  - fix: a stopped project denies its open questions; the D296 refusal is one transaction; a project waiting for nothing is ended (MJ7)
  - test: the node state machine cases that had none (MJ6)
  - fix: a node's hand-off is read, hashed and written before the projector's transaction opens (MJ5)
  - fix: contain exceptions in the node state machine; read_handoff is total; a retry for an archived team ends the node cleanly (B1)
  - docs: register D306 to D312 in the decision log, the diagram key and the traceability file (G11)
  - fix: grant.issued says output auto (decided in the run) for a team whose output is auto (G10, D307)
  - fix: the files of one hand-off share a 64 MB hashing budget (G9, D309)
  - fix: reserve and link_task fail closed so a retried request makes no ungated task (G8, B2, D310)
  - feat: the Sutra lines stopped and project_waits, said only for projects (G7, D308)
  - fix: a planner node's chat agent call is tagged to read the owner's folder (G6, D307)
  - fix: a resumed request is a planner too, and the owner's Stop ends a planner call as a stop (G5, D301)
  - fix: a node's retry keeps what the node waited for (G4, D310)
  - fix: the tick fails a node held for no valid grant so a project never hangs (G3, D310)
  - fix: the tick gap is measured from the end of one tick to the start of the next (G2, D311)
  - fix: a node's hand-off step runs first in finish.run_steps (G1, D311)
  - refactor: move the Conductor out of projects.py into conductor.py (C0, D312; no change of behaviour)
  - docs: architect rulings D306 to D312 after phase 2 (design docs corrected, before phase 3 list)
  - MAN-7: lease expiry, retries, recovery and failure policy, with D296 (a closed laptop is a refusal) and reconcile_projects
  - MAN-6: hand-off and messages: handoff.json from a node's run, the Conductor's intake, node_messages with a gap-free seq per project
  - MAN-5: projects, the task gate and leases: ProjectService, the node state machine, the planner's identity and stop registry
  - MAN-5 (D301) part 1: the planner's stop token reaches the spawned process (call_json_result, the one-shot plan, the stub)
  - m1, m4, m5, m7, m11: no replace on append-only tables, rule answers checked in decide(), expired stays expired, lazy imports in the nodes command, injection fixtures marked
  - M4: normalize_scope rejects names another file system reads as something else (trailing dot or space, colon, ~1 short names, Windows device names)
  - M1, M2, m6: a kill never leaves a node running and never fails open
  - F7: register D297 to D305 in the decision log, the diagram key and the traceability file; fix the amended lines of D264, D267, D269, D273, D279, D291, D294
  - F6 (D303): kill-all runs the stop ladders together (asyncio.gather); CLI and OPERATIONS wording (m2, m8)
  - F5 (D305): Plan.max_nodes counts workers only; reviewers come on top
  - F4 (D300): the plan gate's confirm threshold is 500 work credits (NODE_DEFAULT_CAPS), None means never ask
  - F3 (D298): tier 4 does not depend on the owner's folder access; the tool profile is split into sutra and github
  - F2 (D299): J2's builder tools are not a tier: grants get run_tools, commands is none or git_reads
  - F1 (D302): a node with no usable grant is held by the gate and never starts, not even as an ordinary task
  - docs: architect rulings D297 to D305 after phase 1 (design docs corrected, before phase 2 list)
  - MAN-4: kill switch and pause for multi-agent nodes (KILL and PAUSE files, node routes, nodes command)
  - MAN-3: node identity plumbing: CallTag node fields, task.json node block, SUTRA_NODE_ID, egress and usage names
  - MAN-2: grants, tiers, the Gatekeeper's rules and the audit and approvals store (pure code, not wired)
  - MAN-1: foundations for multi-agent nodes (inert): flags, migration v6, shapes, D253 to D296
  - docs: multi-agent nodes design for Sutra Pro (analysis, architecture, guardrails, decisions, build plan)
  - Release notes 0.6.3: the budget field and Priority's checked moves (D250 to D252)
  - Release: version 0.6.3 (pyproject, package, desktop package and lock)
  - D252: Budget (work credits) on the home screen too; on both pages it starts empty ("team default")
  - Sutra Pro: D248 touches the update check only; the STARTTLS context is vendored J2 code
  - D251: budget cap only when J2_BUDGET_CAP is set; every raise is the Requester's own; Budget field on the start page (P25, E25)
  - Sutra Pro: a trusted certificate may end a TLS chain (D248)
  - D249, D250: Priority's move is a workflow's id and its envelope (P24); engine prompts may differ from J2 via recorded patches
  - sutra-pro release-macos: step timeouts, notarytool timeout, verify tells 'no runner' from a build failure, optional arm64_runner dispatch input
  - Release: version 0.6.2 (pyproject, package, desktop package and lock)
  - D247: a run counts as ended workable only when it ended clean; open-items runs are never saved or reused (P23)
  - Patch P23: ended_workable is true only for a clean "Done:" end (D247)
  - Test: j2_flow_test.py follows audit row 9 (three assertions that pinned the old counts)
  - Artifact search says when work is from a run that did not finish; the Score cell's markup is unchanged where nothing is labelled
  - Test: library_audit_test.py, a regression block per audit row (59 checks); auto-pick also refuses a run that is here with no summary
  - Artifacts shelf: work from a run that did not end workable is marked, and feeds no new run (audit row 5)
  - Checkpoint: before audit row 5 (artifacts of runs that did not end workable)
  - Artifacts shelf: a business type that is only an output type's name is shown as "not recorded" (audit row 6)
  - Checkpoint: before audit row 6 (business type that is only an output type name)
  - Router and Library tab: an adapted template's score is its own coverage; a source's score is called "source match" (audit row 7)
  - Checkpoint: before audit row 7 (score of an adapted template)
  - Library tab: chips and header counts come from one count, and every decision has a group (audit row 9)
  - Checkpoint: before audit row 9 (Library counts from one source)
  - Patch P22 (D246): a real run's item covered by another workflow; the same rejection twice in a row stops the cycle
  - Test P21: compare the temp file's target as a path, so Windows' separator passes
  - P21: a host file's atomic-write temp file counts as the host file
  - Patch P21: the host's own run files written during a builder tools call are not the builder's writes
  - PR 2 renumbered: main took D243 and sync 8 is D244, so lifting D240 is D245
  - Builder tools on in live runs with the Claude CLI; sandbox where srt is (D244, supersedes D240)
  - Sutra Pro: the bundle test and the installer shortcuts name the Windows icon (D243)
  - Test: template_id_field_test.py, a template with an id inside a generic object validates a reply that uses it (128 checks)
  - Template library: the generic check is given only the generic's part of a section, inside its objects too
  - J2 sync 8: the engine runs J2 main ee659fb5 (#205 reuse fixes, #206 dry-run fix)
  - Sutra Pro: the refined blue woven-lotus Windows icon
  - Sutra Pro: the Windows icon is the woven lotus, Twitter blue with an ivory center
  - Sutra Pro: the Windows app carries its own icon; the Mac keeps the old Sutra's
  - Library: the four stored run templates' schema.json carry the version field; a run template asked for by name is its newest version
  - Test: auto_save_test.py for versions and the mock rule (41 checks); auto_reuse as it was before #207
  - j2.py (needs owner review): the chat line of a saved run template names its version
  - Template library: run template versions, no auto-save of a mock run, and the newest workable version is the one picked
  - Test: auto_reuse follows the run template a workable run now saves when it ends
  - SETUP: J2_RUN_TEMPLATES also saves a workable run as a run template when it ends
  - Test: auto_save_test.py, mock checks of the run template a run saves when it ends (24 checks)
  - j2.py (needs owner review): a run that ended workable is saved as a run template when it ends
  - Template library: auto_save_run_template, a run's run template saved once under its own name
  - The charter lists only built files; a charter file no workflow writes is a plan gap
  - Dry run record keeps its command and the real-folder check; charter follow-ups
  - Dry run never reaches the Requester's real folders (runs/j2-20261117-114654)
  - core-algorithm 0.21.0-doors: doors: in journals that opt in, the event door refuses a row on a fact the plan gives to someone else and a check with no try out, in words that say why; a look stopped for want of a place names the short doer (needs N1, N2, N3, stated by 0.20.0's own learn feature)
  - README: the reuse rules after the review of 17 Nov
  - Test: reuse_fixes_test.py, mock checks of the five review points of #205 (97 checks)
  - j2.py (needs owner review): a rework with no section yet gets no draft, never the source run's section
  - j2.py (needs owner review): the content door is told whether the source run ended workable
  - Template library: same_job only with J2_AUTO_REUSE, and the email, time and number shapes are in library-settings.json
  - Content door: a source run that did not end workable is build (source-not-workable), and the same job is held to the foreign-values rule
  - A template of another business with too few facts to compare is not adapted for a need that has facts
  - Test: auto_reuse (g) reads the law firm's Library tab as 6 created, 0 adapted
  - README: the four reuse rules of 16 Nov beside the content door
  - Business similarity counts both ways, a need with nothing to compare is adapted as before; auto_reuse test (d) follows fix 3
  - Settings: same_job_min is 0.6
  - Test: reuse_fixes_test.py, mock checks of the four reuse fixes (54 checks)
  - j2.py (needs owner review): the router is given the run's record of how similar each other business is
  - j2.py (needs owner review): the content door hook passes rework and the earlier documents, and a rework prompt carries the findings
  - Reuse fixes in the library: no reuse on rework, adapt on renumbering, fresh start for unrelated businesses, same-job match
  - Beta app beside the stable app, install and release scripts, and the AGENTS.md protocol (D242)
  - Release: version 0.6.1 (pyproject, package, desktop package and lock)
  - Team page from J2 133942b: Devansh's studio design on J2 main dee83d5c
  - J2 sync 7: the engine runs J2 main dee83d5c (Disha's #202 and #203)
  - Raw AI chat in the studio's type: Figtree words, Bricolage title, one button style
  - Settings & logs is a page of its own, with quiet status chips and no serif
  - Team page: one way to each thing beside the sidebar, navy instead of purple, no serif
  - Agent Org: the top of the chart reads Your org, no stray added tag, one link per team card
  - core-algorithm 0.20.0-learn: the learn feature reads what the algorithm did not learn: every check row with the checker's own words (a check failed, failed again, work handed out again, a judge's verdict), many kept records at once (the same block or thing in several records is one thing), and the plan beside the rows (a fact settled by another source than the one the plan names, or by a checker with no work out)
  - No sandbox by default: J2 runs the same on Windows, Mac and Linux
  - Team page from J2 9d0d424: Devansh's studio design with Kaivan's library shelves
  - Library shelves and a run's Templates tab in the studio's look
  - Tests: the data folder is absolute, so on Windows it carries the drive letter
  - Tests follow the sidebar's sections read and the agent view links; Agent Org CSS keeps the frozen sheet's classes
  - Agent Org: a team with an open question reads Needs your answer; the team page pill is navy
  - Tests, docs and fixes for the milestone layout
  - Agent Org page and Raw AI chat under Settings & logs
  - Inside a project: one Agent view / Simple view button; the level system is gone
  - Attention: Home shows what needs you, answered in place, and what just finished
  - Sidebar: Attention, Agent Org, My sections; finished projects show Done
  - Add sidebar sections store and GET/PUT /api/sections
  - Release: version 0.6.0 (pyproject, package, desktop package and lock)
  - Real-provider live chat test compares the reader's text (innerText), not textContent, which drops the page's line breaks
  - core-algorithm 0.19.0-reader: learning from past runs: a reader of the kept journal proposes what repeated and a repeated chain as one cheaper way; a yes and a hand-over file apply it
  - core-algorithm 0.18.0-handoff: work handed to a hand and confirmed by a separate checker, with tries: a step that is real work makes nothing true by itself, the row of the checker it names does
  - Batch 6: four word rules become fields the agents set
  - Streaming chat: final report (analysis, architecture, implementation, UX, test results, remaining work, handoff)
  - Batch 5: planner thresholds proposal for Rubak (no code)
  - Group C batch 4: Audit's findings by id; supersede, TBC and board by fields
  - Browser test of Stop watches the status node instead of polling for a state that can last one frame (the ticker no longer slows the stop down)
  - Plan: batch 3 live check, 4/4 pass
  - D238 names where the height rule lives
  - The chat-column height rule moves from the frozen j2-shell.css to sutra-panel.css (#sview>main, from 901 px), so the pinned sheet is untouched
  - Group C batch 3: Identity tags item kinds; Adaptation says what it asks about
  - Docs: D236 to D238 (what a reply says after reload, the lock and the ticker, the page's terminal frame, Stop, mode and width), diagram key, architecture note for ChatMessageOut.via
  - test_env_process: the SIGINT-obeyed test installs its handler before READY and allows a generous grace, so a loaded machine cannot turn it into a SIGTERM
  - The composer button is repainted in the same step as the reply settles (the stored reply's release repaints the bar and box at once), so it never says Stop beside a settled reply
  - A snapshot of a turn that still runs no longer undoes a Stop that was pressed: the page stays Stopping until turn.stopping
  - A terminal frame held while a snapshot was read is no longer dropped when the snapshot says nothing runs: a failed or stopped turn ends as that, with its error and settle map
  - Phone width: the mode and provider toggles and the attach link are 40 px tall, and the limits note is one line with the whole note as the link's title
  - The Ask directly / Plan with Sutra choice is remembered per chat across a reload (beside the draft, storage guarded)
  - The chat column stretches to the window at 901 to 1150 px: .smain gets a definite row, so the transcript is no longer a few lines tall
  - The header says which provider and model wrote a reply live, at settle and after a reload: the reply stores {provider, model} as a sibling key of its meta and ChatMessageOut.via carries it
  - A streaming code fence no longer ends with the newline of its last line, so it keeps its height when the closing fence arrives
  - A turn that failed before it wrote anything has no empty card of its own: the stored error line is its ending, and the earlier tries that failed are stored as a note so a reload says what the live page did
  - A tool still running when Stop was pressed reads Interrupted, live and after a reload: the stored ending (a Stopped note or an error beside the reply) decides, not only an error row
  - Copy and the stored text keep the text blocks of a multi-stage reply apart: a blank line where a tool or thinking block divided them (page and server)
  - A Stop cannot land between the accumulator feed and the publish: the port holds the live turn's lock from the feed until the events are handed on
  - core-algorithm 0.17.0-queue: choosing and telling: a queue ranked by impact, decision rows, problem styles
  - LiveTurn ticker: a checkpoint deadline counts only when a checkpoint is due (enough chars, a database), so a quiet stretch inside a text block no longer spins the loop
  - Group C 3c: a dependency must name a workflow of the run or a finished stage
  - STR-14: the live chat is on by default (SUTRA_LIVE_V1=0 goes back), a registry for block kinds, documentation (D234 to D235, architecture client notes, ui.md, ENVIRONMENT.md); older orchestrator tests run the legacy path explicitly
  - Group C batch 2: Coordination schedules from dependencies and writes
  - core-algorithm 0.16.0-ordered: order and evidence before an act: ordered side effects, data before cuts, rules per tier
  - STR-13: browser checks of the eight scenarios and the rest of the design's promises (lost terminal event, flag off, node panel, width, retry), screenshots, an opt-in real-provider check; a switch note is not a stop, a same-provider retry counts its wait
  - Plan: live release check cap raised to $100 (--cap 100)
  - STR-12: motion and scroll: motion tokens for the presence loops, a pill for the reply in progress, keep the reader's place, auto scroll while streaming, tests and a browser check of following, parking and returning
  - STR-11: Stop and Retry in the reply (named, disabled while stopping, one Retry per ending, a warning first when files may have changed), stalled copy with the real idle limit, a replaced try collapses at once
  - STR-10: one reply node painted from a model, live or stored: Fluid.paintText (append-only text, one node per code fence, highlight on settle), honest activity timeline, in-place settle, historical messages through the same model, browser tests of the eight scenarios
  - Group C batch 1b: Identity reads the stage answer; parse_decision is the mock's
  - Event data keeps its white space: a streamed piece ("the ", " price") was stripped on the bus, the page read "aprice" and re-read the snapshot at every boundary (D232); decisions D226 key entry and D227 to D231 for the client packages
  - Group C batch 1: Identity's forced decisions go to Identity
  - core-algorithm 0.15.0-refusals: what a department refuses and what it always asks: classes of action; always, ask, never; a child narrows
  - STR-9: composer integration: ChatLiveClient (snapshot, reconnect, polling, held reply, timer, cleanup), live-mode composer (client_id, one bubble, Stop in every window, Retry route), page wiring for Home and the node panel
  - STR-8: client core: chat.live intake (validate, dedupe, gaps, snapshot catch-up, chat.partial adapter) and the pure turn store with its state machine
  - D226: stop wins over a late result, ticker retry floor, chat freed before close
  - Free the chat before the live turn's close joins its threads
  - A Stop that loses the race with the provider result ends stopped with the text every tab saw, not done with the full text
  - Test: the real ticker stays quiet while a checkpoint write is slow
  - LiveTurn ticker no longer busy-spins while a checkpoint write is still running
  - core-algorithm 0.14.0-pagebuilder: the page builder: a goal in words returns a small department folder with its own page
  - Streaming chat: decisions D223 to D225 and backend implementation notes (what the real capture and the code changed)
  - STR-7: live direct chat routes behind SUTRA_LIVE_V1: idempotent send, interruptible Stop, snapshot, retry, ordered store, checkpoint recovery
  - STR-6: LiveTurn (seq under one lock, coalescer, heartbeat, snapshot), checkpoint store and migration v5, chat.live control event, live settings
  - STR-5: provider block events, BlockAccumulator, router route events, tool_kinds.describe, live ChatPort stream
  - core-algorithm 0.13.0-time: time as evidence: a clock adapter, windows, deadlines, a permission that runs out
  - core-algorithm 0.12.0-numbers: numbers and comparisons as evidence: bands, the cost of a step, a ceiling over runs
  - STR-1: capture real streamed turns through the connectors (--stream), scrubbed and audited; notes and fixtures
  - STR-4: secret-prefix hold-back redactor for live text
  - STR-3: attempt-scoped refs, client_id, superseded replies, ordered marker, recover_interrupted for any attempt
  - STR-2: one stop owner for a chat turn: CancelToken through ChatPort, Router and the connector, interruptible back-off, truthful chat_stop
  - Streaming chat design revision 2: resolve the design critique (stop token, attempt refs, secret-prefix hold-back, route events, settle deferral, idempotency order, partial adapter), D201-D222
  - core-algorithm 0.11.0-journal: memory across runs: a journal that replays, so a restart goes on where the last run stopped
  - Streaming chat: analysis and architecture, decisions D201 to D214
  - core-algorithm 0.10.0-addons: the add-on base (a version that only adds is new files; an edit version for the rest)
  - Real run items: own charter item, non-empty checks, approval is code's
  - Grant keeps Adaptation's plan; Decide for me answers only decisions
  - Real run: asked once the rest is workable; never Done: while pending
  - core-algorithm: 0.9.0-stop: a step that cannot run is a recorded outcome
  - Tests: the records harness waits for J2's reviewer thread before it copies a run (a half-written report.json made 20 tests read an empty file on Linux)
  - Tests: the new library lock test holds the lock with fcntl in a child, so it is skipped on Windows like its siblings
  - Docs: the as-built note of sync 6 records the verification run and the red tests fixed
  - Tests: fixture counts and the scrubbed environment follow the sync 6 capture; the wire test waits for J2's reviewer thread like the host (a race)
  - Folder reuse only from a source run that ended workable
  - Cleanup: views.py reads the form word from forms.py; the guard's PENDING entry is gone (D188 table 8 row 6)
  - Release: version 0.5.0 (pyproject, package, desktop package and lock)
  - Docs: D176-D200 in DECISIONS, the diagram key and README row v17, traceability, the as-built note of sync 6, doc updates
  - Tests: the Decide for me key is the eighth of ten task keys
  - Lane E note: what was built, the deviations, what the other lanes and the integrator must know, the decision texts as built
  - Tests: the type-name guard covers every engine and library file and seven names; J2's defaults are compared in a clean process (D188, table 8 rows 8 and 9)
  - Cleanup: one AGENT_PURPOSES, finished statuses read from the event vocabulary (D188, R-3, table 8 rows 10 and 11)
  - Cleanup: the project word table and limits are data, the type name and J2's form words have one owner each (D188, R-2 and R-3, table 8 rows 5 to 7)
  - J2 sync 6 (U4): the team's library page test reads the two shelves
  - J2 sync 6 (U5): the J2 fixtures captured at 1adb8ecd (6 of 81 change: the catalog, the library, the artifact lists, the render docs and the manifest)
  - Registry: read J2's gate, regexes and routes from J2 at first use instead of copying them (D188, R-1, table 8 rows 1 to 3)
  - Features: the chips "Run templates and auto-reuse" and "Content door", the reviewer flags on the extras row (E6)
  - Rehydrate: a follow-up counts as having decided about auto-reuse and takes no run template (D187)
  - Host: start the run from the run template the request names, say so when it was not used (D182)
  - J2 sync 6 (V): lane note with the decision texts D176, D180, D181, D190, D192 and the list for J2's maintainers
  - J2 sync 6 (V-tail): legacy flow test by three-way merge, EXPECTED.json for the new pin
  - J2 sync 6 (V-tail): diff of record decides the new files; the two content-door tests are carried
  - J2 sync 6 (V-tail): re-recorded goldens through the recorders, J2_RUN_BY and J2_PUSH_RUNS pinned
  - Lane L note: D185 and D186 as built, measurements, deviations
  - Seed sync proved on a sync 5 library; strict mode proved on mock runs of the vendored J2 with the reuse flags (J2 sync 6, D185, D186)
  - J2 sync 6 (U5): the lane note, decision texts as built
  - J2 sync 6 (U2, U3): run_templates_on from the team's effective settings, the say route reads the task setting's limits, the page reads effective_flags for implied rows
  - Reviewer: hooks.review_enabled, the host joins J2's reviewer thread with a cap and discards a late one (D179)
  - RunTemplate rows carry group and kind_shown (reuse_rows); the seed's run templates validate against RunTemplateBundle
  - J2 sync 6 (U4): views tests on the vendored tree: the team's shelf, the run template view, the catalog's new keys
  - Real-run checks: refuse an item any workflow in the plan covers
  - J2 sync 6 (U3, U4): the settings page rows and groups (37 rows), the fake backend answers run-template, say and the implied flags; route pins at 43 handlers
  - Seed sync: run templates, their folders and the renamed_from/adapted_from keys, still additive (J2 sync 6, D185)
  - Engine settings: the reuse flags, the reviewer pair, effective(), fixed J2_PUSH_RUNS and J2_RUN_BY, the two task-only run template keys (D177, D178, D182)
  - J2 sync 6 (V-core): vendor J2 main 1adb8ecd with patches P1-P19 (P19 new, P10 four writers)
  - Library records: reuse.json, the run template keys, provenance keys, RunHeader and RunTemplateBundle (J2 sync 6, D186)
  - J2 sync 6 (U2): run_template view, run_templates with run_template and reuse_rows, say with template and workflows, the team's runs folder per call, 43 handlers
  - J2 sync 6 (U3): J2_EXACT gains /api/run-template (35 exact paths)
  - J2 sync 6 (U1): the page is regenerated for J2 1adb8ecd; E20f is two edits, six root-absolute URL edits (E24a-f), 40 edits
  - Step 7 gap: an item only the real run meets is decided by its receipt
  - J2 sync 6: the design (D176 to D193, the lane plan) and the shared library design (D194 to D200)
  - core-algorithm 0.8.0-ask: a step may ask a person and wait
  - Docs: the open-source memory evaluation and the external software plan (Notion tasks)
  - Docs: step 9 results: fresh clone passes; browser suite fails at map_tab's home probe (open); live check 2/4
  - SETUP.md: the fresh-clone check also skips map_tab, left_bar and map_shapes (they read saved runs)
  - Step 9: SETUP.md for teammates: tested versions, installs, every .env line, builder tools and running for real
  - Step 8: delete the Documents viewer, unreachable since step 5, and the checks that only covered it
  - Step 7: a dry run on copies before the RUN code, with what it would create, change or delete
  - Builder guidance: never run a build on the Requester's own folders; code does that after approval
  - Step 6: folder runs save as run templates and are reused, not rebuilt
  - Docs for the content door and runs on Git; runs/ no longer ignored
  - Content door (J2_ARTIFACT_LIBRARY=1): a document section served from its source run, checked, refunded
  - Artifact library: spec and plan (content door, artifact search)
  - Docs: step 6 still blocked after Kaivan's merge; what his change fixed and the one ask left
  - Step 7: run for real, only on the Requester's exact approval, in the sandbox, writing one folder
  - Step 6a: no built-in folder type; a folder output gets a type the planner names for what it makes
  - The planner names a new type's form; code never picks one. Note for Kaivan in the plan
  - Hard-coding audit of remove-restrictions (since e8561663); C2's title; step 6a planned
  - Step 5 follow-up: group by what the run made, Preview its main output, final-attempt failures, C2 says code reran the test
  - One artifact view: every output file, its template, conditions and warnings; no Documents tab
  - Library page: the built page's frame takes its background from the theme tokens
  - docs: the fact-shapes row says why the patterns stay as data
  - Tests: sutra_library (the link, both shelves, no business value on the templates shelf, links both ways, the page)
  - Library page: the Artifacts and Artifact templates shelves, one three-tab view per item
  - Library: two shelves (Artifacts, Artifact templates), skeletons with charter slots, find_artifact and find_template
  - Library: a top-level library link to prototypes/j2/library
  - Tests, docs: the auto-reuse message and the inventory say what the tie-break and the slots are now
  - Docs: remove-restrictions plan, steps 6-9 and the standing rules from the founder
  - Docs: remove-restrictions plan and status, steps 0-5; steps 6-9 to be confirmed
  - Release check: the coffee shop brief gives its facts; only a workable "Done:" passes
  - docs: hardcoding inventory, library rows: fixed or kept, and why
  - Tests: library_cleanup and folder_reuse; fixture run whose output is a folder of files
  - Library tab: scope buttons and count lines come from the server's type data
  - Library: types, words and routing numbers are read from data; the generator decides, code checks
  - A missing capability becomes a planned script with its own test
  - docs: hardcoding inventory, copied unchanged from agent-tools
  - A guess warns, never blocks; "Assumptions to confirm" only when the template asks
  - First request on a new org builds: a work request is new_task, one thing is one assignment, no invented divisions; absolute data dir
  - One general path: every builder writes files with its tools; Adaptation, Priority, Coordination and Audit unchanged
  - Builders get Claude's built-in tools and the network by default; reads fenced to their folder
  - Release check: run the three release briefs live, each in its own process
  - J2 sync 5 (integration): decisions D160-D175, diagram key, traceability, shared docs, and the as-built note of record
  - J2 sync 5 (integration): the stdlib adapter's /library test follows whether J2's page files are found
  - J2 sync 5 (integration): the legacy flow test lists host types apart and ends the page blocks cleanly without J2's page
  - J2 sync 5 (integration): tests follow the re-recorded golden and the planner call before the first turn
  - J2 sync 5 (integration): route-table pin counts 34 names, bad output values in the orchestrator tests are shape-invalid, the traceability test counts 42 endpoints
  - Version 0.4.0
  - J2 sync 5 (integration): function-node goldens re-recorded by scripts/record_fn_golden.py
  - UI browser tests: the start page's choices and the Engine group's fields follow the engine's answer (D166, D169); note the measurements
  - J2 sync 5: a timed-out model call ends the run with code timeout (P8 reports CallTimeout's code), the crash test names CallTimeout
  - J2 sync 5 (E4): the lane note with measurements and what the integrator must know
  - Lane U: a grep test that the code reads types from data, and the lane note (D166 to D173)
  - Rehydrate and the function-node checks read output types from data, and a run with no type is refused cleanly (D167)
  - J2 sync 5 (E tests 7): the golden's run list has label and form
  - J2 sync 5 (E tests 6): host tests for an unknown pinned type and a run with no type
  - J2 sync 5 (E tests 5): contract pin for the builder time limit
  - J2 sync 5 (E tests 5): contract pin for the builder time limit
  - J2 sync 5 (E tests 4): project tests on the registered type; the entry's empty mock keeps the capability's own mocks
  - UI tests: the stand-in J2 and the pins follow J2's page and routes (timing, 38 fetch sites, titles, run-row label and form)
  - J2 sync 5 (V-tail): the diff of record names the new pin and its counts
  - J2 sync 5 (V-tail): exclusions of the diff of record (D161) and the lane note
  - J2 sync 5 (E tests 3): views tests for the 42 handlers, timing, docs by type and no-type runs
  - J2 sync 5 (V-tail): legacy flow test by three-way merge, EXPECTED.json for the new pin
  - J2 sync 5 (E tests 2): settings API tests (output_types, unknown output, builder_timeout, the type store), route pins 32, J2 artifacts() in library_item
  - J2 sync 5 (E tests 1): runlist rows, no-type runs, deliverable and workspace tests on the new registry; an unknown output pins nothing
  - UI: output choices and the builder time limit from the engine's answer, /api/timing, the 81 fixtures re-captured, the fake backend answers like the real routes (D166, D169, D173)
  - UI: regenerate the J2 page for cut-off/2026-11-12 with port_j2_ui.py (two files change, all 33 anchors match)
  - Tests: the document-generic entries and the reply-repair outputs read from J2's data
  - J2 sync 5 (V-tail): re-record the seven prompt goldens and the API shape golden from 1d537295
  - Library: retire the J2 section-model mirrors, name output types by shape, catalogue the new run files (D171, D172)
  - J2 sync 5 (E1 tests): registry tests on the P18 hook, a grep test for type names, the lane note (draft)
  - J2 sync 5 (V-core): llm shim timeout and CallTimeout, DataPaths.types_dir, features
  - J2 sync 5 (V-core): vendor cut-off/2026-11-12 (1d537295) with patches P1 to P18
  - J2 sync 5 (E3): views read the types; /api/timing; run rows with label and form; a run with no type
  - J2 sync 5 (E2): output names by shape, builder_timeout setting, output_types in the settings answer, no type at start
  - J2 sync 5 (E1): the project output is a host-registered type with its text as data; no default output type
  - J2 sync 5: the design (decisions D160 to D175, the patch verdicts, the lane plan)
  - Sutra Pro 0.3.3: version in pyproject.toml, sutra_app/__init__.py and desktop/
  - Docs: decisions and diagram rows of the three 0.3.3 lanes in order (D157, D158, D159; v13 to v15)
  - docs: D158 and the P033 reply-failure note
  - fix: function replies are read, not refused, for a PJ-n rubric id, a text over its cap (cut, RECOVERED) and J2's check shape in an atom verdict
  - test: the real engine process and the real app show what each atom produced (D157)
  - run blockers batch 3: A8, A9, A10, A12, A14 from the hardcoding inventory
  - run blockers batch 2: A4, A5 from the hardcoding inventory
  - run blockers batch 1: A1, A2, A3, A6, A13 from the hardcoding inventory
  - docs: inventory of places where code decides instead of an agent
  - Library: the 65 versions adapted for a different business are in families named for their own business
  - move_versions: stored versions move into the family named for their business; an old name and number still opens the moved version, and a number is never used twice
  - Route contract: allow the Raw AI chat routes and page, and the two studio calls the engine predates
  - Library: the two Thread Filter versions made by run j2-20261112-150036 are Flow Pilates Studio Filter v1 and v2
  - A template adapted for a different business is a new family named for the run's business (J2_AUTO_REUSE=1)
  - App layout: a project sidebar on every page; the Simple/Manager/Debug switch moves into each project
  - j2.py (needs owner review): with J2_AUTO_REUSE=1 the router is told which run template the run follows
  - Nearest template, on equal similarity: the same business type as the run, then the run template's own section, then the newest version
  - Library: templates of the live auto-reuse run (Flow Pilates Studio, j2-20261112-150036), and its use of the Iron Grove Fitness run template
  - agent-tools step 3: the folder build path, its checks, the sandboxed test rerun
  - Team page: re-port J2's studio from b2d70b58 (the owner's restored design)
  - Brief: Flow Pilates Studio (PRD, HLD, LLD and website, no run template chosen, J2_AUTO_REUSE=1)
  - Test auto_reuse: the match formula, a pilates brief picks the yoga run template, a law-firm PRD is adapted from the nearest templates, an empty library creates, flag off unchanged, the Library tab
  - Library tab: an auto-picked run says "Auto-picked run template <name> (match 0.xx)", a run with no similar one says "Built from scratch", and each adapted row names its source
  - j2.py (needs owner review): with J2_AUTO_REUSE=1 the name of an adapted template stays out of agents' prompts
  - j2.py (needs owner review): J2_AUTO_REUSE=1 picks a similar run template once the first charter is written
  - Auto-reuse in the library (J2_AUTO_REUSE=1): run templates scored against a charter, and the nearest section template adapted before one is created
  - agent-tools steps 1 and 2: tools through J2Run.call, the agent form as data
  - Test: Debug's Raw AI chat button opens the viewer (or says no team has run yet)
  - Front door in the studio look: plain words at Simple, progress and questions in place, straight to the team studio
  - J2 studio: restore Devansh's own design (demo-a and fork-studio)
  - Library tab: filter chips (All, Created, Adapted, Reused, Generic, each with its count) and a scope toggle (All, Documents, Website) for a run started from a run template; the choice is kept in the URL
  - agent-tools step 0: builder tools in llm.ask, behind data and settings
  - Front door: Raw AI chat opens the viewer for the working team; a team at work shows once (In progress, not also Done)
  - sutra-pro: one front door for Home, and a Simple / Manager / Debug level
  - Add the Raw AI chat debugger view for a team's run
  - Design: multiple orgs as one data folder per org (phase 2 plan)
  - Document builds keep every section they own; ids-unique reads only owned sections
  - Reviewer report after the result is shown; J2_DELAY defaults to 0
  - Reuse counts: the page group is keyed "pages", so the library module names no type
  - Tests: reuse_display (counts by code; the Library tab of a run from a run template, of the saved live run, and of a run without one)
  - Library tab: a run started from a run template shows the template, its counts and the generator calls; the run template page lists the runs that used it
  - Checkpoint: before the reuse display on the run's Library tab
  - Tests: the flag-off comparison is against main after PRs #189 to #191 (1d537295)
  - j2.py (needs owner review): a partly selected run-template stage is not re-asked for the sections left out, behind J2_RUN_TEMPLATES=1
  - Library: templates of the two live runs from a run template (Iron Grove Fitness, Rhythm Room Dance Studio), and a run template from the first
  - Checkpoint: before collecting the two live runs into library/
  - N6 sources numbers from stated ranges and the run's approved documents
  - Test builder_inputs: depended-on sections in full, other sections by manifest, cuts noticed and logged
  - Builder inputs: files at 20,000 characters, cut with a notice, an event and input_cuts.json; depended-on sections in full
  - llm.can_read_files: no provider can open files (claude-cli --tools "", the APIs send no tools)
  - Run templates: test for a stage added beyond the template; both briefs use the live-made template
  - j2.py (needs owner review): the whole run template plus the stages the brief asks for beyond it, behind J2_RUN_TEMPLATES=1
  - Checkpoint: before go-live changes (stages the brief asks for beyond the run template)
  - Test deliverables_generic: the new-type spec still names its sections; only the workflow field is gone
  - Planner's type list shows no sections: the type is chosen first, its sections come after
  - Registered workflows keep their kind; the charter refusal names the chosen type, not "the site"
  - adaptation.md: a proposal states its kind (build | audit) and, for a document, its sections
  - Briefs: Iron Grove Fitness (whole yoga run template) and Rhythm Room Dance Studio (PRD and HLD workflows only)
  - Checkpoint: before part 5 (new briefs)
  - Tests: run_templates (build, a mock run from a template, selected workflows, flag off, the page)
  - j2.py (needs owner review): names of run templates and their section templates stay out of agents' prompts
  - Run templates: an adapted version made before is reused; neutral label for agents; Use buttons are links
  - Checkpoint: before part 4 (tests)
  - j2.py (needs owner review): a run started from a run template, behind J2_RUN_TEMPLATES=1
  - Router: a run template's section template is the first candidate; fix workflows marked in run templates
  - Checkpoint: before part 3 (run templates used in a run, behind J2_RUN_TEMPLATES=1)
  - Library: run templates listed first, opened by stage, and used to start a new run
  - Checkpoint: before part 2 (library UI for run templates)
  - Run templates: RunTemplate model, run_template_from_run and the three templates built from saved runs
  - Checkpoint: before part 1 (run template model and build)
  - docs: word-based decisions left in j2.py, with the field that would replace each
  - Validator reads sections and kind as fields, never words
  - A run saved before its type was chosen opens: saved_def(None) is empty, not a lookup
  - Test chat_panel: pin its long-message run; the newest one moved with every saved real run
  - Validator keeps or matches a document workflow's sections, asks once for unwritten ones, and lets a review section through
  - Deliverables plan: document types list their sections; a workflow serving one names the sections it writes
  - Test doc_unchanged: its runs use the fast check fakes, so the golden holds with --browser
  - Tests: output_tags and missing_run_endpoints read /api/docs's new shape
  - Test: the library page's groups are every artifact with a template (the report type too)
  - /api/docs lists the documents a saved run asked for, written or not, as a live run's docset
  - find_chrome reads CHROME_PATH after J2_CHROME
  - Registered workflow's ownership line names its sections in words, not another workflow's id
  - Validator splits a heading check whose target is a list into one per heading; a list is never a heading
  - Documents tab lists every document-form type; a run whose local type was deleted still opens
  - Tests: generic_source replaces generic_drift; new_type_models; doc_type_names reads the templates
  - A new type gets a complete, checked generic.json; data-only document types build from data
  - j2_agent_views: document types, their files, the page type and the style guide come from types.json and the templates
  - generic.json is the source: models, rules and rendering are built from it
  - j2_types: one loader for a type's generic.json (document template, style guide, every templated name)
  - Tests: local type store, recommended practice, fix sections, run list labels; four tests robust to local types
  - Run list: each run's type label and form icon, local types too; a new type's Map link lands on its Artifacts row
  - Document fix workflows name their sections
  - Recommended practice per type: labelled good-practice lines, allowed only by a type's data
  - j2_types: types a run makes go to a local, git-ignored store; --promote moves one into types.json
  - Server and tests with no type before the first message
  - realization_test: runs checked without a message choose the website first (no type is chosen before one)
  - team.md and builder.md: the job is the deliverable asked for, not the website
  - UI names the run's page by its type; test a second page type made of data only
  - Artifacts and Map find the page by its type's form, not the name work:website
  - No hidden website default: a run has no type until the planner (or J2_OUTPUT) chooses one
  - No minimum price for a multi-section workflow without a rate card
  - Plan-field auto-fix names the page file from data (PAGE_FILE), not "index.html"
  - Tests: SAVED_RUNS_GOLDEN checks re-recorded for 8 saved runs (the state's website rubric carries the new R-6 text; same hashes with the old text)
  - Tests: tap_dense, planner_conditions, types_constants; DOC_RUN_GOLDEN docs-then-site re-recorded (R-6 and tap-targets text)
  - Rules told up front: dense tap targets at 24px; the realization planner gets the necessary conditions
  - Tests: builder_time_limit, builder_context_trim, timing_records
  - Builder speed: time limit, trimmed builder context, timing.json in Run settings
  - llm: a call time limit (CallTimeout) for claude-cli, the Anthropic stream and Gemini
  - realization_test: an unknown #hint-section is now a create constraint, not a rejection
  - Tests: validator auto-fixes (target, step, plan fields, human_output) and the two check methods
  - Validator fixes small things itself instead of rejecting, logged in autofix.json
  - Checks: element-count counts a script-built page once rendered; grep-count counts the markup only
  - Validator constants from artifacts/types.json: check types, expect kinds, item parts, page file; page-form checks replace "website" branches
  - Tests: goldens of the one path; report type made of data
  - UI: no screen text assumes a website
  - One path: J2_GENERIC removed with the old code
  - Types are data only: template pointers, no plan.md, a report type
  - Tests: forms_and_new_types; check_deliverables marks new types
  - J2 builds any type by its form; new types on the fly (J2_GENERIC=1)
  - Planner: propose a new type when none fits (J2_GENERIC=1)
  - Forms in data: page and document (J2_GENERIC=1)
  - Per-section atom check: a target that names the section counts
  - Tests: realistic document planner answers; tools/check_doc_plan.py
  - Document planning for a real model (J2_GENERIC=1)
  - Document pricing parts and id prefixes as data (J2_GENERIC=1)
  - Tests: doc_plans_generic, Deliverables row, doc_unchanged plan mask
  - Artifacts > Run plan: Deliverables row
  - Document plans from the template, not the fixed plan (J2_GENERIC=1)
  - Section names from the template library (J2_GENERIC=1): j2_types, types.json
  - tools/check_deliverables.py: Adaptation's deliverable choice on 10 briefs
  - docs: D157, a work atom records what its turn produced and the card shows it
  - ui: the Result block of an atom's card shows what the atom produced and the reply the model gave (D157)
  - docs: D159 (usage by purpose, which builds what D145 planned), its pill and key label, the two rows of the sync 4 note, the design and operator documents
  - server: the atom store scrubs the words and the reply of a turn before it stores them (D157)
  - test: the Agents tab in a browser says "judging N calls, $x" and "questions N calls, $x" under an agent's usage
  - test: the fake backend serves usage.by_purpose and the summary's window as the real routes do
  - engine: the function-node layer records what each turn produced and the reply it got (D157)
  - 0.3.3 usage: the console draws "Usage by purpose" under the table by team, in the owner's words
  - library: an atom can carry the last reply of its turn (D157); Seen hands over what a turn produced
  - 0.3.3 usage: the Agents tab says "judging N calls, $x" and "questions N calls, $x" under an agent's usage
  - 0.3.3 usage: GET /api/ops/usage carries the usage by purpose of its period (purposes), the dearest first
  - 0.3.3 usage: every row of GET /api/teams/{dept}/agents names the agent's calls by purpose (usage.by_purpose)
  - 0.3.3 usage: UsageStore.summary and GET /api/usage/summary group by purpose, and every grouping takes a window (since)
  - Test: deliverables_generic (step 3)
  - Stages from the planner's deliverables (J2_GENERIC=1): j2.py, adaptation.md
  - Planner chooses deliverables (J2_GENERIC=1): j2_realization
  - Sutra Pro 0.3.2: version in pyproject.toml, sutra_app/__init__.py and desktop/ (package.json and its lock)
  - 0.3.2 fix: the attention pill no longer covers the catalog of the library page from 901px (the page keeps room for it under the card)
  - test: a test server no longer rewires the logging of the whole pytest process, and test_logsetup starts from the app's own
  - test: the driver names what covers a click with the card it is in
  - test: the browser tests of the real app follow it: the welcome card of a new folder, the healed token, the studio team page
  - test: test_agent_ask.py uses the fake's own POST /api/ask instead of a stand-in route it no longer reaches
  - test: test_home.py follows the Home page of 0.3.1 (what it reads on load, the rail, the 31 engine settings)
  - test: a browser click waits for its target to hold still and be on top, and says what covers it
  - test: the fake backend serves the notes and the pill of every chat as the real routes do, so no test announces their 404
  - 0.3.2 fix: the library page of a team no longer draws an empty "Needs you" box (J2's `.needs{display:flex}` beat the `hidden` attribute)
  - 0.3.2 fix: the links of the console's header sit inside the header at 480px and under (the nav no longer shares a class with the chat's pill of new messages)
  - docs: the attention note says where the pill rides at 900px and under
  - 0.3.2 fix: the attention pill has a row above the header of the console at 600px and under
  - 0.3.2 fix: the attention pill has a row of its own above the Needs you box of the Detailed view at 900px and under
  - Docs: G20 says every decision D1 to D156 is in the diagram, and the new test is in the traceability row of the diagram rule
  - Test: every decision of DECISIONS.md is in decisions.json, and every id there is a decision (tests/test_diagram_decisions.py)
  - Diagram: D105 to D115 in the key and on their boxes (the key jumped from D104 to D116), the v12 row of the README
  - LLD on data (J2_GENERIC=1)
  - HLD on data (J2_GENERIC=1)
  - PRD on data (J2_GENERIC=1)
  - Website on data: rubric and essentials from the loaded type (J2_GENERIC=1)
  - Sutra Pro 0.3.1: version in pyproject.toml, sutra_app/__init__.py and desktop/ (package.json and its lock)
  - 0.3.1 fix: the Settings text of the template_library flag says what the catalog's "By run" list shows while it is off
  - 0.3.1 fix: the attention pill and the status pill of an atom card no longer share one set of rules
  - 0.3.1 fix: the stop ladder signals a process only after it has read its command line (D156)
  - Step 1: the website defined by data, behind J2_GENERIC=1
  - J2 sync 4 fix: the live state of a run the engine before sync 4 made gets its studio block, so the Simple view shows its parts
  - J2 sync 4 fix: the attention pill rides in the team strip of the Simple view, clear of every control of J2's studio
  - Tests: artifacts_groups, artifacts_tree and agent_views pass again
  - J2 sync 4 (G2): engine.md 7.1, a blank line between the route table and the sentence that follows it
  - J2 sync 4 (G2): the sync note records what lane G ran and what no lane ran
  - J2 sync 4 (G4): version 0.3.0 in pyproject.toml, sutra_app/__init__.py and desktop/ (package.json and its lock)
  - J2 sync 4 (G2): docs/design/j2-sync-4.md is the as-built note of record; the analysis document goes
  - J2 sync 4 (G2): the design documents and the operator documents say what was built
  - J2 sync 4, V: live verification note (pin checks, real-data copy with the real claude ask, offline run, pages in the pane)
  - J2 sync 4 (G3): the traceability matrix at 41 endpoints and 155 decisions
  - J2 sync 4 (G): ENVIRONMENT.md gets the J2_DECIDE_FOR_ME row and says eight task keys (D18 amended, label 8)
  - J2 sync 4 (G1): the pills of D136 to D155 in decisions.json, the diagram README row, gen.py sizes its key
  - J2 sync 4 (G1): DECISIONS.md D136 to D155, as built, and the D91 amendment
  - J2 sync 4 (integration): the attention pill rides above J2's Chat button; the studio's team-rail link is darkened so its known contrast gap goes
  - Tests: step 0 safety net for removing hard-coded output types
  - J2 sync 4 (L): the as-built note of lane L (docs/notes/J2S4-l.md)
  - J2 sync 4 (V0): docs/notes/J2-DIFF-OF-RECORD.md (the report before and after the sync, the exclusion table) and J2S4-v0.md
  - J2 sync 4 (L2): EXPECTED.json and the legacy tests follow prototypes/j2 at 025e265c
  - J2 sync 4 (L1): studio_views calls views.view_page; realization_test takes J2's new check
  - J2 sync 4 (V0): a long check output keeps its last line, the summary of vendor_j2.py --check
  - J2 sync 4 (V0): the mock and build-on-run exclusions cite VENDORED.md's updated 'Not vendored' text
  - J2 sync 4 (V0): the default label is the commit VENDORED.md names while the folder is the one HEAD has (pin-agnostic)
  - J2 sync 4 (V0): the doc-image exclusion names J2's studio screenshots too
  - Tests: test_engine_finish.py drops its fixture that added j2_agent_models and j2_agent_views to the host test's module list (the list holds them, and j2_studio, since lane A)
  - J2 sync 4 (V0): tests/engine/test_j2_scope.py, the classifier on a synthetic tree and the real prototypes/j2 (work in progress)
  - J2 sync 4 (B): the as-built note of lane B (built, the Decide for me design for lane G, measured, left)
  - J2 sync 4 (E3): the as-built note of lane e3b (docs/notes/J2S4-e3b.md); the run list test says what it checks; a neutral id in a capture test
  - J2 sync 4 (B4): the route-table contract lists the team's library page among the UI's pages
  - J2 sync 4 (B1, studio): test_engine_spec pins decide_for_me (the 32nd setting, the 22nd editable one, J2_DECIDE_FOR_ME) and the eight task keys
  - J2 sync 4 (B2): the project report is a row of Artifacts' Documents group with its three tabs, proved on runs made by the host; a website run and a PRD run get no extra row; a test capability's report is listed with no code
  - J2 sync 4 (E3.2): the panel mount page's stand-in static tree has the two scripts it loads (chat_scroll.js, chat_draft.js)
  - J2 sync 4 (B1): route-level tests that a data folder holding a library shows its templates through /api/library and /api/catalog, with the environment put back
  - J2 sync 4 (E3.3): the smoke walk and the visual matrix on the studio page (Detailed view button, announced pill 404, one named contrast gap)
  - J2 sync 4 (E1): the as-built note of lane e1 (docs/notes/J2S4-e1.md)
  - J2 sync 4 (E3.3): the dept page tests on the merged studio page, rail strip, library route and panel css (one known red: the attention pill covers the Chat button)
  - Tests: the lists of vendored modules that a test or the fn recorder re-imports hold j2_agent_models, j2_agent_views and j2_studio
  - J2 sync 4 (B4): the shape golden recorded from J2's own server with the studio routes; the views test covers the 41 handlers, the ask and settings views, the library read per call and the stdlib adapter
  - J2 sync 4, E2: browser tests of one transcript and the output choice on the real page; the as-built note J2S4-e2
  - J2 sync 4 (E1.2): motion_css.test.js records what J2's generated sheet does instead of forbidding it
  - J2 sync 4 (B1, studio): the route-table and settings contracts name the 41 handlers, the page's 33 exact names and 5 prefixes, and the eighth task key; the task service's send_setting is tested
  - J2 sync 4 (E3.3): the dept page tests follow the studio page (views, both strips) and cover the new parts; the fake can refuse one question
  - J2 sync 4 (E1.2): test_shared_css.py guards which sheet styles which page (D138)
  - J2 sync 4 (B1, studio): tests of the Decide for me switch (command, state, inbox kind, host) and of the new routes in the route table
  - J2 sync 4, E2.3: sutra-panel.css for the studio page: strip, output choice, archived controls, bubbles, motion (D137, D138, D139, D122)
  - Notes: J2 sync 4 lane A as built (what was built, measured and left)
  - J2 sync 4 (E1.3): test_dept_page.py runs the ported page under its team in node (the library page, E20)
  - J2 sync 4 (B1, studio): the adapters for /api/record, /doc/<name>, /view and POST /api/settings; DeptCommands.settings and the inbox line; send_setting in the task service
  - J2 sync 4 (E1.3): /d/{dept}/library serves the shared template library under the team (D141)
  - Vendored J2: patch P16, Decide for me adds its key to settings.json and no longer replaces the file the host wrote there
  - J2 sync 4 (E1.1): E23 drops the studio's Google Fonts injection; 33 page edits
  - J2 sync 4 (B1, studio, WIP): the views record, doc, view and settings; the library read per call from the data folder; decide_for_me setting, task key and inbox kind
  - Notes: J2-SYNC-4 (the capture, the fixtures, the goldens and the page render tests as built) and J2S4-e3a (built, measured, left)
  - J2 sync 4 (A3): as-built note of the recorders and goldens (what moved, what the studio delta moved, which tests stay red)
  - J2 sync 4, lane C: the as-built note (built, measured, deviations, what is left for others)
  - J2 sync 4 (E1.1): test_port_edits.py states the 32 edits of the studio page
  - Tests: a host run in strict records mode accepts the late judge and Decide for me; the Document generics load through the library models
  - page_render.test.js: the page ported from prototypes/j2 @025e265 matches J2's 25 goldens; tests for E2, E5, E7, E20, E21, E22 and the finish card
  - J2 sync 4 (E3.2): the fake backend and its tests follow the capture names of the studio (record, view, doc) and pass
  - J2S4-d2 as-built note: the finish steps built, measured, shared edits, and D3 and D4 left
  - J2 sync 4, E2.2: the Ask box is for a live function's chat; browser tests of the Ask mode (D148)
  - J2 sync 4 (A3): function-node goldens re-recorded with the engine vendored from prototypes/j2 at 025e265c
  - Tests: strict records mode over a late-judge run and a Decide for me run; settings.json is catalogued; a workflow's version may be 0
  - J2 sync 4 D1: as-built note of the seed sync (built, measured, left)
  - J2 sync 4 (A3): prompt goldens: the agent_answer scenario (j2_agent.answer), re-recorded from prototypes/j2 at 025e265c
  - J2 sync 4 (A3): shape golden: enums collapse to enums.*; recorded from prototypes/j2 at 025e265c
  - C4: the ask port end to end on a real mock run, over the real router and the fake claude and codex (D147 to D149)
  - Tests that the finish steps made out of date: project.json is now the agent-views form, site/sections/ holds agent JSON (D143)
  - Tests: late judgements in realization.json (a real forced-failure run and hand-built entries) are accepted, closed and bounded
  - WIP C4: the end-to-end story of asks on a real mock run (draft, not yet run in this form)
  - J2 sync 4 (E3.2): the fake serves the studio routes (record, doc, view, settings) and its tests are written (WIP, not yet run)
  - Fixtures: re-captured from prototypes/j2 @025e265 (80 files): the Studio view's records and pages, the new goldens
  - J2 sync 4 D1: tests follow the start-up sync that seeds a data folder with no library
  - WIP J2 sync 4 D1: the start-up sync seeds a data folder that has no library, as the design says
  - Tests: the deliverable card test writes its report as bytes (a Windows text-mode write turned CRLF into CR CR LF)
  - feat(core-algorithm): 0.7.0-handlers -- action-handler registry; constructor and artifact effects out of the kernel (M2, M3)
  - J2 sync 4 (L1, step 2): the flow test follows prototypes/j2 to 025e265c (the studio redesign)
  - J2 sync 4 (e3a): the capture script follows the new pin (Studio view records and pages), and its tests and stand-in J2 move with it
  - J2 sync 4 (A2): records accept the late judge and Decide for me (judge, auto_label, LateEntry, settings.json); a workflow's version may be 0
  - J2 sync 4 (E1.1, re-pin): the page is ported from prototypes/j2 @025e265 (the studio): 32 edits, regenerated; SutraCtx knows the studio's routes
  - J2 sync 4 (V0): build_workflow.js takes the J2 folder from the plan or SUTRA_J2_CHECKOUT, with no default under a home folder
  - J2 sync 4 (V0): scripts/j2_diff_of_record.py, the standing difference of record between prototypes/j2 and sutra-pro
  - J2 sync 4, E2.2: the Ask mode of an agent's chat box, the ask lines, both team chips, no unread dot for a question (D147, D148)
  - Finish steps tested on this tree's own mock runs: agent files before run.ended, catalog under the library lock (D142, D143)
  - AgentAsk: a function's answer is a turn of its own agent session, through one port (C2, D147 to D149)
  - J2 sync 4 (B4, part 1): the shape recorder takes an extraction of prototypes/j2, records J2's routes (runlist and changes included) and the POST ask; no patched section
  - J2 sync 4 (L1, step 1): the pinned J2 flow test merged into the legacy port
  - J2 sync 4 (A1b): re-pin prototypes/j2 to 025e265c (tree 21c67045); j2_studio.py joins the code modules (208 files)
  - Release 0.2.1: the project run says what the team may do, shows its report in the chat, and continues from the earlier report
  - J2 sync 4 D1: tests of the seed sync (D144) on the shipped seed and on seeds made by hand
  - J2 sync 4 (E1.1): test_port_edits.py states the 28 page edits, the seven outputs, --commit and the frozen sheet
  - Fixtures: re-captured from prototypes/j2 @00efb17 (61 files): the new routes, six feeds and six answers, the new goldens
  - J2 sync 4 (E3.2): the fake backend takes the new routes (WIP, its tests follow)
  - J2 sync 4, E2.1: output_pick.js and function_chat.js with their node tests (D139, D148)
  - Tests: no blank line at the end of test_engine_deliverable.py
  - J2 sync 4 (e3a): the capture script takes an extraction of prototypes/j2, captures the new routes, feeds and answers
  - Docs: decision D135 (honest capability text, the report in the team's chat, follow-up continuity), the project-work note and the live check
  - J2 sync 4 (B3): POST /api/ask through DeptCommands, the AgentChatTurn port, and next_run in the engine settings (D139, D147)
  - J2 sync 4 (B2): Capability.documents and capabilities.documents, the report row of an output (D146)
  - J2 sync 4 (B1): the five new views, their adapter rows and the stdlib rows; HANDLER_COUNT 37, PATCH_VIEWS gone
  - Library fixture builders: an extraction of prototypes/j2 is required, there is no default path
  - J2 sync 4 D1: config sync-library prints templates, versions, provenance, runs and what it left alone
  - J2 sync 4 (E1.1): port_j2_ui.py applies the 28 page edits to prototypes/j2 @00efb17 (D137); the page is regenerated
  - J2 sync 4 D1: the seed sync adds new versions, provenance and runs to an existing library, never overwriting (D144)
  - J2 sync 4 (E1.3): SutraCtx knows J2's 30 routes, the team's page path and its library path (D140, D141)
  - J2 sync 4 (E1.2): Home and the console keep a frozen copy of the previous J2 style sheet (D138)
  - Run end: the guarded finish steps (agent_views, catalog) and the one call in Host._conclude (D142, D143)
  - J2 sync 4 (A1): vendor prototypes/j2 at 00efb179 (207 files); P13 retired into engine/runlist.py; P15 on the seed index
  - ChatMessageOut.ask: which part a line plays in a question to a function, read from its src_ref (C3, D148)
  - Router: a pick the caller resolved (RouteContext.pick) decides for a call of a session, and agent_chat is a governed purpose (C1, D149)
  - Project work: Audit can run the git reads that "check every claimed change with git diff" needs, and builders do not fence their whole reply (D135, part 4)
  - J2 sync 4: the analysis of prototypes/j2 against the vendored J2, and the design (D136-D151, lanes, verification matrix)
  - feat(core-algorithm): 0.6.0-order -- generator emits step prerequisites and plan edges; website domain (case 28); kernel unchanged
  - feat(core-algorithm): 0.5.0-standards -- a standard as a rule over adapter evidence (cases 25-27), kernel unchanged
  - feat(core-algorithm): 0.4.0-shrink -- learning block out of the kernel into reflection.Learner (move-out M1)
  - Project work: the team chat shows the finished report, folded when long, with the changed files and Open the full report; the done card gets Open the report (D135, part 3c)
  - Project work: the finished report is posted once to the team's chat, with the changed files and the way to the whole report (D135, part 3b)
  - Project work: the engine host records what the run delivered and which files changed in the owner's folder (D135, part 3a)
  - Start page: examples the backend really makes (website, PRD, design docs); 'product spec' and 'launch plan' became websites
  - Test: the team card shows the five teammates and no backstage roles
  - Top bar: a labelled New project button; the team card drops the backstage roles
  - Handoff baton: no timers where the page is rendered without a browser (fixes the atom cards render test)
  - Studio: ghost slots for parts still to come, and a pencil sketch that draws itself while a part is made
  - Studio: handoff baton and Parked / Resumed teammate states
  - Activity log and cards: only the five teammates' lines, no backstage roles
  - Map: a finished run's unmade parts say 'Not made in this run'; test reads the new waiting line
  - Studio centre: YC polish for the frame, the map, question cards and the finish
  - Theme: button highlights as a token (--s-hi); the last two raw colours use theme tokens
  - Studio top bar and rail: YC polish (status pill, segmented meter, toggle pill, live step list)
  - Start page: YC-style polish (live team pill, typing composer, kind icons, how-it-works strip, recent rows)
  - Asha's card: only what Asha did; no backstage roles in her lines; saved runs don't say 'waiting'
  - Studio: the output is the map (Devansh's look), one question place, YC accent
  - Project work: a follow-up is given the earlier report, so "where are the changes" is answered from it (D135, part 2)
  - Project work: the folder text says what the team may do, not only what an agent's own tools do (D135, part 1)
  - Phone: a person's card opens the Detailed view (mid-run on a phone it had no way in)
  - Tests: three assertions that only hold on POSIX (file modes, path separators) are portable
  - A deliverable's record: "Open it here" closes the drawer (it stayed open over the output it opened)
  - Top bar meter: the bar fills by parts done, as its label says ("8 of 8 parts" showed a bar 60% full)
  - Team talk: a line follows its name in lower case ("Mira finished the menu", not "Mira Finished the menu")
  - docs(core-algorithm): 0.3.0-implementation -- proposal-only implementation generator (plan to workflow shape, atoms, scaffold, page)
  - Asha's messages: the render check's findings in plain words (no "JS error: Uncaught SyntaxError ..." in the Simple view)
  - /view: an image is inlined with its own media type (a saved run's image never showed; a JPEG or SVG came as text)
  - Decide for me: the switch follows the server after your click settles (another tab turning it off was never shown)
  - Output selection: repository words beat a follow-up; decisions D126-D134 and the project-work note
  - Studio look, refined from the YC inspiration board: warm neutrals, Fraunces and DM Sans, hairline cards, motion that says who is working
  - Integrate the three lanes: the watcher's live view is wired to the agents' sessions; contract, docs and workspace-default tests follow the merged routes and the none default
  - Decide for me: a second limit question finishes as it is, not the leave-out option that also says "as it is"
  - Team lines start with a capital ("One part coming up")
  - simple_redesign: the probe waits for a part's record (the drawer now reads /api/record)
  - Status line markup keeps id last (fresh_page_run reads an empty id="sstatus" on a fresh page)
  - studio_views writes its docs run to a temp folder, never runs/ (tests that walk every saved run would meet it)
  - Rehydrate: choices.json and node_context.json are run plumbing, never a follow-up's seed files
  - Phone dock fits 360px: smaller overlapping faces, a dot on Chat for a waiting question (map_tab caught the overflow)
  - Agent chats page: the pill with Default and its source chip, the note box, the Agents tab, the live row (D130-D134)
  - Team at work: a finished run's parts are one wide grid, not three columns with two empty
  - Studio screenshots in docs/ (start, building, a question on the work, team at work, an artifact's record, a PRD, Decide for me, phone, dark); a part at the very top keeps its person tag inside
  - Studio: a finished part is never a placeholder; extra output tabs only for deliverables beyond the site and the design documents (those have live tabs)
  - README: where the studio's data comes from (j2_studio.py, /api/record, /view, /doc, /api/settings); the drawer has no focus outline
  - j2_studio.py (studio/1): the studio's parts, people, team stream and records are built by the backend; the page only draws them
  - Fix: the realization planner crashed on a charter with facts to be confirmed
  - Tests and docs follow the studio: simple_redesign rewritten, decide_for_me and studio_views added
  - docs: add Core Algorithm department charter and extension lab
  - Start page and Settings: Let the team decide and Project work in the output select (port edit E19)
  - Project work output and the engine's own choice of output (D128, D129)
  - Vendored J2: patch P14, a single output is never swapped for the documents a brief names (D128)
  - Agent picks: the pill's one-select-at-a-time change keeps the other value while the provider stays (D131)
  - Steer: a note to an agent from its chat, read at its next call (D132)
  - Live view of an agent's work: AgentLiveCapability publishes agent_live.json, the watcher turns it into chat.partial (D133, WP9)
  - Agent sessions: a chat per agent per run, rolled at the agent's first event (D130)
  - Router honours an agent's pick: provider first, its model and effort, a visible fallback; AgentPicksCapability (D131, WP6)
  - Agent picks: schema v4, the pick cascade, check_choice, choices.json at start and on change (D131)
  - Engine capabilities: the registry, the workspace capability and GET /api/engine/capabilities (D126, D127)
  - Router folder policy: a call's tag says what it may do in the owner's folder, the owner's access caps it (D127, WP2)
  - Agent choices: an agents value that is not an object is refused
  - Agent choices: the shared Pick type and the choices file both sides read (D131 shape)
  - Docs: D125 states only what is kept, no routing; the engine inherits the folder later (D126+)
  - Working folder in the page: Choose folder, the access choice, the folder chip (D125)
  - Working folder: the owner chooses read or read and change, the project's instructions go with it (D125)
  - Studio: any deliverable the run lists gets an output tab (page, document, image, or readable text through /view); Team at work shows what the team made, each with goal, method, output and check; the studio's colours are theme tokens in the two token sets
  - Studio: parts map to documents through /api/docs; /view renders any listed artifact file (markdown, page, image, or text) for the output tabs; stopped vs crashed wording; phone top bar
  - Simple view becomes the studio: the work is the screen, the team is visible, Asha is the one voice
  - Decide for me: code answers the Requester's open question the way a click would, so the run keeps going
  - Document rows: a Map link to the PRD keeps landing on the Documents view
  - Document rows: a real ok mark, no Map node; the rail tests expect the Documents group
  - agent_views test: read the committed library for the templates, build with the CLI before planting the invalid JSON
  - Agent-readable views: the agent_views test, and the j2.py proposal for live runs
  - Agent-readable views, step 4: a document-level generic template per PRD, HLD and LLD
  - checkpoint before agent-readable views, step 4 (document-level generic templates)
  - UI (needs Disha's review): Documents group + audit rows
  - checkpoint before the UI commit (Documents group + audit rows)
  - Agent-readable views, step 3: audits as workflows, and the run's records in the agent's shape
  - checkpoint before agent-readable views, step 3 (audits as workflows, run records)
  - Agent-readable views, step 2: documents, the style guide and website sections; a Documents group in Artifacts
  - Agent-readable views, step 1: guides as Pydantic JSON (agent-views/1)
  - checkpoint before agent-readable views, step 1 (guides)
  - Design: build on a run (fork a finished run with a new brief through J2_CHANGE)
  - Tests follow the port: the template_line block order, the viewer's tab markup, and poll() stays the page's last line
  - Rail Library flyout: the Shared library row is a button like the other rows
  - Tests: the atom card's template_line block and the catalog pane are expected
  - Template viewer: the three Artifacts tabs; the shared catalog keeps its view and hides the Needs bar
  - One-on-one chat with every function, and a cleaner chat panel
  - Library catalog, part 5: "Template library" is a top-level item of the left rail (after Chat, always shown; the link keeps ?run=); /library shows the same rail with that item selected and Map / Chat going back to the run it was opened from; the per-run tab is now "Templates (this run)"
  - Library catalog, part 4: every deliverable section shows its template (Artifacts tree rows, the Specs style guide, every level-2 heading of the Documents view) with links to the run's Library tab and /library, or why it has none
  - Library catalog, part 3: every workflow row and work-atom card shows its Template line (name, version, action, links to this run's Library tab and to /library), or why it has none; the Library tab's rows link to /library
  - Library catalog, part 2 fix: the viewer's catalog link is built before the tab row uses it
  - Library catalog, part 2: /library page outside any run (by run, by artifact, search, hide mock), /api/catalog from library/ only, the viewer shows provenance, the generic it extends, generic vs added fields, inherited vs own rules; links between a run's Library tab and /library
  - Library catalog, part 1: versions stored before the catalog get the same provenance (made_by date, business, mock)
  - Library catalog, part 1: collect every run's templates into library/ (dedupe by spec sha, renumber on a clash, provenance: made_by with date, business, mock, used_by; a runs section in index.json); python3 j2_template_lib.py --collect
  - Review tests: the generator's call log and a crashing router
  - parse_decision reads negation: a negated option never selects it, the affirmed one wins, all negated asks again
  - Router: an extend of a candidate covering under 0.5 is overruled to a create, with that coverage as its score, reason and chat line
  - First page builder: the design schema's definitions written in place, so claude -p accepts the reply schema; a refused --json-schema reports its exit code and stderr
  - Chat with Adaptation in the right-hand panel on Adaptation > Map
  - Adaptation > Map in the current UI: Artifacts-style header, pills, drawn badges
  - Adaptation > Map, its feed and question box; late workflows inherit stage and zone and pass the judge
  - Artifacts: Summary, Agent-readable and Human-readable tabs on every row
  - Update Artifacts mock: header without Back to map or theme toggle
  - J2 Artifacts header: drop the theme button; the rail has one
  - backup test: a SQLite build that fails the integrity pragma itself on the damage still counts as damaged
  - Merge fix-ups: one demo-notes cut, the vowel-team test follows the pointer cards
  - docs: decisions D121-D124 (working folder, fluid motion, a team's chat is its own, desktop auto-update)
  - docs: QA note for firstrun-settings (thirteen bugs: fixed, skipped and why, merge notes, commands)
  - test: the fake backend's 401 is pinned to the real server's words, which the page now rewords
  - docs: the QA note for the org chat and teams flow, and the two Home behaviours the ui design now states
  - fix: a skin-tone modifier stays in a file name with its emoji instead of becoming an underscore
  - docs: QA security-privacy note lists the commands run and their results
  - fix: the org chat's 'I set up ...' line uses the right article, says division for a division and does not repeat Team
  - refactor: the Windows flag of the CLI file box is handed to the Connectors paint, not set in the page's state literal
  - refactor: the Enter-saves handler is its own function, registered after the Settings pane's other handlers, and leaves a key they took alone
  - revert: leave the offline demo's notes block to the org-chat-teams and security-privacy fixes
  - refactor: the terminal-command helper of bins.py sits above is_executable_file, away from the helpers of the other branches
  - fix: a team named like a Windows device (con, nul, aux, prn, com1-9, lpt1-9) gets a safe id and folder
  - revert: leave the provider-session work root to the direct-chat fix
  - docs: QA direct-chat note covers the P3 fixes, what was skipped and why, and the test results
  - docs: QA-recurring-limits note (eight bugs: seven fixed, one skipped as an omission); GAP2 lists that editing a standing task is API-only
  - fix: a purpose written in another script is not flagged as only repeating the team's name
  - fix: the offline demo names a task from the owner's request only, not from the owner notes block that follows it
  - fix: a page reloaded during a turn brings the progress strip and the status sentence back
  - fix: a refusal that carries a reason shows the reason, so a message over 8000 characters names its limit
  - fix: an approval row in the Needs-you strip reads Approval needed instead of starting with a colon
  - fix: the rail and the Needs-you lines read the chart again after a chart change, so a renamed team shows its new name
  - fix: under --offline the Default model group no longer reports a fault when the demo is answering by design
  - fix: the API-key refusal is worded in plain words, without the internal decision ids (D7) and (D34)
  - fix: 'Quiet right now.' follows the page's clock; the Settings groups keep keyboard focus and Enter saves
  - docs: QA security-privacy note, the limits of the scrub, the 413 row
  - fix: the locked Engine fields name the real engine.json, not a data/ folder the installed apps do not have
  - fix: Enter in a Settings text, number, time or date field presses the Save of its own place
  - fix: the offline demo says it has no model to ask directly instead of asking for a sign-in that cannot work there
  - fix: a CLI whose --help could not run is no longer reported as one that does not accept a needed flag
  - fix: the offline demo reads the owner's message up to the owner-notes block, so a saved note no longer lands in task titles
  - fix: a team called Con, Aux, Nul, Prn, Com1 or Lpt1 gets an id Windows can make a folder of (con-2, aux-2 ...)
  - fix: the .env reader drops an inline comment and unescapes a quoted value, so the redactor holds the real secret
  - fix: "The app is not responding." leaves the box when the app answers again
  - fix: the provider pill is read again when a direct turn ends, so it shows the model the chat now runs on
  - fix: the model is told the owner's file names, names keep their letters, a PDF refusal says what to do, file text cannot close its own data fence
  - fix: an absence past the count cap says 'many earlier due times', not an exact-looking 1999
  - fix: a body over 2 MiB is 413 before it is read, a JSON body nested thousands deep is a clean 4xx, an integer too large for SQLite is 422
  - fix: "Saved." goes as soon as a field of its group is edited again
  - fix: a run held back by the spending limit or the plan-window guard is not called working
  - fix: an empty note is not sent, and the owner is told to write it first instead of reading pydantic's sentence
  - fix: the switch note counts the messages that were carried, not the new one that caused the switch
  - fix: a notifications cap above 10 is refused with the 0-to-10 sentence instead of being saved as 10
  - fix: a plan window with a reset time no clock can show no longer makes GET /api/limits a 500
  - fix: on Windows the CLI file chosen in Settings is read again at start, and its box and refusals are worded for Windows
  - fix: one unreadable stored schedule no longer makes the whole recurring list a 500
  - fix: a message to an archived chat is refused saying it was archived
  - fix: Earlier chats lists the archived chats that have something in them, not the empty ones archive and unarchive leave behind
  - fix: the db-uri, bare token or secret and JWT shapes scan in linear time (60 000 colons after postgres:// took 21 s)
  - fix: a write refused with the dead launch token says to reload the page, in every Settings group, not the name of a header
  - fix: a reply cut by the length limit says why in a sentence the owner can act on
  - fix: a schedule keeps firing after a clock that ran ahead is corrected (the cursor moves back to now)
  - test: the working-folder rule refuses this data folder and its per-folder work root
  - docs: operations guide says restore refuses files a backup never writes and lists the credential shapes the scrub covers
  - docs: the design says one work root per data folder and names the direct turn the session reports
  - test: a staged download swapped for a link is refused and replaced, not followed
  - fix: the offline demo reads the owner's request without the notes block that follows it
  - docs: the QA note's test counts after the review round
  - fix: restore accepts only the files a backup writes, and the CLI path file is re-checked when it is read
  - fix: a page that did not start a direct turn shows it with its Stop, and a turn the server lost ends
  - fix: a standing rules save from a stale list is refused instead of dropping the other window's rule
  - fix: the timer stops re-downloading a version that keeps failing its checks
  - fix: a credential typed into the org chat, a team chat or answer, a task or recurring work is stored and passed on replaced, as /direct already did
  - docs: D118 says what the window now does (clipboard write granted, folder check on attach, unusable data folder), and the QA note records the review round
  - fix: Try Again after "cannot use its data folder" looks at the folder again instead of showing "spawn ENOTDIR"
  - fix: a window that reports an unusable data folder keeps its state beside the system's, not in the lock of the everyday app
  - docs: note for the QA dept-run fixes (egress row on the engine path, fresh run after a reset)
  - fix: an earlier .old copy that cannot be removed no longer makes a rollback put the wrong folder back
  - fix: Enter that accepts an input-method candidate no longer sends the org chat line
  - fix: the change log and the org chart read the newest 50 changes, not the first 50
  - fix: the org chat's pill is read again when its session moves, so the pickers appear after a switch without a reload
  - test: a note or a standing rule that holds a gho_, ghs_, AWS temporary, Google, GitLab, npm, Hugging Face, SendGrid or named secret is refused
  - docs: note on the four QA ops-cli bugs (causes, fixes, tests, what was left)
  - fix: a signing identifier cannot forge the Team Identifier line the updater reads
  - fix: egress shapes cover every GitHub token, AWS temporary keys, Google, GitLab, npm, Hugging Face, SendGrid, PGP, Basic auth and named secrets
  - fix(ops): import-old-chats skips a chat the store cannot hold instead of dying on it
  - fix: an owner line the app accepted and never answered becomes an error with Retry at the next start
  - docs: the QA note for the desktop shell (three bugs, causes, fixes, tests) and permissions.js in the desktop README
  - fix(orchestrator): a brief written after "+ New run" starts a fresh run instead of continuing the one the owner left
  - fix: the next start marks a direct turn the last process did not finish
  - fix: a data folder gets its own connector work root, so a second app no longer inherits the first one's chat session
  - fix: the window attaches only to a server that serves its own data folder
  - fix: the server says which direct turn is answering, and refuses a team-route message while one runs
  - fix: an answered approval or choice card stays closed after a reload
  - fix: a direct message over 8000 characters is refused in words that name the limit; a long draft is kept whole
  - docs: GAP3 autoupdate note (what, where, riders, the real swap proof, the proposed decision, what was not done) and the Updates section of RELEASE
  - fix: a retried attempt starts the reply again instead of gluing its text to the failed attempts'
  - fix(connectors): the engine's model port writes the D109 egress observe row; Welcome no longer promises a scrub for team prompts
  - fix: Enter that confirms an IME candidate sends nothing; the second click of a double-click on Send is no Stop
  - feat: Settings, About says whether this copy installs updates itself or only tells; the desktop says so once at start
  - fix: a data folder owns its provider sessions; the default work root carries the folder's identity
  - feat: a re-runnable proof of the macOS swap helper with throwaway apps; the helper finds the new app's processes by the path the system resolved too
  - fix(ops): import-old-chats --apply makes a missing data folder private and holds the lock
  - fix: an unusable SUTRA_DATA_DIR opens the window with the reason instead of ending the app silently
  - fix(ops): restore lets go of the instance lock before renaming the folder on Windows
  - fix(ops): backup and doctor check the database with integrity_check
  - feat: the desktop app checks for updates by itself, asks before it installs, and has a Check for Updates menu item; the installer starts the app again after a silent update
  - fix: the window lets the server's own page write text to the clipboard, so the Copy buttons work
  - feat: the desktop updater: versions, the server's answer judged, a download checked and verified before anything is installed, and the macOS swap helper and Windows installer commands
  - docs: the automatic check in OPERATIONS and SUTRA_PRO_DESKTOP in ENVIRONMENT
  - fix: the last check line of About is plain text, so the owner's own answer stays the only status line; a browser test for the switch
  - Working folder: a folder that holds Sutra's own data folder (the home folder) is refused
  - feat: Settings, About has the Check for updates automatically switch, what it sends and the last check
  - feat: the welcome card says what the automatic update check asks, how often and where to turn it off
  - fluid: a streamed list that begins inside a paragraph's group, or goes on with a one-space or tab indent, is no longer drawn in two pieces
  - feat: update-plan, update-setting and update-status routes; the welcome card reads the automatic check setting
  - feat: the update check reads the assets of the matching release and plans one platform's download; the setting and last check are two meta rows
  - dept chats: the switcher lists a division under its team by the graph's real field, dept_id
  - fluid: only an arrival enters (a loaded history does not), the tests that its mount pages and the 404 of the fake touch, the note
  - Working folder: the data folder typed in another case is still refused on macOS
  - fix: a Default model save reads the stored policy again before it writes
  - docs: GAP3 dept-chats note records the walk, the closed pane and the library test's order dependence
  - dept chats: the new-team scenario and the real-app browser walk follow the pointer; a closed inline pane leaves no markup
  - GAP3-workdir note: what was built, the real call, what was not done, and the proposed decision
  - fluid: one easing curve and duration scale; the drawer, panes and new lines move on the compositor; J2's idle drift is off
  - fix: the update check pages through the shared release list and refuses hostile numbers and links
  - fluid: a graph or org chart update that brings the same data is not laid out or drawn again
  - docs: GAP3 dept-chats as built (findings, what changed, riders, not done, proposed decision)
  - fluid: a streamed reply is appended to, not written again per chunk; one repaint per animation frame
  - dept chats: the chat column switches between the org chat and each team's own chat
  - fluid: a chat transcript is edited in place, not rebuilt per message (Home and the node panel)
  - fluid: one script for the parts that keep the page fluid (frame batching, signatures, keyed list edit, append-only stream split)
  - Settings shows the Working folder: a field, Save, Clear and what the model can see
  - dept chats: end-to-end over the real app, and the provider sessions of the org chat and two teams
  - Chats run in the working folder with read-only file tools; a changed folder starts a new provider session
  - Working folder: the store, its checks, the preview and the /api/connectors/workdir routes
  - dept chats: the org chat points at each new team's own chat (team_chat card, passed_on mark)
  - docs: GAP2-welcome-settings notes; the new ops routers join the contract world; a heal test with the real scripts
  - pathwords tests: the two POSIX-root cases skip on Windows, whose paths the drive rule shortens
  - test: Home in a real browser for the welcome card, Default model, About and the model picker
  - feat: Settings -> About (Check for updates) and Default model controls under Connectors
  - Restore two old-product files that the renumbering pass touched by mistake (read only)
  - feat: a tab that outlives a server restart heals its dead token (tab_heal.js)
  - feat: a model and effort picker under the chat pill (model_pick.js)
  - feat: a model catalog with names and notes, a refused typo, and an effort per chat (backend)
  - Electron line: decisions become D116-D120 (contiguous after the absorb line's D115)
  - Electron line: decisions D105-D109 become D120-D124 so they do not collide with the absorb line's D105-D115
  - feat: the first-run welcome card on Home (welcome.js, hook in home.js)
  - post_note checks its message itself; the write-path allowlist names it
  - feat: owner-click update check, POST /api/ops/update-check and sutra-pro update-check
  - feat: first-run welcome facts and a server-side Got it (meta table, no migration)
  - Schema tests: read SCHEMA_VERSION instead of pinning 3
  - Limits and quiet hours: two saves at once no longer lose one
  - GAP2 routines-limits: the notes, a test that the tick releases held work, and the start docstring
  - chart-insight review: a search hit the chart no longer holds lights nothing instead of fading every box
  - Home: the limit line in the Needs strip and the Limits, Notifications and Recurring work groups of Settings
  - fix: a saved rule empties the add box, and a team's rules are read again each time its panel opens
  - chart-insight: the as-built note says which browser tests were red before this package and what was run
  - docs: GAP2 rules-notes as built; the orchestrator route rows; tidy test imports
  - Settings: the Recurring work group as a pure view module
  - chart-insight: the as-built note (docs/notes/GAP2-chart-insight.md); unused imports out of the new tests
  - Settings: the Limits and Notifications groups and the strip line, as a pure view module
  - Quiet hours and an hourly cap for what the app pushes at the owner
  - chart-insight: the rail's search finds a team or its work across the org
  - chart-insight: Chart notes under the Org chart's log, and the card of a division says where it sits
  - feat: the owner's notes in Settings and a team's standing rules and practice pick on its Details tab
  - Limits: a monthly spending limit and a plan-window guard, as one start gate on the task queue
  - feat: independent audit, off by default: Audit's calls try the other closed model first and the note says when that was not possible
  - chart-insight: the approval card draws what a yes would do under its question
  - chart-insight: find a team across the org, and the insight routes (impact, chart notes, find)
  - chart-insight: the approval card says what a merge or a split will do (impact lines from a dry run)
  - chart-insight: chart notes (ChartHealth): look-alike nodes, nodes with no purpose, teams nobody uses
  - Recurring work: a team's standing task on a schedule, one catch-up when the app was away
  - feat: the org chat suggests a practice pick when it adds a team whose words fit one (code only; Yes applies it, No is remembered)
  - test: owner notes (credential refused, full group refuses, expiry, append-only history, prompts byte-identical with no notes, grounding in every chat); the route table sees the new router
  - feat: standing rules per team with the old use-case floors as practice packs; owner notes store, routes and prompt hooks
  - chart-insight: crash and start-failure lines name files, not this machine's folders
  - Recurring work: the pure schedule math (presets, next due, what an absence owes, words)
  - Fix CI: the discovery test clears the runner's installer variables; Windows skips POSIX file modes in two tests
  - Connectors: a department run finds the CLIs as the app does (make_port uses discover.connector_config)
  - Fix: a direct reply longer than a message holds is stored cut, not lost
  - Fix: a chat opened again after its direct answer was stored while closed ends the turn
  - GAP-chat-comfort: drafts and a growing box, a reader never pulled down, a calm Stop with Retry, paste and drop with a record
  - Docs: GAP-providers as built; the plan line sits under the bars
  - attention: the status answer times a team's wait from its open question, not the heartbeat
  - Test: the chat route rig uses a private work root, so the grounding tests fail when the route stops grounding
  - UI: the provider pill shows each ready provider's fullest usage window
  - Settings: choose the file of a CLI the app could not find (PUT /api/connectors/{provider}/path)
  - attention: the as-built note (docs/notes/GAP-attention.md)
  - attention: the status answer says how long a team has waited for the owner
  - attention: an org-wide 'N need you' pill on the team pages and the console
  - attention: Home shows the Heads up lane, Try again, the age of each ask and the title count
  - GAP-markdown: as-built note; ui.md 4.3 names the direct-reply exception
  - GAP-markdown: Home and the team page load the renderer; the reply's style
  - GAP-markdown: a model's direct reply is drawn as safe markdown
  - Connectors: find the CLIs where installers put them, keep the owner's chosen file, and say Claude Desktop is not Claude Code
  - docs: the absorb design's goal-outlives-attempts row and risk name the retry brief
  - Fix: a summary.json whose done_when is not a list is skipped, never a failed retry
  - Fix: a long first framing is cut to make room for the retry brief, never the brief itself
  - docs: GAP-model-quality as built (grounded direct chat, retry brief, done card receipt; what was left and why)
  - UI: plan meters in Settings > Connectors and /console
  - The done card carries a receipt: the attempt, how long it took, about what it cost (or its tokens) and how many items passed their checks
  - attention: pure modules for the Heads up lane and the tab title and desktop notice
  - Connectors: keep the last quota snapshot of each provider across a restart
  - A retry is told how the earlier attempts ended: what their audit met, what they left, a crash's error log; it carries its attempt number
  - attention: how long each ask waited, why a queued task waits, and GET /api/heads-up
  - Connectors: keep every usage window of the plan and name the plan in words
  - The direct chat is grounded in its node's own record: the team, its purpose, its latest tasks, its open question and what it may not do
  - Connectors: AsyncConnector.status() sends health as {state, until, reason} and the quota snapshot
  - Test: the end-to-end chat checks the credential is scrubbed before it is stored
  - Fix CI: the golden scenario's owner thread skips a half-written last line of events.jsonl
  - A credential typed in a direct chat is scrubbed before it is stored or sent
  - Fix CI: attachments and the egress log are written in binary (Windows), the port script names files with /, the events contract says how a short run ended
  - Fix: archive and bring-back refresh the panel's chat; owner-archived chats are listed as earlier chats; migration doc current
  - docs: D114 names sync 3 (P13, E14 to E18) as an extension of the ABS-0 allowance
  - fix: PUT /choice applies a model to an existing session or refuses it, never drops it
  - fix: the composer ends a turn only on the reply that answers it; stop and late partials no longer desync it
  - fix: a Stop that arrives before the provider process is registered ends the turn
  - fix: archiving a node's active chat starts its replacement so the node keeps one active chat
  - fix: db-uri-credentials shape covers passwords with @, : or /
  - fix: wire the app's Redactor into the connector egress so secret values are scrubbed
  - ABS-15: composer for the direct chat (attach, send, stop, streaming row, pill respected) on the node panel and Home
  - test: the route-table contract and the traceability count know P13's two routes are not J2's endpoints
  - J2 Artifacts header; document sections reachable from Map links
  - docs: J2 sync 3, the audit of the J2 diffs that had not landed (P13, E14-E18, what is pending and why)
  - E14-E18: the Run settings tab (appearance cards, searchable run list over /api/runlist) as page edits of the port script
  - P13: GET /api/runlist and GET /api/changes as a recorded vendoring patch (views, routes, golden shapes, tests)
  - ABS-0: re-vendor J2 from 9200cf6 (PR #31); patch P12 now in vendor_j2.py; legacy flow test and refused-schema test
  - Test: the CLI boot test expects schema version 2
  - ABS-14: document for an owner coming from the old Sutra app
  - ABS-13: end-to-end scenario for the absorbed chat over the fake CLIs
  - ABS-12: sutra-pro import-old-chats (read only on the old folder, idempotent, scrubbed)
  - ABS-11: library seed audit against the old templates
  - ABS-10: chat fold, search, archive and attachment limits (chat_fold.js, chat_search.js) with panel glue
  - ABS-9: provider pill, streaming indicator and switch notice (chat_pill.js) with node panel, Home and J2-page glue
  - ABS-8: one provider choice for every surface (org chat agent and each team's run)
  - ABS-7: chat routes v2 (search, archive, providers and choice, upload, direct streamed chat)
  - ABS-6: chat storage v2 (migration, segments, blocks, FTS5 search, owner archive, persisted choice)
  - ABS-5: tool-kind classification and typed block events
  - ABS-4: attachments store, kinds, Claude and Codex delivery
  - J2 Artifacts: four groups with a list and a details pane
  - ABS-2: egress scrub and audit row in the Router
  - ABS-3: per-model window budget for the carry-over (lower-only)
  - ABS-1: ChatPort protocol, models and RouterChatPort over the Router's chat methods
  - ABS-0: record why the J2 sync is held (the prototype's two lines diverged)
  - docs(sutra-pro): design for absorbing the old Sutra app (D105-D114, ABS-0..14)
  - J2 Run settings: appearance cards and a searchable run list
  - Add J2 prototype under prototypes/j2
  - sutra-pro: the Windows verify job upgrades a real 0.1.0 install in place
  - sutra-pro: the window is titled Sutra Pro, and a server it only attached to is watched
  - sutra-pro: the desktop builder's npm ci runs no install script
  - sutra-pro: release workflows build, sign, notarize and prove the Electron app; docs, decisions D105-D109, diagram v8
  - sutra-pro: the Electron desktop app (window, supervisor, packaging, signing, proof), version 0.2.0
  - sutra-pro: the server can end with the program that started it (--exit-when-stdin-closes)
  - sutra-pro: the logo is the old Sutra's, derived from its icon and never redrawn
  - sutra-pro CI: retry a failed test twice, visibly; record the ubuntu findings in D104
  - sutra-pro: the child-environment test asserts against the real allowlist
  - sutra-pro: the test that blocks a port must listen on it (it hung the ubuntu CI leg)
  - sutra-pro: the Mac launcher makes the data folder private (0700)
  - sutra-pro: skip a test that patches os.kill on Windows; diagram README v7
  - sutra-pro: count store calls on the worker thread; a CI that says which test hung
  - sutra-pro: decisions D103 (signing, beta-first releases) and D104 (what runs on Windows)
  - sutra-pro: a hung test fails after ten minutes with its stack (pytest-timeout); the last Windows skips
  - sutra-pro release notes: lead with the downloads for each system
  - sutra-pro: the database refuses new statements once it is closing; the rest of Windows' failures, labelled
  - sutra-pro: close the database only when no store call is running; retry Apple's ticket calls
  - sutra-pro release workflows: what the first beta run on real runners found
  - sutra-pro: what the first full run on Windows and macOS found
  - sutra-pro: test the Windows launcher's tray flow with a fake pystray (11 tests, every system)
  - sutra-pro: first fixes from running it on GitHub's runners, and a local macOS build
  - sutra-pro: a Windows port and the Windows app (D101, D102)
  - Add sutra-pro: the new Sutra app, imported as one commit (D98)
- Changed: 4312 file(s), +873432/-3
- New test suites: test_abs_chat.py test_add_needs_name.py test_added.py test_agent_ask.py test_agent_ask.py test_agent_ask_e2e.py test_agent_chats.py test_agent_choices.py test_agent_demo.py test_agent_docs.py test_agent_node_identity.py test_agent_picks.py test_agent_protocol.py test_agent_sessions.py test_answer_card.py test_api.py test_api_agent.py test_api_approvals.py test_api_ask.py test_api_chart.py test_api_chat_read.py test_api_chat_v2.py test_api_graph.py test_api_insight.py test_api_limits.py test_api_live_chat.py test_api_nodes_security.py test_api_ops.py test_api_project_context.py test_api_recurring.py test_api_security.py test_api_start_project.py test_api_steer.py test_api_tasks.py test_app_send_no_warning.py test_appearance.py test_approval_cards.py test_approvals.py test_artifact_store.py test_artifacts_resumed_run.py test_atoms_output.py test_atoms_usage.py test_attachments.py test_attachments.py test_attempts.py test_attention_prefs.py test_audit_input_cut.py test_audit_old_templates.py test_backup.py test_beta_channel.py test_bins.py test_browser.py test_browser_chat_composer.py test_browser_live_chat.py test_browser_real_app.py test_browser_resync.py test_browser_smoke.py test_budget.py test_budget_slices.py test_build_plan.py test_cancel_token.py test_capabilities_registry.py test_capture_stream.py test_chart_health.py test_chart_insight.py test_chart_rules.py test_chart_store.py test_charter_facts.py test_chat_agent.py test_chat_ask_cap.py test_chat_blocks.py test_chat_carry_files.py test_chat_choice.py test_chat_context_sig.py test_chat_golden_no_file.py test_chat_ground.py test_chat_live_port.py test_chat_markdown.py test_chat_port.py test_chat_project_files.py test_chat_restart.py test_chat_store.py test_chat_v2.py test_chats.py test_check_wheel.py test_citations.py test_claude_connector.py test_claude_errors.py test_claude_parse.py test_claude_scope.py test_cli.py test_cli_boot.py test_clock.py test_codex_connector.py test_codex_errors.py test_codex_parse.py test_conductor_expiry.py test_conductor_gate.py test_config.py test_console.py test_contract_atom_output.py test_contract_diagram_strings.py test_contract_env_and_spec.py test_contract_fnodes.py test_contract_json_extract_parity.py test_contract_make_port.py test_contract_route_table.py test_contract_run_events.py test_contract_settings.py test_contract_usage.py test_contract_world.py test_copy_files.py test_db_close.py test_decide_for_me.py test_deliverable_card.py test_deliverable_contract.py test_departments.py test_dept_attention.py test_dept_chats.py test_dept_chats.py test_dept_page.py test_desktop.py test_desktop_bundle.py test_diagram_decisions.py test_direct_attempts.py test_direct_recovery.py test_direct_running.py test_direct_turn_endings.py test_discover.py test_discover_windows.py test_doc_reader.py test_docs.py test_doctor.py test_done_receipt.py test_doors.py test_egress.py test_elevated_refused.py test_engine_agent_live.py test_engine_api_artifact_files.py test_engine_api_commands.py test_engine_api_headers.py test_engine_api_redact.py test_engine_api_run_output.py test_engine_api_scope.py test_engine_api_settings.py test_engine_crash.py test_engine_deliverable.py test_engine_events.py test_engine_events_contract.py test_engine_features.py test_engine_finish.py test_engine_fn_checks.py test_engine_fn_declare.py test_engine_fn_golden.py test_engine_fn_layer.py test_engine_fn_mutations.py test_engine_fn_output.py test_engine_fn_registry.py test_engine_fn_tuning.py test_engine_handoff.py test_engine_host.py test_engine_host_output.py test_engine_host_process.py test_engine_host_reviewer.py test_engine_host_run_template.py test_engine_inbox_setting.py test_engine_legacy.py test_engine_library_lock.py test_engine_live.py test_engine_llm_shim.py test_engine_no_type_names.py test_engine_node_identity.py test_engine_patches.py test_engine_paths.py test_engine_picks.py test_engine_port.py test_engine_port_contract.py test_engine_project.py test_engine_project_data.py test_engine_project_followup.py test_engine_prompts.py test_engine_publisher.py test_engine_rawchat.py test_engine_rehydrate.py test_engine_rehydrate_chain.py test_engine_runlist.py test_engine_spec.py test_engine_usd_flow.py test_engine_vendor.py test_engine_views.py test_engine_workspace.py test_env_process.py test_envfile.py test_errors.py test_event_whitespace.py test_events_bus.py test_events_sse.py test_export_to_folder.py test_exporter.py test_factory.py test_fake_atom_output.py test_fake_backend.py test_fakes.py test_fluid.py test_gate_followups_paths.py test_gate_sleep_refusal.py test_gatekeeper.py test_grants.py test_graph_store.py test_handoff.py test_handoff_injection.py test_handoff_schema.py test_headsup.py test_health.py test_hidden_teams.py test_home.py test_home_attention.py test_home_front.py test_home_limits.py test_home_team_chat.py test_home_welcome_settings.py test_host_changes_file.py test_host_tool_log.py test_icons.py test_import_old.py test_independence.py test_install_app.py test_install_app_windows.py test_install_no_packages.py test_installed_app.py test_j2_scope.py test_journal.py test_jsonio.py test_judge_gaps_inputs.py test_kernel.py test_killswitch.py test_lanes.py test_late_permission_error.py test_layout.py test_learn.py test_lib_api.py test_lib_atom.py test_lib_atom_display.py test_lib_atom_ids.py test_lib_atom_lifecycle.py test_lib_atom_view.py test_lib_base.py test_lib_chart_change.py test_lib_chart_transport.py test_lib_chat.py test_lib_department.py test_lib_engine_parity.py test_lib_evaluation.py test_lib_function_specs.py test_lib_functions.py test_lib_gate.py test_lib_goal.py test_lib_live_transport.py test_lib_node.py test_lib_org_chart.py test_lib_records.py test_lib_registry.py test_lib_replies.py test_lib_reply_repairs.py test_lib_reuse.py test_lib_reuse_runs.py test_lib_rules.py test_lib_schema_drift.py test_lib_templates.py test_lib_transport.py test_lib_wire.py test_lib_workflow.py test_lib_write_paths.py test_library_fixes.py test_light_host.py test_limits.py test_live.py test_live_app_smoke.py test_live_chat_agent.py test_live_chat_real_router.py test_live_redact.py test_live_turn.py test_lock.py test_logsetup.py test_macos_bundle.py test_markers.py test_mediated.py test_model_catalog.py test_models.py test_must_cohere.py test_named_project_two_runs.py test_no_type_names.py test_node_budget_clamp.py test_node_builder_tools.py test_node_contained.py test_node_identity.py test_node_messages.py test_node_meter.py test_node_plan.py test_node_state_machine.py test_node_suite.py test_node_tools.py test_nodes_approvals.py test_nodes_audit.py test_nodes_cli.py test_nodes_injection.py test_nodes_load.py test_nodes_models.py test_nodes_wiring.py test_numbers.py test_offline_demo.py test_orchestrator_port.py test_ordered.py test_oslayer.py test_owner_notes.py test_ownership.py test_pack_suggestion.py test_packaging.py test_paths_sends_budget.py test_pathwords.py test_plan_assumptions_audit.py test_plan_runs_documents.py test_policy.py test_port_edits.py test_practice_packs.py test_process_portable.py test_program_facts.py test_project_ceiling.py test_project_context_channel.py test_project_context_compose.py test_project_context_golden.py test_project_cost_and_titles.py test_project_files.py test_project_memory.py test_project_page_route.py test_projector.py test_projector_fnodes.py test_projects_adopt.py test_projects_off.py test_queue.py test_quota_store.py test_quota_windows.py test_reader.py test_real_provider_live_chat.py test_recipes.py test_reconcile_projects.py test_records.py test_recurring.py test_refusals.py test_rehydrate_any_output.py test_release_script.py test_release_tag.py test_reorg_preview.py test_resume_by_hand.py test_resumed_planner.py test_retention.py test_review_loops.py test_reviewer_text.py test_router_attempts.py test_router_chat.py test_router_folder.py test_router_gate.py test_router_json.py test_router_pick.py test_router_plan.py test_router_progress.py test_router_run_tools.py test_rules_notes_page.py test_run_blockers.py test_run_budget.py test_run_budget_router.py test_run_export_inputs.py test_run_output.py test_run_spec_golden.py test_runner_files.py test_runs_watcher_partials.py test_sandbox_runtime.py test_say_files.py test_scenario_fake_cli.py test_scenario_followup.py test_scenario_new_team.py test_scenario_parallel.py test_scenario_restart_stop.py test_schedule.py test_schema.py test_schema.py test_schema_v6.py test_scope_leases.py test_scope_violation.py test_scripted_conversation.py test_sections.py test_seed_sync.py test_seed_sync_run_templates.py test_seed_sync_shipped.py test_select_output.py test_serve.py test_shared_css.py test_slots.py test_smoke.py test_standing_rules.py test_start_budget.py test_startup.py test_step_words.py test_stop_button.py test_stop_identity.py test_stop_request.py test_stream_fixtures.py test_stub.py test_syspermissions.py test_system.py test_system_card.py test_tab_heal_contract.py test_task_inputs.py test_task_setting.py test_tasks.py test_team_admin.py test_team_find.py test_textutil.py test_tool_audit.py test_tool_kinds.py test_tool_scrub.py test_tools_github.py test_tools_mcp.py test_traceability.py test_transcript.py test_turn_runner.py test_untested_not_failing.py test_update_check.py test_update_plan.py test_usage.py test_usd_basis.py test_vendor_srt.py test_view_graph.py test_view_panel.py test_visual.py test_waiting.py test_welcome.py test_windows_bundle.py test_wiring_defects.py test_work.py test_work_root_isolation.py test_workdir.py test_workdir_chat.py test_workdir_per_team.py test_workflows_yaml.py

## 2.307.1 (2026-10-30)

- Released from v2.307.0-desktop..HEAD: 48 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - release gates: the Shadow graph screen is a registered screen id, and its suite is wired into the Mac build
  - suites: skip the known-red chat stop test by name, since --deselect no longer matched its path
  - PRD P5.3: fix: the real Setup walk in the J2 page run with a model: PASS
  - PRD P5.2: fix: edge tags clear every node, no count at rest in the graph header, no two nodes overlap
  - PRD P5.2: fix: a Root's J2 page shows its own chat, not its child departments' says
  - PRD a5-verify: fix after merge: record the merge sha in the Build status table
  - PRD P4.1: fix: key the Shadow graph memo on the real departments signature
  - PRD P5.6: the A5 status table, M13 status, decision log, A1 and A4 notes, release notes
  - PRD P5.5: A5 verification tests and the gate lane
  - PRD P5.4: the app's phone shots are laid out at 390, the phone list is checked
  - PRD P5.4: screenshots of the graph and the J2 page at 1280 and 390
  - PRD P5.3: the Root Setup walk in the J2 page, opt-in; the classic default stays
  - PRD P5.2: A5 browser walk, and a department node opens the Org screen
  - PRD P5.1: A5 end-to-end seed and route checks
  - PRD A5.3.6: fix: test the _delegate_spawn decision hook
  - PRD P2.6: fix: remove dead j2off switch; the records tab is the escape hatch
  - PRD a5-decide: fix after merge: put the modules back as collected, not reloaded, so later shadow suites keep their registry
  - PRD P3.3: the decision tests leave no event loop or module state behind
  - PRD P1.4: fix: DeptChoice.done_items defaults to an empty list
  - PRD P3.6: the task route, the feed key and the spawn hook
  - PRD P3.5: missions carry department_decision and department_ref
  - PRD P3.4: apply (founding.spawn once, S-18 hold) and birth_ask_applies
  - PRD P3.3: shadow_dept parse_choice, decide, the DR-1 to DR-8 covering, record
  - PRD P3.2: the create-or-reuse question and TaskChat.dept_choice
  - PRD P3.1: dept_read rows and candidates, the listing and decision routes
  - PRD P2.7: End-to-end walks for default, organic and root
  - PRD P2.6: Frontend: the J2 page for every kind the server names
  - PRD P2.5: Tests for the words, the pin and the wording edits
  - PRD P2.4: Sync script S4 words, S5 helper line, pin schema j2ui-pin/2
  - PRD A5 P4.6: navigation, deep links and Home buttons
  - PRD A5 P4.5: Details button on the chat strip
  - PRD A5 P4.3: Shadow graph screen and task detail mode
  - PRD P2.3: Per-kind adapters, 57th state key, map j2 flag
  - PRD P2.2: words_for(dept), the neutral wording of the page
  - PRD P2.1: Route matrix and scope for every department kind
  - PRD A5 P4.2: graph routes
  - PRD A5 P4.1: shadow graph builder
  - PRD P2.0: export o2OpenDept for the graph
  - PRD A5 P1.8: router stubs
  - PRD A5 P1.7: the Shadow graph sample fixture
  - PRD A5 P1.6: the Models editor lists the 17 as sealed built-ins
  - PRD A5 P1.5: register the 17 definitions, equivalence proof, samples
  - PRD A5 P1.1: instructions.json keeps its own version; tests follow version 2
  - PRD A5 P1.3: Shadow graph and task detail models
  - PRD A5 P1.4: department listing and create-or-reuse models
  - PRD A5 P1.2: shared A5 scalars and the page words
  - PRD A5 P1.1: schema version 2 alone
  - sutra-ui design: amendment A5, the J2 page for every department, the Shadow graph, create or reuse
- Changed: 145 file(s), +29128/-314
- New test suites: test_a5_router_stubs.py test_a5_verify.py test_dept_list_api.py test_j2ui_words.py test_layer_models_a5_defs.py test_layer_models_a5_depts.py test_layer_models_a5_graph.py test_layer_models_a5_sample.py test_layer_models_a5_words.py test_shadow_dept.py test_shadow_dept_apply.py test_shadow_dept_spawn.py test_shadow_graph.js test_shadow_graph_api.py test_shadow_graph_build.py

## 2.307.0 (2026-10-29)

- Released from v2.306.25-desktop..HEAD: 599 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - shadow test: a retry reaching the spawner again is at least two calls, not exactly two
  - A4 D4: The staged copy, the whole gate, the final numbers
  - A4 D3: The status lines
  - A4 D2: Contract case 15
  - A4 D1: The READMEs
  - A4 U8: Words, hostile strings, tokens, and the gate
  - A4 U7: S26 structure and history
  - A4 U6: S25 try a sample and the shape
  - A4 U5: S24 link or nest
  - A4 U4: S21 add a model, and S22 change a field
  - A4 U3: S20 the page, and S23 turn on or off
  - A4 U2: S19, the list
  - A4 U1: the skeleton, the card, the tab and the stream handler
  - PRD A4-OWN O8: fix: hostile strings proved through every read model route
  - PRD a4-own: fix after merge: wire the hooks into validate, regenerate core-tree, load real definitions before test stand-ins
  - A4 P8: The proof at scale
  - A4 P7: The swap
  - A4 P6: templates, journeys and the ask forms
  - A4 P5: department and views
  - A4 P4: coordination, adaptation, priority, audit, acts, fields, settings
  - A4 P3: common, identity, root, workflow, options
  - A4 P2: The oracle is frozen
  - A4 P1: The constants move
  - A4 T8: The benchmark and the gate lane
  - A4 O7: the documents beside the interface
  - A4 O6: the hooks
  - A4 O5: the routes
  - A4 T7: The opt-in streaming call for agent steps
  - A4 P0: The old picture, taken first
  - A4 O4: the store
  - A4 O2: compile, and O3: the rules and the comparison
  - A4 O1: the spec models
  - A4 T6: The models event
  - A4 T5: Adapters once, registry pinned
  - A4 T4: The readers
  - A4 T3: The frames
  - A4 T2: The guards
  - A4 T1: What the streams do today (goldens and the baseline)
  - A4 C5: the roots skip the class check (import order)
  - A4 C6: The equivalence harness
  - A4 C5: The class rules
  - A4 C4: The JSON Schema export
  - A4 C3: The sentences, and the containers
  - A4 C2: The types
  - A4 C1: The pin and the base classes
  - PRD W2-PRIORITY: test: an unread card is not a conflict ask
  - PRD M2.10: fix: W3P-2 names the deviation from X1's done-check
  - PRD M10.4: fix: Identity files a card for a version nobody read, and SM-6 exempts nothing
  - sutra-ui design: amendment A4, pydantic interface layer, owner-defined models and the Models editor
  - PRD M10.4: The proof again, and the final status lines (W3-PROOF X3)
  - PRD M2.10: test fix: the ownership refusal leaves the envelope as it was, read without assuming a Plan entry (W3-PROOF X2)
  - PRD M2.10: python layer_schema.py --sha prints the frozen hash (W3-PROOF X2)
  - PRD M2.10: The README says how the freeze is checked; a ref_to line to a deleted body goes (W3-PROOF X1, X2)
  - PRD M2.10: Pin the interface hash after main's last interface change (W3-PROOF X2)
  - PRD M10.4: SM-6 ruled on the unread cycle, and the gate holds it (W3-PROOF X3)
  - PRD W2-ADAPT: fix after merge: the limit card fixture carries the round it names
  - PRD M2.10: Strict and frozen (W3-PROOF X2)
  - PRD M2.10: Delete the dead copies of covering checks (W3-PROOF X1)
  - PRD W3-BOARD: fix: record the thread-bound, card-route and covering decisions
  - PRD W3-BOARD B3: fix: record who a spot check visits and what its stuck reading is, and test both through the motor
  - PRD M2.10: Delete the dead copies of prompt and draft builders (W3-PROOF X1)
  - PRD W3-BOARD B3: fix: spot_check_reads_only fails a filing that measured nothing, and its window is the whole run
  - PRD M2.10: Delete the dead copies of code bodies (W3-PROOF X1)
  - PRD W3-BOARD B2: fix: record the nested answering run as a decision and keep its clash exemption as narrow as the decision
  - PRD W3-BOARD B2: fix: the thread's spend and time bounds hold for the question exchange
  - PRD W3-BOARD B4: fix: the engine card's route carries the question rows
  - PRD M2.10: Retire function-prompts/ and its reader (W3-PROOF X1)
  - PRD j2ui-core C1: fix: the Audit tab, workable and the confirm line say the owner's routes as said (one path rule for functions_view and the adapter)
  - PRD A4: fix: a long name cut at a space registers end to end and never ends in silence
  - PRD A4: fix: a name cut at forty never ends in a space
  - PRD a3-j12 P5: fix: J2.8 lists the tests of its retirement clause and asserts that work in flight finishes
  - PRD a3-j12 P5: fix: J2.6's golden lead is asserted by a test that proves the edge
  - PRD P4: fix: the plurals, prefixes and nouns of the bargain's words are said, and a form left over is caught
  - PRD A3 F8: fix: the comparison script counts an answer that fits no shape as outside the contract
  - PRD P4: fix: a word the owner said is the owner's, and the pass never says it again
  - PRD P4: fix: a noun is said as the answer and a verb as the act, and a sentence that cannot be said plainly is not posted
  - PRD A3-J34 P5: fix: test the stale stamp of an answer to Identity's own question on the rules
  - PRD A3 F6: fix: the hover on a part a page shows is true, and the screen test renders the real view
  - PRD A3-J34 P5: fix: an inherited prohibition tagged always is said to the owner as one that never does it
  - PRD W3-BOARD B2: SM-11 does not read an answering run as a clash
  - PRD W3-BOARD: say the board and the spot checks in the two modules' docstrings; clip a check's why to its 300
  - test: W3-BOARD whole-flow tests (a department with the flag on and no model; a question through the motor)
  - PRD W3-BOARD B4: Rows on screen (M4.9, M8.7)
  - PRD W3-BOARD B3: Sporadic, unannounced spot checks (M8.7)
  - PRD A3 F3: fix: an owner line that says the act of a never line with a reason is refused too
  - PRD A3 Q6: fix: the read model's three statements are in the spec, the log and the routes
  - PRD A3 Q5: fix: the status runner's check on an empty folder has a standing test
  - PRD M8.6: fix: a finding names its page by title, and a link's claim names no file
  - PRD M3.9: fix: the confidence never reaches the owner in a sibling shape, or as the figure the post carries
  - PRD M10.3: fix: record W2S-6 to W2S-9 in the decision log
  - PRD M10.3: fix: the words walk draws the limit card the code writes
  - PRD M9.4: fix: the words way on the card for the next round corrects the Brief and the registered line runs again
  - PRD M9.5: fix: the ceiling option's label and a round's no say their numbers in words
  - PRD M9.3: fix: the Brief version a filed round makes names who said yes in the owner's words
  - PRD M8.5: fix: a finding the owner already answered that comes back still leaves the item a next move
  - PRD M9.2: fix: a raise that sets nothing going leaves the owner a card with the ways out
  - PRD M5.4: fix: the cap on a raise is twice the limit the engine was given, not the template's
  - PRD M5.4: fix: a raise past the cap on a card with a thread is tested to be refused before it is recorded
  - PRD M10.1: fix: F14 pins the route's own-words step
  - PRD M10.1: fix: Audit's reading says what it read in the messages, never a blank
  - PRD M5.4: fix: a raise chosen at a bargain limit or after Priority's no sets the plan going again
  - PRD R5: fix: a refused engine that repeats an output is named as the one at fault, not the engine it was placed before
  - PRD M9.6: fix: a round a limit of its thread closed says Priority did not answer it, not that Priority said no
  - PRD M9.5: fix: a no to a finding that names no item leaves no way to drop a met item
  - PRD R5: fix: the Organisation sheet's engine request keeps the owner's words as its reason, not the grow stage's raw message
  - PRD R5: fix: a stamped line in which every engine is refused is told as not added, and its ask says it was not applied
  - A1 interface: audit: spot_check_reads_only, and the spot checks on its view (W3-BOARD)
  - PRD W3-BOARD B2: The answer is a charged run (M4.9)
  - PRD W3-BOARD B1: The question, bounded (M4.9)
  - A1 interface: coordination: a work engine's question, the Engine edges, question_is_bounded, the questions on its view (W3-BOARD)
  - PRD M2.11: fix: a department pinned to an older version keeps it after the release moves the default (tested)
  - PRD a3-j34 P5: fix: the J4.4 guard on the take path is tested
  - PRD a3-j34: fix after merge: J4 step 6 and J4.6 bound to the options ask W2-IDENTITY delivered
  - PRD a2-inherit: fix: a PARENT loop is a ModelFault in recipe resolution, not a RecursionError
  - PRD a3-j34: fix after merge: the function pages' journey ids test reads functions_view.JOURNEYS
  - PRD W3-PINS N1: a department made as a person makes one runs to its work on the version its record pins
  - A1 interface: root: DEFAULT_PINS says what a record's pin does (W3-PINS)
  - PRD W3-PINS N4: the A3 child-version test pins its department
  - PRD W3-PINS N4: a pin is chosen on a card by its params, and applied through Identity
  - PRD W3-PINS N1: drop the unused use_pins; the role words follow the pin
  - PRD W3-PINS N4: the pin option
  - A1 interface: root: PER_DEPARTMENT is True (W3-PINS N4)
  - PRD W3-PINS N3: ladders per version
  - PRD W3-PINS N2: Root's version from the organisation's Root; a pin that cannot run
  - PRD W3-PINS N1: recipes per pin set
  - PRD a2-inherit: fix after merge: the case 9 words test reads the parent's parts instead of counting three
  - PRD a3-j12 P4: fix: J2.7 says the ledger records run.failed only while the cycle is active
  - PRD a3-j12 P2: fix: the J1 walk asserts step 6's born rules and limits
  - PRD a3-j12 P4: fix: J2 step 7 binds the reading Audit hands Identity, and the walk asserts it
  - PRD a3-j12: bind the rows wave 2 delivered (J2 steps 7 and 8, J2.7, J2.8, J1 B4)
  - PRD a3-j12: fix after merge: test_f14 names a journey no file has
  - PRD a3-j12: fix after merge: the J2 walk test cites the reading in goal.reached's evidence
  - PRD M10.4: fix: tests that can fail for the gate's SM-13 and failed-lane behaviour
  - PRD M10.4: fix: SM-3 allows a function's name only on a system row
  - PRD M10.4: fix: SM-1 does not accept a reading written after the claim
  - PRD M10.4: fix: the proof report names every SM-6 gap, and the gate keeps the whole report
  - PRD P4: fix: Identity's card quotes Priority's no in the owner's words; its net is still tested
  - PRD P4: fix: a workflow named like an inside word keeps its name in the owner's words
  - PRD P4: fix: a test that no read of the department says the agent's inside words, and the decision
  - PRD P4: fix: Priority says its why in the owner's words where it composes it
  - PRD P4: fix: the bargain's summary and the price's why share one word pass, in owner_words
  - PRD P6: fix: a test that an engine offer and a trial each leave one price row
  - PRD C6-C7: fix: the owner-facing fault for '{{' and 'Return ONLY' is said once, whole
  - PRD a1-priority: fix after merge: the no with no workflow from the first on reaches the owner as the one blocked card
  - PRD M10.1: fix: ?fn=&after= with an empty after is every message; a non-number is a 400
  - PRD M5.6: fix: record what the UI port leaves of H1 to H3 and the route, as decisions W2S-1 to W2S-5
  - PRD M10.3: fix: the words walk draws a round, the priced limit card, every act and S4, S11
  - PRD M9.7: fix: render tests for each state of S4, and the five repaint when the ceiling is raised
  - PRD M10.1: fix: GET /api/native/{ref}/messages, the board read for the owner
  - chore(domains): fast-lane data refresh
  - PRD A3-FUNCTIONS F1: fix: goal.done is shown on the page and no run reads it, and Identity says so
  - PRD a3-functions: fix after merge: Adaptation's role words promise Pursue now that W2-ADAPT is on main
  - PRD T3: fix: the design record names the departments and routes the pin case was tested on, and round 3 of the verification
  - PRD W2-IDENTITY: fix after merge: the rule's no test keeps nobody taking a next round
  - PRD j2ui-core C1: fix: the Identity lane and the Map node say the ask the owner stamps, routes as said
  - PRD T3: fix: every GET of the J2 view runs under layers.reading(), and the pin case is tested on every department and route
  - PRD j2ui-core C1: fix: the captured-state done-check reads captured/<run>/state.json.gz and runs
  - PRD a1-audit: fix after merge: the not-met tests meet main's pursuit that reads again
  - PRD M8.5: fix: the post-merge test edits assert the state the real loop reaches, and the readings are bounded
  - PRD M9.5: fix: a round whose thread reaches its limit goes to Identity, and the round is refused on the record
  - PRD M9.2: fix: a round the ceiling refused keeps its number, and a raise asks for it again
  - PRD M9.4: fix: the card for a round's limit speaks of the next round, in the owner's words
  - PRD M5.4: fix: a conflict Adaptation files at a bound carries Priority's ways, and the counter's bound branch is no longer dead
  - PRD M5.4: fix: a limit with no way forward but Stop keeps the owner's stamp card
  - PRD M5.4: fix: the conflict a bargain's limit raises carries Priority's priced options to the owner
  - PRD W2-ADAPT: fix after merge: the plain-words rows and Audit's rows meet the real pursuit and the card with ways out
  - PRD W2-ADAPT: fix after merge: a no that carries Priority's ways out is one blocked card
  - PRD W2-ADAPT: fix after merge: the pursue and round tests meet the real Identity and Priority
  - PRD M8.6: fix: the measure's words say what failed, and name a page by its title
  - PRD M8.6: fix: a reading keeps its worst findings when it holds more than it can carry
  - PRD M9.8: fix: a reopen retires the old cycle's questions, and an old answer moves nothing
  - PRD M9.3: fix: a round is filed only when Priority granted it
  - PRD M9.5: fix: a card names the way that leaves an item out only when it offers it
  - PRD M9.5: fix: the owner's no to any finding leaves the ways out, not only a round's
  - PRD M9.5: fix: the leave-a-rule-out test runs offline, and no identity test may reach the live model
  - PRD A4: fix: a name the interface refuses is made to fit, and the shape row is said in words
  - PRD M5.4: fix: a limit with no way forward but Stop keeps the owner's stamp card
  - PRD Q1: fix: leave_out files the done_items ask without an answers key when it answers no card
  - PRD C4: fix: the extractor and the bundle check ask of the .md only the parts it holds
  - PRD P4: fix: a test that the pane the app serves for Priority carries the prices
  - PRD P4: fix: order as a verb in a why is said again on the pane
  - PRD P3: fix: an ask for less is posted as the line cut short, by the post and not by the covering
  - PRD M9.2: fix: the owner's instruction screen words the round part's inputs by the goal's ceiling
  - PRD M5.4: fix: the conflict a bargain's limit raises carries Priority's priced options to the owner
  - PRD M3.9: fix: a doubt that names a workflow keeps its words, the owner's page says workflow
  - PRD M3.9: fix: a figure that ends a sentence, or is said in words, is never shown in a doubt's question
  - PRD W2-IDENTITY: fix after merge: Identity's way-out tests stand in for Priority's click-time apply
  - PRD U5: fix: a reader's lesser finding on an item does not hide that the item is not met
  - PRD U5: fix: one severity list for the reading, the post and the goal; the worst findings are never the ones dropped
  - PRD Q1: fix: a raise on a card Identity holds a thread for is applied once, by Identity's step
  - PRD Q1: fix: leave and stop on the limit card go through Identity's code, and a leave shapes the plan afresh
  - PRD R5: fix: a stamped line's refused engine is told in the same plain words as a stamped engine
  - PRD R5: fix: a refused engine that breaks no standard is told in plain words, never 'None' or a schema path
  - PRD P4: fix: the why on the pane says the owner's words, not grant, counter, reject or refuse
  - PRD A3 Q5: fix: the gate is timed with and without the journeys line, and the line says its seconds
  - PRD T3: fix: the design record names the paths 'reads write nothing' was tested on, and round 2 of the verification
  - PRD T3: fix: a seeded owner-action walk reads the whole page between every step and the records never change
  - PRD T3: fix: a test for every peek guard reachable from blocked() and _run_rule
  - PRD T3: fix: a read tells no unhonourable pin in the record; the tick does, once
  - PRD T3: fix: tests that Priority's envelope gate (the layer's own body) files its card only on a tick
  - PRD T3: fix: identity_gate's refused branch honours peek, so a panel read after the owner's no files no skipped run
  - A3 P8: The computed status of J3 and J4 at the final head (no file change)
  - PRD UIPORT W3: fix: an atom's attempts are the tries in the latest run, not the engine's runs
  - PRD UIPORT W7: fix: a call's reply is what the step answered, never what its check noted
  - PRD UIPORT W8: fix: workable is drawn only when code checked every item of the reading
  - PRD j2ui-core C2: fix: inside one recorded second the chat follows the ledger's own order
  - A3 P6: the computed status of J1 and J2 at the final head (no file change)
  - A3 P2, P4: the walk tests read their own journey file
  - PRD A3 Q6: fix: the read model leaves out what names code, and the scan reads every string
  - PRD j2ui-core C1: fix: the path rule shortens a path of this machine, not the owner's quoted routes
  - A3 P6: The declared journeys and the function journeys
  - A3 P5: J4.4, a department's rule can only tighten an inherited one (BL-2, partly built: BL-2b)
  - A3 P4: The J4 scenario and the J4.1 test
  - A3 P3: J4 as data
  - A3 P2: The J3 scenarios and the missing edge tests
  - A3 P5: bind J2.5 to the envelope ask wave 2 delivered (BL-6)
  - PRD W2-PRIORITY: fix after merge: contract case 5 test stubs the added part's words
  - PRD W2-PRIORITY: fix after merge: a panel read of a line out of its envelope files no ask
  - A3 P1: J3 as data
  - A3 P3: J2 as data, with its scenario and the three missing tests (P4)
  - A3 P1: J1 as data, with its scenario and the J1.8 test (P2)
  - PRD M9.8: A goal change reopens the cycle
  - PRD M9.5: No silent ends
  - PRD M9.3: File a granted round
  - PRD M8.5: Weigh a reading three ways
  - PRD M8.4: Identity declares done from the reading
  - PRD M5.4: The conflict ask carries Priority's options
  - PRD j2ui-verify: fix after merge: the hostile department's attacker-shaped engine names are planted in warn mode
  - PRD A2 I5: _line_notes through S.validate_workflow; the family and the one entry
  - A1 interface: workflow: the source family (A2)
  - PRD A2 I4: the fixture child, end to end
  - PRD A2 I3: the contract: recipe_of through the patch, cases 9 to 13
  - PRD A2 I2: definition_faults and unchanged_steps; validate gets provided
  - PRD A2 I1: inherit, chain, recipe, and recipes()
  - PRD UIPORT T6: fix: the design record says what round 1 of the verification fixed and what ran
  - PRD M9.6: adaptation/v1 says in its docstring what W2-ADAPT added to it
  - PRD A3 C1: fix: every AI step of a function has a prompt part (ST-6)
  - PRD A3 C4: fix: an ask is held to the ways out its form names (AS-2)
  - A3 F1: a guard that Adaptation's words promise Pursue only when it is built
  - test: the priority prices journal test holds in refuse mode too
  - A3: keep the added blocks clear of the lines other packages edit
  - A1 interface: refuse
  - A3 F9: the README says how the templates meet the function template
  - A3 F8: the comparison script
  - PRD M10.5: Z2 tidy the proof scenario's setup
  - A3 F7: one copy of the banned words, the official rules cannot be lost, two records kept equal
  - A3 Q5: JC-8 in status.py, a declared journey has no status file
  - A3 Q7: The README
  - A3 F6: the pane reads the typed goal, and done is a proposal
  - PRD UIPORT T3: fix: the plan's rule for conditions is a test again, as a strict expected failure until E1 is settled
  - A3 Q6: The data-only API
  - snapshot: A3 role block (A3 F4)
  - PRD UIPORT T3: fix: rule 1 and the word rules are guarded as the spec says, and the guards are shown to fail
  - A3 Q5: The status runner and the gate line
  - A3 F5: the picked template's whole floor reaches the card
  - snapshot: M9.1 the adapt.next cases leave the fixture's records as they found them
  - A3 F3: contract case 14, and the field rule of FT-9
  - PRD M9.3: The pursue scenario end to end (W2-ADAPT F5, done-checks of M9.1, M9.3 and M9.5)
  - A3 Q4: The walk helper
  - PRD UIPORT T4: fix: the hostile department carries attacker-shaped engine and artifact names
  - PRD M8.6: Measurable checks for websites
  - snapshot: Adaptation goal (A3 F2)
  - PRD M9.6: Rounds in the view
  - A1 interface: adaptation: a round in the pane says what it is in the owner's words
  - PRD A2 L3: fix: recipe_faults is total over a recipe out of shape, and says so
  - PRD A2 L5: fix: pin the A2 step-field names as a floor, not an exact tuple
  - A3 Q3: The twelve cases
  - PRD M9.6: Spend by round (Q4)
  - PRD M9.1: Propose the next round (M9.4: never the approach that already failed)
  - PRD UIPORT T3: fix: the read-writes-nothing test can fail: it hashes the records before the first read, in every state, and after every slot of a run
  - A1 interface: priority: spend_by_round in the view
  - PRD UIPORT T3: fix: a panel read no longer files the publish ask or the envelope ask (identity_gate and priority_envelope honour peek)
  - A3 F1: the parts and the words, tested
  - A3 interface: function parts
  - PRD M5.5: Scenario tests for rare branches (Q3)
  - snapshot: M9.1 adapt.next names the items that do not hold, what Audit found and the approach that failed
  - PRD M9.2: The goal's ceiling and priced rounds (Q2)
  - A1 interface: adaptation: the next round, decide.next, round_is_new and the three handlers that hear it
  - PRD M10.5: Z2 Schema conformance counted in refuse mode
  - PRD M10.4: Z1 The proof run reads SM-1 to SM-14 from the record
  - PRD UIPORT T5: fix: the placeholder is 15px as the prototype's, and the walk draws the start screen against it
  - A3 Q2: Resolution, the state of a row, and the site reader
  - A1 interface: priority: the round bargain part, its covering, the ceiling in the view
  - A3 Q1: The loader, the hash and the read model
  - PRD M5.4: Priced options on budget and bargain limits (Q1)
  - PRD M5.4: Conflicts carry Priority's options
  - PRD M5.2: Fit a Library line to the use case
  - snapshot: M5.2 adapt.fit names the Library's line and the engine the kind requires
  - A1 interface: audit: a mechanical check names the page defects it finds
  - A1 interface: adaptation: the make.fit part, the line_is_fitted check and the adapt.fit step
  - PRD M7.5: Artifact forms on every write
  - A1 interface: root: engine.template takes a form
  - PRD M10.3: Words pass
  - PRD M10.2: One API family for runtime departments
  - A3 CORE: ST-9 test, the module's words, two counts loosened
  - A3 C1: layers/lineage.py classifies may_end and side_by_side
  - A3 C5: The function template's constants (L2)
  - A3 C4: The levels, the ask forms, the generated schemas
  - A3 C3: The journey template (L0)
  - A3 C2: Kind, engine and artifact templates (L1, L3, L5)
  - A3 C1: The step template (L4)
  - PRD j2ui-verify: docs after merge: pointers to the J2 page design, the decision rows it settles, the three walk tools
  - A2 L3: tidy recipe_faults
  - PRD UIPORT T6: The gate, the branch check and the design record
  - PRD C7: fix: a SchemaFault is 422 NOT_IN_SCHEMA from every router, not only website_api's
  - PRD C6: fix: a Settings row says the rule tags the way the badge does
  - A2 L5: the classification test and the hygiene test
  - A2 L4: gate ranking
  - A2 L3: recipe_faults
  - A2 L2: merge_recipe
  - A2 L1: words and layout merge
  - PRD UIPORT T5: Documents, Artifacts, Conflicts and an opened atom, for the sign-off list
  - PRD UIPORT T5: the screens the owner's sign-off list points at, and a department that is building
  - PRD UIPORT T5: Chrome end to end and the screenshots
  - PRD UIPORT T3: fix after the rebase onto main: the defect pinned in T3 is mended there
  - PRD UIPORT T4: Hostile strings
  - PRD UIPORT T3: The seeded department and the contract tests
  - PRD UIPORT T2: The render harness and the same-page proof
  - PRD UIPORT T1: Fixtures from the prototype's own runs
  - sutra-ui design: amendment A3, templates at every level and the user-journey template
  - PRD UIPORT W8: fix: a pane is read only when the record holds something for it, and once for each state of that record
  - PRD a1-core-k2: fix after merge: a Settings row prints a typed value in the owner's words
  - PRD a1-core-k2: fix after merge: inputs the other packages added are named, the whole-file copy no longer wins, the pane is the view
  - PRD A1: fix: Adaptation's idea and ladder writers are checked against the interface they now have
  - A1 interface: adaptation: type the idea and the ladder entry
  - PRD UIPORT W7: fix: a call names the atom its step made, so the atom card shows it
  - PRD A3: fix: the fallback copy of the line prompt fills the items slot
  - PRD A8: fix: with the setting on and no agent to shape, the department keeps the Library's line
  - PRD UIPORT W7: fix: a decision's answer reaches the page as the act in the owner's words, never the bare word
  - PRD A8: fix: a cannot reaches the owner in plain words with ways out, not as a plan to stamp
  - PRD A4: fix: the owner reads a fault, not the id of the standard it breaks
  - PRD A8: fix: a made engine that leaves out does, reads, writes or internet is refused, not filled in
  - PRD A3: fix: items no engine names default to the last engine on a line that is not made
  - PRD A8: fix: a line request marked go_on goes to Priority with the doubt named, never to a second doubt
  - PRD A8: fix: a doubt with no 'Unless you say' sentence leaves the fallback key out
  - PRD j2ui-views: fix after merge: two core tests that expected map_view to raise KeyError
  - PRD j2ui-work: fix after merge: a born department's idle shape has its registered line
  - PRD j2ui-views M5: fix: text a builder or a function wrote leaves in the owner's words, and the line is tested with hostile text
  - PRD j2ui-views M6: fix: the real ctx is compared with the stand-in while Identity's question is open
  - PRD j2ui-views M6: fix: status and map_view read an ask that names no engine
  - PRD j2ui-core C4: fix: a bare answer with no ask waiting is refused, not sent to Root as a request
  - PRD j2ui-core C2: fix: only Root's own check speaks as the validator
  - PRD j2ui-core C1: fix: clean() no longer rewrites the owner's own words
  - PRD j2ui-core C1: fix: Identity's open question no longer takes the engines out of the read
  - PRD M8.3: fix: A1.17 and M8.3 name the latest reading's findings and what Identity says of them
  - PRD M8.2: fix: Audit reads what it starts on, the department's deliverable, whatever its kind
  - PRD j2ui-shell: fix after merge: j2ui_api is in the tree, so app.py imports it plainly
  - PRD M8.3: fix: Identity says only what the reading filed, and the owner can see what it noted
  - A1 interface: audit: the latest reading's findings
  - PRD M8.3: fix: the worse verdict stands when code and the reader disagree, recorded and pinned
  - PRD UIPORT W6: the tab and the chat share functions_view's words for an act, and a test pins them
  - PRD UIPORT W3: an atom's results are the latest rows, the latest run first
  - PRD UIPORT W7: the call link looks only near a message, and the tests take the hour and the template's numbers from the record
  - PRD UIPORT W8: Enrichment from the panes' new keys
  - PRD UIPORT W7: docs, preview, call and the call log
  - PRD UIPORT W6: Conflicts, the bargains Adaptation and Priority did not close at once
  - PRD UIPORT W5: Audits, conditions, workable and refs, honest
  - PRD UIPORT W4: Lanes, one for each agent
  - PRD UIPORT W3: Atoms, atoms_v1, sections and agents
  - PRD UIPORT W2: Workflows, one for each engine of the registered line
  - PRD UIPORT W1: Adapter work content: the skeleton
  - PRD a1-audit: fix after merge: the Identity view test files Audit's reading when it sets a department done
  - PRD j2ui-core C4: Identity's question answered for real, with no spy
  - PRD j2ui-core C3: a builder module without its builder is absent, not failed
  - PRD j2ui-core C2: what Identity says of a stamp comes after the stamp
  - PRD P6: fix: the calls median is told from the mean, the least and the most
  - PRD P3: fix: an ask for less keeps the line cut short, and the covering holds it to that
  - PRD M3.7: fix: the done state of Identity's pane is reached with Audit's reading when audited takes one
  - PRD P4: fix: Priority's view builds its pane itself and never asks _j2_part
  - PRD j2ui-shell X6: Root's check as dots on Adaptation's pane (S11), on fixtures
  - PRD j2ui-shell X5: the version line, on fixtures
  - PRD j2ui-shell X4: Root settings > Standards (S18), on fixtures
  - PRD j2ui-shell X1-X3: Settings > Instructions as typed fields (S16), on fixtures
  - PRD j2ui-core C6: Cost and the page-key scan
  - PRD j2ui-shell E6: the rendered capture and the vendor row
  - PRD j2ui-views M6: the tests meet j2ui-core's loader and its real ctx
  - PRD j2ui-shell E5: test_j2view.js
  - PRD j2ui-shell E4: the department opens on the J2 page, under a native bar
  - PRD j2ui-core C5: j2ui_api: the router
  - PRD j2ui-core C4: j2ui_say: the owner's words, routed to the existing writers
  - PRD M3.9: fix: the default fallback says the department unless it is a website
  - PRD j2ui-core C3: j2ui_state: paused, status, outcome and the 56 keys
  - PRD j2ui-core C2: j2ui_chat: the arrival-ordered chat list
  - PRD M3.9: fix: the doubt and its fallback never show the confidence or a part of the app to the owner
  - PRD j2ui-views M6: tidy (the map reads the board at module level, no unused names, no "charter" in its own prose)
  - PRD j2ui-views M6: all four views, end to end, in every cycle state
  - PRD j2ui-views M5: the Board
  - PRD j2ui-views M4: steps, edges, the status pill and what is not recorded
  - PRD j2ui-views M3: the Map's nodes
  - PRD j2ui-views M2: the preview, with links that stay inside their version
  - PRD j2ui-views M1: the Artifacts listing and what may be served
  - PRD M3.9: fix: A1 interface: identity: the doubt's fields are declared on the line request and the ask
  - PRD M2.5: fix: the owner's stamped change wins over a layer's words, and the three tests run on the live path
  - PRD j2ui-core C1: j2ui_common: scope, cache, journal tails, empty shapes
  - PRD j2ui-core C0: The prototype loader for tests
  - sutra-ui design: amendment A2, the class model of the interface layer
  - PRD j2ui-shell E3: the page route and its mount in app.py
  - PRD j2ui-shell E2: the verbatim test
  - PRD j2ui-shell E1b: fonts script (S3), fonts not yet vendored
  - PRD j2ui-shell E1: sync script and the first copy of the J2 page
  - PRD R5: fix: the refused stamp's words are tested to reach the owner's chat
  - PRD R6: fix: root.setup.converse has one owner field, the task, and the spec of record says so
  - PRD M4.2: fix: the line Coordination writes is held to the plan registered last, not to the record
  - PRD R5: fix: the owner is told why when a stamped engine is refused at the grow stage
  - A1 A6: Adaptation starts on the deliverable
  - PRD C2: fix: a gate's check and a rule's check are tested with their function as the engine
  - A1 C11: Tests, then K2
  - A1 C10: Typed options and the line request
  - A1 P3: the born department's Root check reads Priority's real price
  - A1 I6: the test file's header names every step
  - A1 U2: the bundle tests set Audit's typed words aside, and keep their own assertions
  - A1 K3: the line is held against the plan Root registered
  - A1 C9: Views through the layers
  - A1 C8: The page fields from the interface
  - A1 U6: the README names the Audit view fixture
  - A1 A8: Root takes the Library's own engine as the plan names it
  - A1 U6: fixtures for Audit's pane, and done is read from a reading
  - A1 A4: the notes name the standard a fault breaks, once
  - A1 C7: The API
  - A1 C6: Typed owner values
  - A1 K5: Coordination's tests
  - A1 U2: Audit's words
  - A1 K2: Coordination's words
  - snapshot: M6.4 the practices say the owner's rules, not yours
  - A1 R6: root/v1 by reference, typed setup words, root_setup
  - A1 U6: Audit's view and tests
  - A1 interface: audit: the view's latest and each reading's verdicts
  - A1 A9: no-template scenarios
  - A1 P6: tests of Priority's layer
  - snapshot: M6.4 adapt.line shapes with a confidence
  - A1 interface: root: setup.converse has one owner field, the task
  - snapshot: M5.1 adapt.line names the done-when items
  - A1 I6: the contract, whole
  - A1 U5: S-30 readings and the not-read row
  - A1 P2: Priority's words (M2.5)
  - A1 interface: adaptation: the line prompt gains the done-when items
  - A1 I2: Identity's words
  - A1 A2: Adaptation's words
  - A1 interface: adaptation: ADDED_PARTS names the prompt parts the .md bundle does not hold
  - A1 K3: the line is checked on write
  - A1 I1: the failing-step test breaks the step where the runtime reads it
  - snapshot: M5.3 bargain names the estimate and what remains
  - A1 P3: K1's registry and prompt tests take the bodies a layer holds
  - A1 I5: Hear a doubt
  - A1 I1: the registry's tests with a layer that holds names
  - A1 R7: Root's saves are Root's
  - A1 R6: the root prompts snapshot, written before the words move
  - A1 R5: the grown line and the born template are held to the interface
  - A1 A5: Adaptation's view
  - A1 interface: adaptation: coverage on view.adaptation, and the checks of each Root review
  - A1 R3: birth carries six pins and holds the kind's line to Root's standards
  - A1 P5: Priority's writers say who they are
  - A1 interface: audit: the part audit.judge.items and the SENDS row for a reading
  - A1 R4: the registration record
  - A1 P4: Priority's view
  - A1 A8: shape with a confidence
  - A1 A3: proposals cover the done-when items
  - A1 P3: Priority prices from observed spend (M5.3)
  - A1 U4: Audit reads any kind's deliverable
  - A1 R2: Root's check through the workflow schema
  - A1 C5: The snapshot renders what runs
  - A1 I4: Identity's writers say who they are
  - A1 I3: Identity's view
  - A1 I1: identity/v1 by reference
  - A1 K4: Coordination's view and the engine card
  - A1 U3: the deliverable, from the interface
  - A1 C4: The extractor and the split proof
  - A1 C3: The prompt compiler
  - A1 interface: adaptation: the make.shape part and the doubt Adaptation sends
  - A1 A4: the proposal stage
  - A1 interface: priority: the estimate and what remains, the price covering, the prices view
  - A1 U1: audit/v1 by reference
  - A1 C2: The seam
  - A1 R1: workflow_schema.py, Root's standards in code
  - A1 P1: priority/v1 by reference
  - A1 K1: coordination/v1 by reference
  - A1 A7: the practices in place ride on the line request
  - A1 C1: The registry
  - A1 A1: adaptation/v1 by reference
  - PRD M2.1: fix: every DEFS name has a passing example and a failing one
  - PRD m3: fix after merge: the layer schema carries Identity's page as it now reads (never, not refuse)
  - PRD M3.3: fix: every step-1 question of Identity's takes 'just do it', and the tell names the defaults
  - PRD M3.3: fix: what the owner says the department may spend is the most Priority's limits come to
  - PRD M3.7: fix: the poll clock reads the chat on All five and a function's pane, so their cards stay current
  - A1 S9: Lanes and a clean gate in warn mode
  - PRD M3.7: fix: Identity's page says a rule's tags as the pane does, never refuse
  - PRD M3.7: fix: Identity's pane says a closed conflict's split and ruling in plain words
  - PRD M3.6: fix: the conflict card Identity puts to the owner is in plain words, as its line is
  - PRD M3.5: fix: the owner's stamp on words that reach outside reopens a blocked plan
  - PRD M3.5: fix: a card that waits again gets a thread of its own, so the owner's next choice is applied
  - A1 S8: Contract-test helpers
  - A1 S7: The layer package and the recipes in it
  - A1 S6: Generated JSON Schema files and the pointer
  - A1 S5: The sink, the post check and the test fixture
  - A1 S4: Public functions
  - A1 S3: The tables
  - A1 S2: Definitions bound to the writers
  - A1 S1: Constants, types, validator and modes
  - PRD M4.2: fix: before Root's check the Map draws the Brief alone and says No plan yet, as S7 does
  - PRD M3.7: Identity's pane: the cards that wait on you stand wherever the department needs them
  - PRD M4.1: fix: a born word on the board acts only on the plan Root registered, never on its payload
  - PRD M1.7: fix: Identity's pane says the done line of a record from before done-when had items
  - PRD M3.6: One voice, in plain words: Identity signs a department's chat, and a card's words are plain
  - PRD M3.5: A way out of blocked, with options: every refusal on the ledger, the card always answerable
  - PRD M3.4: Rules and done-when items change through the right asks: Identity asks the next point, Priority writes money
  - sutra-ui design: A1.16, one sentence back in its place
  - sutra-ui design: amendment A1, the interface schema layer
  - PRD M3.3: Identity reads the identity against its standard: one standard, and an answer reaches the record
  - PRD M3.1: One record of who the department is: a done-when answer is an item
  - PRD M1.7: fix: Identity's pane draws what it holds once, from its own record when it has one
  - PRD M4.7: fix: on the runtime no Map box opens the Motor, and the viewer serves none
  - PRD M4.2: fix: the Map's line is the plan's; an engine it left out sits under it, said left out
  - PRD M1.7: fix: an old who-may-post note is read again only when it names who posts
  - PRD M4.1: fix: on every kind each engine's first limit is Priority's grant, at registration
  - PRD M4.4: fix: a refused plan on a kind with required engines goes back through the Library, with them
  - PRD M1.7: fix: Identity's pane shows the goal, done-when and rules from the record
  - PRD M1.7: fix: the owner's words a function carries on stay as they said them
  - PRD M4.1: fix: a born word on the board is read from its payload, and one that names no engine changes nothing
  - PRD M4.6: fix: Priority's card on a registry department says what it admitted, not a queue
  - PRD M4.7: fix: no timetable before Root's check, so the pane says No plan yet
  - PRD M1.7: fix: an engine added says whose word added it, whole
  - PRD M1.7: fix: Coordination's who-may-post check says each act in the owner's words
  - PRD M4.7: fix: a reason that already says waits is not said twice
  - PRD M4.6: fix: the runtime pane test finds the queue on Coordination's timetable
  - PRD M4.4: fix: a counter that drops Check says asked for less on the record
  - PRD M3.7: Identity's pane
  - PRD M4.7: Coordination's pane and the engine card
  - PRD M4.6: The queue belongs to Coordination; Priority never orders
  - PRD M4.5: Hand-offs, hold reasons and ties from the record
  - PRD M4.4: Required engines (Q12)
  - PRD M4.3: Coordination's timetable is its own state
  - PRD M4.2: The line is what was granted
  - PRD M4.1: Registration by the right functions
  - PRD M3.6: One voice, in plain words
  - PRD M1.9: fix: a function's page repaints when its template, a field's value or a step's name moves
  - PRD M1.7: fix: every tab of a function's pane says the owner's words
  - PRD M3.5: A way out of blocked, with options
  - PRD M3.4: Rules and done-when items change through the right asks
  - PRD M3.3: Identity reads the identity against its standard
  - PRD M3.2: Root drafts done-when items at birth
  - PRD M3.1: One record of who the department is
  - PRD M0.6: fix: the chat says Identity's question once, on its card, and the answer once, under it
  - PRD M2.4: Covering checks fail loudly
  - PRD M0.5: fix: a department that is not a website is never called a site
  - PRD M1.4: fix: the Org sheet's name is the new department's name
  - PRD M1.9: fix: the repaint signature holds everything the screens show
  - PRD M1.8: fix: Between them shows what each function did, not the words it carried
  - PRD M1.1: fix: a department switched off after its goal is reached says stopped
  - PRD M1.7: fix: the older cards under each function's page say the owner's words
  - PRD M1.7: fix: Identity's ask and tells, and Root's check, read in the owner's words
  - PRD M1.1: fix: a running function's line says the owner's words
  - PRD M0.3: fix: a kept judge step keeps how it was read
  - PRD M0.6: fix: a yes, ok or no that says more answers Identity's question through Root
  - PRD M1.4: fix: the Org sheet says where Root puts the new department
  - PRD M1.5: fix: the deliverable takes the ok tint for every kind of department
  - PRD M1.8: fix: All five keeps the record's counts on the hover, never at rest
  - PRD M1.1: fix: the last act is what the function did, not the words it carried
  - PRD M1.1: fix: one stopped word on the Map, the list, All five and the pane
  - PRD M1.7: fix: the bargain and a dropped plan read in the owner's words
  - PRD M1.1: fix: the suites run the functions read tests
  - PRD m0: fix after merge: the suites run the ledger and the lane tests
  - PRD m0: fix after merge: name the core plugin's Native skills
  - PRD m0: fix after merge: the private-token test no longer matches a random id
  - PRD m0: fix after merge: the functions read says the unread state
  - PRD M0.1: fix: a __main__ block is the block, not the word
  - PRD M0.6: fix: on Root's chat, the card names the department that asks
  - PRD M0.3: fix: say plainly why a version was not read
  - PRD M0.6: fix: Identity's question is never closed by a stamp
  - PRD M0.7: An honest Root-check event, and the missing token
  - PRD M0.6: Identity's question as a card in Chat
  - PRD M0.5: Thin words become an answerable question
  - PRD M0.4: Envelope holds reach the ledger
  - PRD M0.3: An unread version is never 'clean'
  - PRD M0.2: The ledger appends without reading the file
  - PRD M0.1: Test lanes run what they report
  - PRD M1.1: fix: read the board once per functions read
  - PRD M1.5: Map extras after MK-8 (badges, lines, speaks-to, dropdowns)
  - PRD M2.1: fix: run the function prompt tests in the suites
  - PRD M2.3: fix: Settings says no run reads Adaptation's decide yet
  - PRD M2.2: fix: tell the owner truly that no run reads Adaptation's decide
  - PRD M1.9: Refresh without flicker
  - PRD M1.8: The 'All five' overview (proposal, MK-8)
  - PRD M6.1: fix: a doc test for the M6.1 done check
  - PRD M1.7: Each function's pane mirrors its function page
  - PRD M6.1: fix: cut the proposal to two pages, with the detail in appendices
  - PRD M6.1: fix: state the Pages form a shaped writer meets for Check
  - PRD M6.1: fix: keep a kind's required engines, and ask when one cannot serve
  - PRD M1.6: Function rows carry a state (proposal, MK-8)
  - PRD M1.5: Map: the NOW line and honest function boxes (ruled design)
  - PRD M2.3: Settings > Instructions
  - PRD M1.4: Every new department is a runtime department
  - PRD M2.2: The owner's changes, kept in the records home and applied by an ask
  - PRD M1.3: Function colours and the waiting ring
  - PRD M2.1: Prompts load from .md files, byte for byte
  - PRD M1.2: Speaks-to and made-by from the record
  - PRD M6.1: A design spike in the prototype (desk spike)
  - PRD M1.1: The functions read model
  - sutra-ui design: PRD for the department's five functions, and the build's decision log
  - seo_agent: symmetric +/-5% word band, and a distinct figure-comparability rule
- Changed: 687 file(s), +156569/-2065
- New test suites: test_covering_checks.py test_function_prompts.py test_functions_view.py test_j2_identity.py test_j2_ledger.py test_j2_metrics.py test_j2ui_api.py test_j2ui_artifacts.py test_j2ui_atoms.py test_j2ui_audit.py test_j2ui_board.py test_j2ui_chat.py test_j2ui_common.py test_j2ui_contract.py test_j2ui_map.py test_j2ui_page.py test_j2ui_proto.py test_j2ui_render.py test_j2ui_say.py test_j2ui_site.py test_j2ui_state.py test_j2ui_sync.py test_j2ui_verbatim.py test_j2ui_work.py test_j2ui_xss.py test_j2view.js test_layer_adaptation.py test_layer_audit.py test_layer_board.py test_layer_checks.py test_layer_contracts.py test_layer_coordination.py test_layer_core.py test_layer_function_template.py test_layer_identity.py test_layer_inherit.py test_layer_journey_j1.py test_layer_journey_j2.py test_layer_journey_j3.py test_layer_journey_j4.py test_layer_journeys.py test_layer_lineage.py test_layer_models_api.py test_layer_models_core.py test_layer_models_docs.py test_layer_models_equiv.py test_layer_models_guard.py test_layer_models_hooks.py test_layer_models_owner.py test_layer_models_port.py test_layer_models_rules.py test_layer_models_stream.py test_layer_models_types.py test_layer_models_ui.py test_layer_pins.py test_layer_priority.py test_layer_prompts.py test_layer_pursue.py test_layer_registry.py test_layer_retire.py test_layer_root.py test_layer_schema.py test_layer_templates.py test_layer_writers.py test_models.js test_prd_docs.py test_run_lanes.py

## 2.306.25 (2026-10-09)

- Mac: Settings > Download & install now installs the incremental update (about 3 MB) instead of returning an error and falling back to the full 259 MB DMG.
- Windows: incremental updates. Each release publishes Sutra-win-x64.manifest.json and .delta.tar.xz; the app rebuilds its install folder from them, checks every file, and swaps it in with rollback. Any miss downloads the full installer as before.
- Windows: the update helper starts with CREATE_NO_WINDOW instead of DETACHED_PROCESS.
- New tests: test_update_manual_button.py, test_update_e2e_windows.py; test_update_delta.py now passes on Windows.
- Released from Windows without the local release-script gates or the Mac beta smoke (23 Python gate files fail on Windows on main); CI's guard, panel and engine checks ran.

## Unreleased

### J1 and J2 as the department page describes them

Build record: `docs/superpowers/plans/2026-10-07-j1-j2-published-design-prd.md`.

- **A department is born on a real model again.** Setup's Shape step failed every live founding: the model named its template as `{"id": "website", "version": "1"}` and the check wanted `{"id": "department/website", "version": 1}`. The route and the template reference now follow from the kind, in code.
- **Root's questions are the AI's.** The converse step is a model step with an instruction in `engine-templates/setup.json`; the keyword test and the three fixed questions remain only as its offline draft. `just do it` still ends the questions.
- **An answer reaches the open question** when the organisation already has a department, and when the answer starts with "yes" or "no".
- **Two departments asked for:** the first is made with its own goal; the second is offered as a chip in Root's tell.
- **A Setup that cannot finish says so** and closes the Request, as does a refused preview. The birth is told once (the tell was written twice in 2 of 13 foundings).
- **A CLI error reply counts as the model being away**, so the 30, 120 and 600 second waits apply.
- **Agent activity follows the department as it works.** The tab was read once when it opened and stopped at "Write started" while the engines went on; it is now read on the screen's clock and painted again only when the record moved. The ledger no longer says Audit "found nothing" straight after Audit files findings.
- **J2 is the department's own life, on its board.** At the hand-over the cycle starts by itself: Identity finds the identity good enough or asks; Adaptation proposes the workflows (the Library's line, or its own); Priority grants, refuses or counters inside the board's bounds; a refusal or a bound goes to Identity, and what Identity cannot settle is one ask; Root's check registers the workflow on the department's record. No workflow runs before that.
- **The J2 ledger is written where the work happens**: the bargain's posts, each run's slot, start, filed version and end, Audit's reading, and `goal.reached` when done-when holds.
- **The organic kind's line is no longer stamped by the owner**; Priority and Root's check pass it (S-18).
- `J2_FLOW_V1` is on unless set to `0`, `false` or `off`; off, a department runs as it did before. Stop and the department's own Start agree. `/api/departments/{ref}/j2…` answers beside `/api/dept/{ref}/j2…`, with `/j2/answer` and `/j2/resume`.

## 2.306.24 (2026-10-07)

### Shadow learns its memory and personality

- Shadow records what it learns about you and how to work with you, and re-uses it on later tasks (`sutra-ui/shadow_knows.py`).
- A task whose outcome does not apply (no typo to fix, a change already made) now asks to be closed with a one-tap Close / Keep going, instead of running until its turn budget fails it. Shadow still cannot end work by itself.
- Text fields Shadow creates (its typed questions, the task chat line, settings and memory boxes) keep focus, caret and draft across background refreshes.
- Shadow suggests a switch change (Acting, Before "done", Replies, Checking in) when it sees the same signal in three tasks or chats within 30 days; you answer Yes or No on a card, and a pattern never changes a switch by itself.
- "Ask first" now holds the opening brief before any worker starts, so a new task asks before it acts.

### Settings > Updates no longer fails with "/api/updates -> 500"

- A GitHub connection that dropped part-way through a reply (`http.client.IncompleteRead`, not an `OSError`) escaped the update check and blanked the screen with a 500, seen on Windows. It now reads "could not reach GitHub" on that row, and the same drop during a download is resumed instead of failing the stage.
- The check can no longer 500 for any reason: a component that fails shows "check failed" on its own row and the other rows still render. Pinned by `sutra-ui/test_update_check_network.py`.

### Root Setup — published J1 journey

- Root keeps one versioned Request conversation, asks one question per turn, and resumes it after restart; `just do it` applies disclosed Library defaults.
- A clear request creates automatically unless an effective inherited `ask` rule matches. Setup records a versioned department template or the explicit organic route.
- Founding reconciles one child, the five functions, goal context, born engines, one `j2_ready` event, and Root's final tell without running J2 work.
- The founding path now imports and locks correctly on Windows as well as POSIX release hosts.

### SEO agent

- Candidate-respecting language rule, faster write phase, and the author's word limit enforced for written and edited articles.

## 2.306.23 (2026-09-30)

- Released from v2.306.22-beta.1-desktop..HEAD: 1 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - sutra-ui: a message typed while Claude only writes switches the reply by itself; no Send now button
- Changed: 6 file(s), +109/-44

## 2.306.22 (2026-09-30)

## Sutra Desktop: the line made on the fly, after review

- a site made by an engine shaped on the fly goes on the host only once its version is on the record, so the record and the site never disagree
- a shaped line with a fault (a name the Library already uses, a name twice, a step that reads what nothing before it wrote) is refused whole and you are told; nothing is added in part

## 2.306.21 (2026-09-30)

## Sutra Desktop: a line made on the fly

- a department can be born with no engines (the organic kind): from your words Adaptation shapes the engines the goal needs, puts the line to you once, and your stamp adds them; the first starts on your words, each next on what the one before it filed; every engine reads the internet
- what goes out (a site) asks you first, whichever engine makes it; a site made this way is served at the department's address
- the Human Simulation goal "a website from words, engines on the fly" (qa/sim/goals/website-on-the-fly.json) and its runs

## 2.306.20 (2026-09-29)

## Sutra Desktop: the organisation is its chat

- the organisation's row on the Org structure screen is the chat with Root and nothing else; Root is not a row of the tree nor a tile of the chart; the departments Root makes sit under the organisation
- Root settings behind one button: what Root does, On or Off, its rules, the departments it made
- founding lands on the organisation; a department born from the chat slides into the tree

## 2.306.19 (2026-09-29)

## Sutra Desktop: ask the department about its own work

- a question in the chat is answered from what the department filed last (its report, its pages), not only from counts; a tool's department speaks no website lines
- the New organisation sheet asks what the first department is for, in your words; a tool, a desk or a list is set up here as well as a site

## 2.306.18 (2026-09-29)

## Sutra Desktop: the internet is a given

- every function and engine can search the web and open pages on its own; no ask, no stamp and no shaped engine for reading a page
- words that name a page or a subject are filed at once and the department reads what it needs; an idea for a new capability still becomes an engine you stamp
- the prompts the department's functions work from are shorter and plainer

## 2.306.17 (2026-09-29)

## Sutra Desktop: an engine you added survives the update

- an engine born from your idea now lives with your records, not inside the app, so an update keeps it; a department whose engine the app can no longer find says so on its card and in Health instead of failing to open
- first words that name nothing to build from ("New website") get one question back, what the site is for and about whom, before anything is planned
- with 2.306.16: the line waits for the engine your words need; an added engine weighs new words before searching again; Audit reads what your engines filed; a function's chat keeps you there

## 2.306.16 (2026-09-28)

- **A correct agent answer at classify is applied instead of refused for its rank**: the three acts were on a stringency ladder, so an ASSERT ranked below a QUERY and a right answer lost. They sit on ONE rung now - an assertion is not below a question - and the more confident answer wins, in either direction, with an answer that is not an act still refused. Found live: the classifier read \"as expexted\" as a QUERY with no evidence at 0.2, the agent answered ASSERT at 0.8 with its reason, and the ladder threw it away. Tests: test-tier 62.

## 2.306.15 (2026-09-29)

## Sutra Desktop: your words get the engine they need

- when your words need the internet and no engine of the department reaches it, the ask says so and a stamp has the department's own Adaptation shape an engine for it; you stamp the engine, it runs at once and files what it found with the page each fact came from
- Priority is shown the engine it prices: what it does, what it needs, what it costs a day; when it refuses, you are told why and what you can do
- a second department under the same Root gets a new name; a name that already exists is said back and your words go to that department
- the tree marks a department at work

## 2.306.14 (2026-09-29)

## Sutra Desktop: what you are not sure of stays out until you say

- a fact you say you are not sure of is left out of the site and you are asked at once which are right; before, it could become a page and go live
- the ask to set up a department is one line, your goal's first sentence, not the whole goal back
- in a function's chat the same thought twice in a row is one line

## 2.306.13 (2026-09-28)

- **Every code step now says how sure it is, and classify asks when it had nothing to go on** (RT-25). classify derives a confidence from its own branches (no signal 0.2 - the default fires - stage-1 0.3, mixed 0.6, one clean signal 0.9, corroborated 0.95); resolve turns the matcher score it already computed into one; depth reports whether its inputs were live or degraded. Each number carries the sentence that produced it, and the step-log row prints it beside the tier as `code@0.2`. classify carries the first threshold, 0.25, which fires only on the no-evidence case: the agent is asked which act the message performs and the answer is RECORDED, never applied backwards to labels already emitted. resolve and depth stay unset until the log shows where an ask would pay. Tests: test-tier 60, test-step-log 36.

## 2.306.12 (2026-09-29)

## Sutra Desktop: a function's chat is the one you already have

- a click on any of the five functions' Chat shows that function's existing chat from the record: what you said to it, what it answered, its own thinking as quiet lines between, and a box to say more; it never starts a new chat and never asks you to
- words said in a function's chat still go through Identity, the one door, and come back into that same chat
- a department not on the engine runtime keeps the chat it had

## 2.306.11 (2026-09-29)

## Sutra Desktop: what the person found on 2.306.10, fixed

Three sites were walked end to end on the Beta by clicks alone (Parasthi Hospital, Namrati, Kriti Organics) and every miss became a fix with a test:

- a rule the person stamped is a check the line runs: a build that breaks it never goes live, is sent back with the finding (twice at most), and the person is told
- the panel never waits on the model inside a read: no more 25-second stalls around a publish
- the app opens on Org, the one-screen Org, whatever old row this Mac remembered
- a department Root has just made wears its own view at once, without a reload
- a stamp inside a department, a Stop and a Start are turns of the chat; the working line says "page 3 of 8" and is gone when the department is Off
- the department asks for what it lacks in the person's words; an answer to its own question is taken as the facts, never as a rule; what reaches outside the site is named (an email, a phone, an address)
- Plan says which pages it planned; the goal is said once on the whole chat; the chat keeps its place across a paint and moves only when a turn lands; Root's box invites words for a department that exists

## 2.306.10 (2026-09-28)

## Sutra Desktop: what the first Human Simulation run found, fixed

The app was walked as a person (Parasthi Hospital, from Org to a live site in 3 minutes) and the facts the person then gave in the chat vanished in a failed handling nobody saw. This release:

- a step a request does not need never fails the request (the skipped step's check is no judgement)
- a request whose handling failed is said back in the chat: "I could not act on this: ... Say it again, or say it differently."; Health's Front door counts it
- the person's own words are shown whole in the chat, never cut at 220 characters
- the department chip in Root's chat opens the department; the tree learns of a department Root has just made, without a reload
- the Human Simulation program itself ships in `qa/sim/` (person, goals with verifiable outcomes, the agent's runbook, run 1's ledger, findings and report)

## 2.306.9 (2026-09-28)

- **A message typed while a Claude reply runs is handed to Claude at once**: it is folded into the running turn at its next step, or runs right after; the pane says "handed", or "queued" with the reason (Shadow driving, other model or options, provider switch, an earlier message waiting). Echoes (`--replay-user-messages`) are matched by order, not text, so an attachment or an expanded slash command cannot leave the pane waiting for a turn that never comes. Only a turn the chat opened takes a handed message; Shadow, mission and helper turns never do.
- **Stop is Esc**: an interrupt control request ends the reply and keeps the process, so the next message has no cold start; an interrupt unheard for 15s falls back to the old kill. A stopped turn reaches observers as `stopped`, not as an error, so Shadow no longer raises a "hit an error" rescue for the founder's own Stop. Tests: test_midturn_messages 15.

## 2.306.8 (2026-09-28)

- **An agent answer that names a department is resolved against the register instead of being thrown away on spelling**: across 34 live examples the agent answered with the name ("Website") or the whole listed line ("Learning & Onboarding = dref-ccf...") in 8 of 17 refusals. Resolution is exact and register-backed - an address inside the text wins, otherwise an exact case-insensitive name match on one and only one department; anything ambiguous or unknown is left untouched and still refused, so an agent still cannot mint a department. Tests: test-tier 60.

## 2.306.7 (2026-09-28)

- **An agent may now correct the code, not only fill a blank**: on the same rung of a step marked `correct_on_confidence`, a DIFFERENT answer from a MORE confident agent replaces the code's, provided the register already holds it. Minting stays impossible and depth keeps the strict ladder, where a lower number is refused whatever the confidence. Every decision row now says which it was: the agent agreed, the agent corrected the code with both confidences named, the answer was refused, or the agent could not be reached. Only placement carries the mark. Ruling and reversal trigger: RUNTIME-ACCEPTANCE-CONDITIONS.md section 4a. Tests: test-tier 52.

## 2.306.6 (2026-09-28)

- **An agent answer that arrives is now heard**: the settle ran in the same event that started the ask, milliseconds later, so it always recorded "unreachable" and a real answer arriving seconds afterwards was ignored. An ask still inside its own timeout is now left unsettled and settled by a later event; only an ask past its timeout, or one that could not be made at all, records the code's value as the one that stands, and the two say which they were. Found by running 2.306.5 live. Tests: test-tier 44.

## 2.306.5 (2026-09-28)

- **The standby agent now actually answers**: the ask wrapped its call in `timeout`, which macOS does not ship, so on a Mac every ask exited 127 and took the unreachable path while the suite stayed green. The call is bounded by the runtime's own watchdog instead (`kill -0` poll, `pkill -P` on expiry), and three suite cases now run the built-in caller itself - an answer parsed out of the caller's text, a slow caller cut off by the watchdog, and an unreadable answer refused rather than invented. Found by running the release live, not by the tests. Tests: test-tier 42.

## 2.306.4 (2026-09-28)

- **A step that is unsure now asks an agent, and a turn can be replayed through its own code** (founder conditions C6-C9, 2026-09-28). `runtime/rules/tiers.json` gains each step's field, its stringency ladder and one measured threshold (placement 0.5, with the measurement and a reversal trigger recorded); `runtime/lib/tier.sh` asks the standby agent when a code step lands below its threshold - detached, so no model call sits on the turn's hot path - applies the answer only when it RAISES stringency, refuses an address the register does not hold, and keeps the code's own answer marked unresolved when the agent cannot be reached. Every decision is recorded with source, confidence and one line of reason, and the step-log row prints `code<agent` when the agent answered. `sutra-steps replay` re-runs classify, resolve and depth on the turn's own recorded inputs and reports SAME or DIFF per step; a step that cannot be replayed says so instead of being counted. Also: the review row no longer prints an empty byte count, and a killed step logs its reason. Tests: test-tier 35, test-step-log 31.

## 2.306.3 (2026-09-28)

- **Every step now prints its own log row, with the input it read and the output it produced** (founder conditions C1-C5 and C10, 2026-09-28). The runtime writes one row per step to `<turn>.steplog.jsonl` when the turn opens, when a step's status changes at a tool call, and again at Stop, so a step that never ran says so with its own status instead of being dropped. Every field is derived from files the runtime itself wrote, the file is runtime-owned so no tool call can forge a row, and the rows print to the terminal as they are written. `sutra-steps log` reads them back. `runtime/rules/tiers.json` declares as data which step is decided by code, which by the session model and which by an agent, plus the three standing rules (an agent may only raise stringency, the code's answer stands when the agent is unreachable, every answer records its source); thresholds stay null until measured over 200 turns. Tests: test-step-log 26. DeepSeek review folded (4 of 6 P1 fixed, 2 refuted by the suite).

## 2.306.2 (2026-09-28)

- Released from v2.306.1-desktop..HEAD: 5 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - sutra-ui: every Library shelf page carries the way back to Org structure
  - sutra-ui: the Org button opens Org structure whatever the saved pick; Settings columns follow the pane
  - sutra-ui: on the screen the five are functions; "internal system" stays inside
  - sutra-ui: every engine starts by its own activation; Start is one button
  - sutra-ui: the engine runtime, behind a switch, with its screen
- Changed: 13 file(s), +4898/-32
- New test suites: test_engine_runtime.py

## 2.306.1 (2026-09-28)

- The website department's motor starts only in the app itself, and it stops the moment the app closes.
- Sutra Beta keeps its website departments in its own folder, apart from Sutra's.

## 2.306.0 (2026-09-27)

- A website department that runs itself. In Org, the Edit menu's "New website organisation…" founds a new organisation with its Root and a Website department from one line.
- Give the department a goal and it plans, writes, checks and publishes the site with nobody driving. The first publish waits for your stamp; after that an ask goes live by itself.
- The department's screen shows its map, System status, the motor, each engine, every version with its trace, the live site, and Put back.

## 2.305.0 (2026-09-27)

- Now is redesigned: with nothing waiting, a greeting and one bar sit in the middle of the screen; when something needs you, it appears under the bar as a single clickable row, with updates below.
- One small mark in the bar says the state (All clear, Checking, Offline, Paused, Sending); clicking All clear shows what is running and what finished today, and Offline retries.

## 2.304.5 (2026-09-27)

- Released from v2.304.4-desktop..HEAD: 1 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - sutra-ui: the updater logs why a delta update fell back to the full image
- Changed: 2 file(s), +32/-0

## 2.304.4 (2026-09-27)

- Released from v2.304.3-desktop..HEAD: 3 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - sutra-ui: Org in the rail opens Org structure directly, no one-row accordion
  - sutra-ui: download-resume test no longer writes the real update folder
  - sutra-ui: an unusable staged update never blocks a real one
- Changed: 6 file(s), +100/-34

## 2.304.3 (2026-09-26)

- Released from v2.304.2-desktop..HEAD: 2 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - sutra-ui: one bottom-right snack bar for the app's errors
  - sutra-ui: update card shows download progress, then a ready state
- Changed: 11 file(s), +590/-23
- New test suites: test_snackbar.js

## 2.304.2 (2026-09-26)

- Released from v2.304.1-desktop..HEAD: 3 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - sutra-ui: force-stop test waits for the helper before stopping
  - sutra-ui: Windows desktop app updates itself
  - sutra-ui: update banner moves bottom-right and every state gets a close button
- Changed: 9 file(s), +917/-50
- New test suites: test_updates_windows.py

## 2.304.1 (2026-09-25)

Chat archive is driven only by the app, for every provider's rows.

- Changed: `POST /api/sessions/{id}/archive` and `/unarchive` resolve the row through the read-only resolver that spans Claude, DeepSeek and Codex trees; Codex rows no longer answer 404 (the mark never touches a transcript).
- Changed: `/core:start` writes no `os/` scaffold and no `.githooks` shim in a holding-tier repo (one with `holding/TODO.md`); the founder ruled them out after they reappeared on every start.
- Tests: test_chat_archive.py 12 passed.

## 2.304.0 (2026-09-25)

The Native builder gets a ladder for the how it does not know.

- Added: skill `finding-the-how`, rung 1. Before any how is invented it is looked for in four places, child custody first: the company's own skills and playbooks, the core catalog, the Native page that owns the subject, and the record or the science note. It ends on a HOW card: found with its check, or GAP.
- Added: skill `deriving-a-methodology`, rung 2, the runnable form of Mode 3 (how-of-how). It names a method whose output is a how, runs it inside a budget, and writes the produced how back as a workflow type so the next instance stops at rung 1. It ends on a METHOD card, or GAP.
- Added: skill `synthesizing-a-methodology`, rung 3. When Native has no method, it scans the eleven fields the 2026-06-12 science note names, tests for convergence, assembles a method with a named result behind each step, and places it through the bootstrap's class-B rule; a new altitude waits for the founder's stamp. It halts by reflexivity and escalates with the field scan.
- Changed: `native-builder` routes Understand and Design through the ladder (section 4b, three routing rows, the Design phase in build-loop.md); `native` lists the three as ladder members the Builder invokes; `native-method` hands to rung 1 when a test needs a how nobody knows.
- Added: three eval cases, `finding-the-how-fires`, `deriving-a-methodology-fires`, `synthesizing-a-methodology-fires`.
- Tested: three baseline and three with-skill subagent runs on 2026-09-25; results are in each skill's provenance line.

## 2.303.0 (2026-09-25)

The Native family gets a front door, a coach and a method.

- Added: skill `native`, the front door. It reads the stage from evidence (fix, idea, unverified, claim, testing, supported, untested by choice, refuted, built, canon, status), routes to the member for that stage, and keeps one ideas ledger at `holding/plans/native-ideas/LEDGER.md`.
- Added: skill `native-coach`, a sparring partner for design work: mirror, verdict, steelman, one counter with its evidence rung, Lab card, one question, and what would change its mind.
- Added: skill `native-method`, the scientific method for Native: a falsifiable claim, rivals, a principle check against 16 Native rules and 8 general laws, the cheapest test that could fail, and a kill line set before the run.
- Added: five eval cases: `native-routes`, `native-status`, `native-coach-fires`, `native-coach-agrees` (the coach must agree when evidence earns it), `native-method-fires`.
- Tested: baseline and with-skill subagent runs on 2026-09-25 (11 coach and method runs, 4 routing runs); results are in each skill's provenance line.

## 2.302.0 (2026-09-25)

Browser mode: open Sutra in your own browser, or let an agent drive it.

- Mac: right-click the Dock icon > Open in Browser. Windows: click the tray icon.
- `--browser` starts with no window; `--no-open` writes a one-time link for an agent.
- Each link works once, for two minutes, and pairs the tab with a private cookie.
- `SUTRA_DEBUG_PORT=9229` opens a debug port on this Mac only; off by default.

## 2.301.0 (2026-09-24)

- Chat search in the Chats rail: a search icon beside Recent / Dept / Routines opens a box that finds any chat by title, folder name, or department and routine name, across all history. Matches are highlighted; Esc closes.

## 2.300.0 (2026-09-24)

- Released from v2.299.0-beta.1-desktop..HEAD: 7 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - org: the Library sits at the top right, and swaps the panel
  - The new Shadow suite runs in CI, like the other thirty-three
  - A Shadow conversation outlives not being a task
  - design: six places the Library icon could live, drawn
  - design: the Library by one icon, the lighter option
  - design: the Library as a section inside the Org structure tree
  - windows: make Claude OAuth interactive
- Changed: 16 file(s), +1379/-18
- New test suites: test_shadow_nontask_conv.js

## 2.299.1 (2026-09-24)

- Fixed: Windows Claude sign-in now runs in a visible interactive console, allowing the OAuth fallback code to be pasted instead of exiting immediately on closed stdin.
- Fixed: cancelling or timing out Windows sign-in closes the complete OAuth console process tree.
- Verified: the outer launcher checks `claude auth status` before reporting success; macOS and Linux launch behavior remains unchanged.

## 2.299.0 (2026-09-23)

- Released from v2.298.0-desktop..HEAD: 1 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - Default existing Sutra installs to full access
- Changed: 3 file(s), +241/-0

## 2.298.0 (2026-09-23)

- Added: skill `system-engineering` — design the layer that makes the thing, not the thing: the four-rung ladder from instance to law, when to climb and when not to, the seven-field component contract, the four growth laws, and proof by instantiation rather than argument.
- Added: its three references — the ladder, what a component owes, and how a generative layer is proved at one, ten and a hundred.
- Changed: `native-builder` now routes the first question to it — build this, or build the component that makes these.

## 2.297.0 (2026-09-23)

- Added: skill `native-builder` — one loop for building any part of Native, ending every phase on a check a machine can run.
- Added: its four references — the ten skill sets and what each is proved by, where everything lives, the seven-phase loop, and the published skill-authoring contract checked on 2026-09-23.
- Added: an eval case that fires the skill on natural phrasing, with a criteria grader and a fired grader.
- Note: one skill invoking another is not a documented capability; the skill's routing table is a map for the session, not a call graph.

## 2.296.2 (2026-09-23)

- Fixed: the Windows installer now includes `claude_auth_command.js`, preventing the startup crash introduced by the 2.296.1 Claude sign-in fix.
- Added: release regression coverage that fails if the required helper is omitted from the Windows package allowlist.

## 2.296.1 (2026-09-23)

- Fixed: Claude account sign-in now launches correctly on Windows when Claude Code is installed through npm as a `.cmd` shim.
- Preserved: macOS and Linux continue to launch the Claude CLI directly.
- Verified: Windows command resolution and the 407-test desktop panel suite.

## 2.296.0 (2026-09-23)

- Released from v2.295.0-desktop..HEAD: 9 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - skills: every skill says what it does, not only where it came from
  - website: add adaptive download button
  - release: a beta goes to production unless --beta-only; Mac + Windows required
  - website: Download for Windows next to Download for Mac
  - windows (Stage B, 2/2): spawn node .cmd shims via node.exe + resolved .js entry
  - windows (Stage B, 1/2): build-specific credentials + Windows process spawn/kill/liveness
  - windows: extract node .zip with bsdtar/Expand-Archive (Git Bash tar can't read zip)
  - windows: stage plugin via a temp dir outside the repo (payload is inside the plugin, cp -R self-recursed)
  - windows: build an unsigned installable .exe in CI (Stage A)
- Changed: 26 file(s), +1452/-67
- New test suites: test_skill_categories.py test_win_shim_argv.py

## 2.295.0 (2026-09-23)

- Released from v2.294.0-desktop..HEAD: 1 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - sutra-ui: one round pill for governance and runtime, your turn on the right, motion that fires once
- Changed: 7 file(s), +1024/-221
- New test suites: test_chat_pill.js

## 2.294.0 (2026-09-23)

- Released from v2.293.1-desktop..HEAD: 7 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - nav tests: eight destinations, six rail buttons
  - library: the kinds a department is built from, on their own shelves
  - library v2: two tabs a shelf, tags inside, the account holds help
  - release 2.293.2: version surfaces for v2.293.2-beta.1-desktop
  - release prep for v2.293.2-beta.1-desktop
  - library: the design of a shelf for the kinds a department is built from
  - sutra-ui: a chat's default effort comes from its model's entry in the dispatch policy (founder 2026-09-22)
- Changed: 24 file(s), +9103/-29
- New test suites: test_library.js test_library_api.py

## 2.293.2 (2026-09-23)

- Released from v2.293.1-desktop..HEAD: 3 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - release prep for v2.293.2-beta.1-desktop
  - library: the design of a shelf for the kinds a department is built from
  - sutra-ui: a chat's default effort comes from its model's entry in the dispatch policy (founder 2026-09-22)
- Changed: 10 file(s), +7695/-12

## 2.293.1 (2026-09-23)

- Released from v2.293.0-desktop..HEAD: 3 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - The step that sees the finished shape may finally fix it
  - The card filter stops throwing away the basics it was just sent to find
  - the two gaps a department's own chat hit, fixed
- Changed: 21 file(s), +760/-31
- New test suites: test_card_filter_stakes.py test_shape_pass.py

## 2.293.0 (2026-09-22)

- Released from v2.292.0-desktop..HEAD: 17 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - sutra-ui: slice J -- every function card is the card and its chat, opening on the template's framework
  - release audit: record the 2.292.1 beta skip
  - release 2.292.1: version surfaces for v2.292.1-desktop
  - The links report follows the draft's clutter onto the Edits tab
  - The keyword has to be the same article, or it is replaced
  - The researchers see what readers want, and must ask about it first
  - Find in the article: Cmd+F over the draft and the five tabs
  - A gap may sharpen the angle. A gap may never become it
  - Coverage: say what the draft covered, and why each drop happened
  - Edits tab: what the article was meant to cover, and what it did not
  - Keywords: settle them in the last rewrite, and use the secondaries at last
  - The draft is just the article, and one button to go and edit it
  - Rewrite with AI: the animation, the missing "Use this", and Undo
  - A gap comes from the reader, and the world statement stops being an essay
  - A missing key is said up front, on every path, not only in research
  - Never say "waiting for you" with nothing on screen to answer
  - Ready to read: name the tab the artifact is actually in
- Changed: 68 file(s), +3599/-206
- New test suites: test_gap_and_world.py test_key_preflight.py test_keyword_same_article.py test_research_demand.py test_write_coverage.py test_write_keywords.py

## 2.292.1 (2026-09-22)

- Released from v2.292.0-desktop..HEAD: 14 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - The links report follows the draft's clutter onto the Edits tab
  - The keyword has to be the same article, or it is replaced
  - The researchers see what readers want, and must ask about it first
  - Find in the article: Cmd+F over the draft and the five tabs
  - A gap may sharpen the angle. A gap may never become it
  - Coverage: say what the draft covered, and why each drop happened
  - Edits tab: what the article was meant to cover, and what it did not
  - Keywords: settle them in the last rewrite, and use the secondaries at last
  - The draft is just the article, and one button to go and edit it
  - Rewrite with AI: the animation, the missing "Use this", and Undo
  - A gap comes from the reader, and the world statement stops being an essay
  - A missing key is said up front, on every path, not only in research
  - Never say "waiting for you" with nothing on screen to answer
  - Ready to read: name the tab the artifact is actually in
- Changed: 41 file(s), +3111/-84
- New test suites: test_gap_and_world.py test_key_preflight.py test_keyword_same_article.py test_research_demand.py test_write_coverage.py test_write_keywords.py

## 2.292.0 (2026-09-22)

- Released from v2.291.8-desktop..HEAD: 2 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - sutra-ui: slice I -- every function of a department runs a picked template and carries the live Sutra chat
  - sutra-ui: function templates repository (slice I gate 1): a Default plus Money movement and Product build for each of the five functions, derived narrowing-only; test_function_templates.py is the law (59 checks)
- Changed: 32 file(s), +1774/-35
- New test suites: test_embed.js test_function_templates.py

## 2.291.8 (2026-09-22)

**Shadow is a conversation with one other person, and it answers you in its own words** (founder, 2026-09-21, seventeen passes over the Shadow surface).

**The pane.** Two visible actors and only two: you on the right, Shadow on the left. The worker is how Shadow gets work done, not a third speaker. Worker payloads, tool counts, DONE-CHECK lines, JSON keys, bare URLs and quote runs are refused as speech rather than relabelled — renaming a worker record to "Shadow" was the earlier mistake — and what the worker did is restated in Shadow's own voice. Your first line is a message in the thread, not a header above it. Shadow's rows sat inset because an auto cross-margin was cancelling the flex stretch; measured in a real browser and fixed. QUEUED says "I'm lining this up now" instead of sitting silent, DONE renders a preview of what was produced, verification is hidden on an ordinary success and kept on NEEDS YOU where it is the thing being asked about, and entering the tab selects the first task rather than the fifth.

**What Shadow says.** Shadow used to speak to you only through whatever the worker happened to print. The turn that already runs now authors the sentence: `update` and `result` keys, validated and carried, so every state has a line Shadow wrote, and a finished task says what was delivered instead of "Done." A done-when check that refers to itself ("the summary is accurate") is dropped rather than verified. A proposal and a deliverable are told apart by what was asked for and what is on disk, not by keywords.

**NEEDS YOU is answerable again.** A reply to a paused mission resumed nothing — it reached a mission that was not running and returned early, so you answered into a dead end. It resumes now. Shadow also reads a follow-up before the task reopens, so a question about finished work cannot flip DONE back to RUNNING ahead of being understood; on a finished task, "show me the file" is an answer and only new work reopens.

**+ Delegate is a chat now, which it always looked like.** Every Enter used to be a mission created with your line verbatim as the objective, and then started. Nobody was asked whether there was work in it — which is how "Hi" became a running task that reported "no work requested" and then asked you what you wanted, about a task you never opened. The box now talks to Shadow like every other box, and a task exists only because Shadow answered with one. It lands as a brief; Start stays your press. The Delegate form is untouched.

**A restart that strands a task says why.** A mission held because its worker may still be alive now states which of the two it is — the worker is alive, or no pid was recorded so we do not know. A missed pid is written to the ledger instead of being silent; that silence is why restarts left tasks at PAUSED with nothing to read.

Tests: 59 JS suites green, 4,260 Python checks passing with the 84 pre-existing failures unchanged from baseline (verified by running the suite against a stashed tree). Four new Python lanes (greeting, proposal boundary, the update key, done-then-follow-up) and two new JS lanes, both wired into the DMG Panel step.

## 2.291.7 (2026-09-21)

- Released from v2.291.6-desktop..HEAD: 1 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - Library: a real name on every article, including the ones nobody can claim
- Changed: 4 file(s), +101/-9

## 2.291.6 (2026-09-21)

- Released from v2.291.5-desktop..HEAD: 1 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - Library tabs: a grey chip says what really happened, and the catch-up never retires
- Changed: 5 file(s), +51/-7

## 2.291.5 (2026-09-21)

- Released from v2.291.4-desktop..HEAD: 1 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - Updater: resume a dropped download, and stop blaming the checksum for it
- Changed: 3 file(s), +283/-8
- New test suites: test_update_download_resume.py

## 2.291.4 (2026-09-21)

- Released from v2.291.3-desktop..HEAD: 1 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - Library: every article says who wrote it, and a teammate's dead runs stop showing up
- Changed: 4 file(s), +122/-3

## 2.291.3 (2026-09-21)

- **The five Library tabs now belong to the team, not to one Mac.** Opening a saved article showed its Search picture, Research, Architect and Edits only on the machine that wrote it, because those tabs were built on demand from the run's own working files. Anywhere else they were empty. The tabs are now assembled once when the article is saved, kept beside it, and carried to the team with it, so everyone opening that article sees the same five tabs. What travels is the readable contents, about 28 KB an article; the working files behind them, several megabytes of them, stay on the machine that made them.
- **The articles you already have are caught up.** A one-off pass builds the tabs for every article whose run is still on disk and sends them, once, without touching a version or an editor's name.
- **An article whose steps were never kept now says so.** Before, the tab opened on an empty shell with no explanation.
- **The guide opens with the walkthrough film.** The SEO Writer's guide page explained itself in words alone; it now starts with the video, above How it works, played from YouTube so it is always the current cut.

## 2.291.2 (2026-09-21)

- Released from v2.291.1-desktop..HEAD: 1 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - release: no human between beta and production -- release --auto smokes the built beta on this Mac, then cuts stable at the beta's commit (founder D82, 2026-09-21)
- Changed: 5 file(s), +340/-17

## 2.291.1 (2026-09-21)

- **Release pipeline: no human between beta and production** (founder D82, 2026-09-21: "I don't want any manual look ... do that automatically in beta and then push out to main as well. No human involvement"). `scripts/release-desktop.sh release --auto` cuts the beta, waits for the GitHub build, runs the new `scripts/beta-smoke.sh` on the releasing Mac (download the DMG for this architecture, `shasum -c`, `xcrun stapler validate`, `spctl --assess`, mount and copy Sutra Beta, check the bundle version and channel, launch it on port 8331, wait for the backend's health answer, read the panel token and the panel, state, sessions and Shadow routes, quit) and then cuts the stable tag. New gate `gate_stable_at_beta`: a stable tag is refused when main has moved past the last beta of that version, so what ships is what was smoked. Checklist checks 3 and 7 are now the script's contract. Tests: test-release-desktop.sh section 13b.
- **Sutra Desktop: nothing in the background -- every AI turn on a task is in Shadow's chat or the worker's chat, and the app's own prompts are folded, not hidden** (founder D81, 2026-09-21: "I don't want anything to be in the background of the conversations with the app"; "either it should happen in Shadow Chat or it should happen in Worker Chat"). The one-shot decider fallback is gone: a task's Shadow chat that has died is resumed on its own transcript (else restarted on the record) and asked again, and when nothing can bring it back the turn is undecided and says so in the ledger. The judge that settles a `judge` check now speaks as a turn in the task's Shadow chat (same prompt, same parser) instead of a headless process. The task stream stops dropping the boot, brief, steering and judge prompts: each is one closed grey row ("Shadow wrote the worker's brief", "Shadow judged a check from the evidence") that opens to the verbatim prompt and answer. New lanes test_shadow_d81.py and test_shadow_d81_ui.js; six older pins moved. `shadow_runner.make_decider` / `make_judge` and `app._decide_args` stay unbound until their lanes are retired. Commit ef9d239d (beta.2).
- Released from v2.291.0-desktop..HEAD: 1 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - test_app: TestChatsAreSutrasOwn pins the chat scope it is about
- Changed: 1 file(s), +10/-1

## 2.291.0 (2026-09-21)

- **Sutra Desktop: the chat's chrome moves into the three-dot menu, the live dot holds steady, scrolling up while a reply streams stays put, and six micro-interactions land** (founder 2026-09-21). The provider name, the "this chat only" note and the Full access chip leave the composer and the chat list (the pane menu carries them: Model row facts, new Access row); the rail's live dot holds 3 min past the last write with no pulse; the reader's scroll-up during a stream is honoured. The founder's own turn is plain and left on every chat surface (no gray bubble). Six micro-interactions, design of record `website/preview/chat-micro-interactions.html`: a "New reply below" pill while parked, eased turn arrival with a soft caret, a breathing halo while a chat works, the three-dot menu growing in with a value flash, a smoothly growing composer with Send press and Stop fade, pane fade-in with kept scroll; all instant under reduced motion. Commits 200f77ea, 2caaf82a, c332fdf4, a45b8fb5, ae11f67b, 5aec545d.

## 2.290.1 (2026-09-21)

- **Sutra Desktop: the founder can change their mind mid-mission, and a refused click stops being silent.** A mission at NEEDS YOU now actually amends when the founder redirects it: objective, done_when and version move together, the superseded verdicts are recorded in a revision ledger rather than vanishing between two renders, and the reply restarts the worker whose run loop had already exited. A `founder_confirm` decision draws exactly one Confirm button instead of one in the timeline and another below it. Separately, the shared `apiGet`/`apiPost` now retry once after a panel-token refresh: `PANEL_TOKEN` is minted per backend process, so a window that outlives a restart carried a dead token and every mutation 403'd -- the heal existed since 2026-08-25 but was wired only into the two Shadow surfaces, so Settings -> Access and permissions silently discarded five attempts to switch to Full access over two days. The access screen now renders the refusal it was parking in `S.permError`.

## 2.290.0 (2026-09-21)

- Released from v2.289.9-desktop..HEAD: 3 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - an unclosed fence stops swallowing the reply that follows it
  - release gate: every Shadow JS suite on disk runs in the dmg leg
  - Shadow verifies its own checks, and one mission's work stops leaking into another's
- Changed: 40 file(s), +6046/-220
- New test suites: test_shadow_artifact_evidence.py test_shadow_context_isolation.py test_shadow_decision_packet.py test_shadow_decision_ui.js test_shadow_interactive_forward.py test_shadow_mission_isolation.py

## 2.289.9 (2026-09-21)

- **Sutra Desktop: department screen slice H, ask summaries in screen words, state words refresh after a decision** (holding/plans/department-screen, ACCEPTANCE.md B1 and B2). The request writer composes every proposal summary from one table in the screen's own words — "Write / Edit the goal and rules of <department>", "New role under <department> for <person>", "New department", "Rename", "Move" — so the word charter no longer reaches a card that paints a summary verbatim; rows filed before this keep the words they were written with. Answering an ask now re-reads the cards that read the record the decision changed: the engines answer behind the Engines list and the open engine card for a routine ask, Identity and People for an org ask. Opening a department still costs the three reads Now needs.

## 2.289.8 (2026-09-21)

- **Sutra Desktop: department screen slice G, done-when and rules on the charter, role charters under People** (holding/plans/department-screen, DECISIONS.md DS-1, DS-2, DS-7). A charter's sidecar now carries `done_when` and `rules` (each rule one of go / ask / refuse / always), written through the existing org.charter proposal and read first by Identity, which falls back to the milestones and to invariants and constraints when none is written. `role` becomes a legal charter kind: a role names the person who holds it — or reads `unfilled` — and is listed under People and nowhere else. The Org screen's charter sheet gains a Done when field and one row per rule with its tag. The domains payload forwards the engine's stored `node_kind`, so an organisation that carries a working folder opens the department screen instead of reading as the machine.

## 2.289.7 (2026-09-21)

- **Sutra Desktop: department screen slice F, meters, births, empty and paused states; the department screen is complete** (holding/plans/department-screen, BUILD-PLAN S73-S82). Now carries the calendar month as four bars — runs, asks, refuses, spend — each drawn against the department's own busiest month and never as a number; a meter with nothing on record reads "No reading yet". An engine card carries the meters its records answer as dots (Fit has no record anywhere and is given none), its state word, and a Runs tab that shows no live row once the engine is paused. Adaptation and Priority name the engines an ask brought into being. An empty department still shows all seven groups, each with its one quiet line. One new read under `/api/dept/{ref}`; `org_api.py` untouched.

## 2.289.6 (2026-09-21)

- **Sutra Desktop: department screen slice E, filed work with versions, people, documents and apps** (holding/plans/department-screen, BUILD-PLAN S63-S72). Filed work lists one row per work item with its versions as dots, never a count; opening one shows every version newest first with the word the record carries — in use, waits or retired, derived from the supersedes chain and the placement phase — plus who filed it, where it sits, and a quiet line where no record names a reader. People lists the owner (Identity's own rule) and then any role charters, and a person opens on their name, what they stamp and the asks they answered. Documents and Apps are the Org screen's own rows, opened by its own o2OpenDoc and o2OpenApp. Two new reads under `/api/dept/{ref}`; `org_api.py` untouched.

## 2.289.5 (2026-09-21)

- **Sutra Desktop: department screen slice D, engines with their workflow, runs, data and chat** (holding/plans/department-screen, BUILD-PLAN S49-S62). The Engines group lists every routine whose folder falls under the department with its state word — Running, Paused or Idle — derived from `enabled` and the run lock. Opening one gives five tabs: Engine (made by, runs as, cadence, needs, makes, read by, with a quiet line wherever no record names it and the birth line "From an ask, <date>" when an approved routine.create was decided in the same minute), Workflow (the registered workflow's steps, else what the engine is told to do), Runs (one line per execution row — outcome dot, when it started, duration bar; a live run reads Running with how long it has been going), Data (what its runs filed) and Chat (those same run rows as turns and as the rows themselves). Pause files a `routine.update` ask through the proposal gate and applies nothing: the state word moves only after the ask is stamped. Three new reads plus one narrow POST under `/api/dept/{ref}/engines`; `org_api.py` untouched.

## 2.289.4 (2026-09-21)

- **Sutra Desktop: department screen slice C, the four functions and their chats** (holding/plans/department-screen, BUILD-PLAN S35-S48). Adaptation, Priority, Coordination and Audit each open on their own card with a Chat tab (the shared Summary / Exact component). Adaptation: the changes put forward with the repeat count behind them and the patterns from repeated asks (3+ in seven days), plus a one-click offer to change a rule. Priority: the queue — next, what it runs as, when — off the dispatch records under the department, and the budget as one bar. Coordination: the live board, who holds what since when (routine locks and session heartbeats), and the last hand-off from the placement chain. Audit: each check as a claim, what the record says and a dot — never a score — with what nobody has looked at. Four new reads `GET /api/dept/{ref}/{adaptation,priority,coordination,audit}`; a missing store is an empty card, never a 500. Reads only: `org_api.py` untouched, no new write path.

## 2.289.3 (2026-09-21)

- **Sutra Desktop: the runtime's own blocks reach the governance chip** (founder 2026-09-21: "the work, audit, close, the step trace and the bound query are all there -- add those into the governance block, in detail"). `parseGov` lifts three more families out of a reply, verbatim, into the chip's panel: the STEP TRACE ledger (Step trace), the `+-- DISPATCH --+` box (Dispatch) and the `+== ATOM OPEN / CLOSED / ABANDONED ==+` cards (Work atom). Found while pinning: the runtime-rendered one-line DEPTH and the FLOW one-liner (2.286+) had been leaking into the body as prose; both are captured now, and a prose "DEPTH: 3/5 is what I'd pick" or "FLOW: 3.2 L/min" still stays. Lanes: test_gov_capture.js (16); governance projections 104 and panel 406 unchanged.

## 2.289.2 (2026-09-21)

- **Sutra Desktop: department screen slice B, Identity's card and its two chats** (holding/plans/department-screen, BUILD-PLAN S23-S34). Identity in a department's Functions group now opens its own card: the goal, the done line from the milestones' `done_when` lines, the rules as tagged go / ask / refuse / always lines, the budget as a bar off the task-limits store, and the owner. Three tabs sit above it — Identity, With `<owner>`, With Adaptation — and the two chats render through `dpChatHtml`, the shared Summary / Exact component slices C and D reuse. New route `GET /api/dept/{ref}/identity`; a department with nothing written says "No goal yet" and offers the Org screen's existing write-it ask in one click. Reads only: `org_api.py` untouched, no new write path.

## 2.289.1 (2026-09-21)

- **Sutra Desktop: one row per turn for tool calls; no fixed "thinking" word** (founder 2026-09-21: "the model output call is written one by one, like an output terminal ... there's also thinking written, are both required?"). A settled turn folds its tool calls behind one row (count, kinds by count, failures) that opens into the same cards; a streaming turn draws none at the top, its loader carries the runs and now states a failure; the loader's static "thinking" label is gone, the measured strip shimmers instead. New `toolFoldHtml` (06-render.js); `[data-toolfold]` and `[data-thinkopen]` share `S.thinkOpen`. Lanes: test_chat_condense.js (21) + section 56 in test_panel.js; runner test_chat_condense.sh.

## 2.289.0 (2026-09-21)

- **Shadow v4.2: the asks live in the chat** (founder 2026-09-21: "I typed Yes. and Shadow said my yes does not count; there are no buttons in the chat; remove Retry"). New `mission_engine.pending_asks` / `pending_asks_text` / `apply_answer` / `park_hold` / `unpark`; new `answer` fence (approve | confirm | withdraw | change); the task chat is told `[Pending asks]` before every founder line and the app applies its answer fence bound to the one ask (same one-use approval, same check index); `answer` action for the ask-row buttons; take_over parks a held instruction, resume and hand back unpark it into a question; ask rows and resolved rows in the task stream (`shadowAskRowsHtml`); the Retry button is removed everywhere (the `retry` action stays). Lanes: test_shadow_v42_engine.py (21), test_shadow_v42_routes.py (18), test_shadow_v42_ui.js (7); six Retry pins moved.

## 2.288.1 (2026-09-21)

- **Sutra Desktop: department screen slice A** (holding/plans/department-screen, BUILD-PLAN S1-S22). Selecting a department or an organisation in Org structure now opens the department itself: a list column of Now, Functions, Engines, Filed work, People, Documents, Apps, and a Now card built from real records. New `dept_api.py` (`/api/dept/{ref}/now|running|waits` + `/ping`) reads open proposals cross-referenced by the department's working folder, open atom-ledger rows, and queued or blocked tasks; it writes nothing. New `static/js/20-dept.js` paints them, with Stamp and Refuse going through the existing `decideProposal`, an expired ask showing its default as taken, and an ask that leaves this machine stamped twice. `19-org2.js` gains one delegating branch; `org_api.py` is untouched. Lanes: test_dept.js (38), test_dept_api.py (19), `dept_api.py` joined test_forbidden_calls.py.

## 2.288.0 (2026-09-21)

- **Shadow v4.1: your words set the task, and a finished task reopens** (founder 2026-09-21; SHADOW-V3 section 13, V4-7 to V4-9). A limit said in a task's chat binds that task at once, even mid-run: new `limits` fence (`turns` number or `"none"`, `running_at_once`, scope task or default), `mission_engine.set_task_turns` / `undo_task_turns`, `no_turn_limit` switches only the turn check off, a chip with Undo in the stream. A finished task (done, stopped, failed) reopens on the founder's words through `mission_engine.reopen` (same record, same chats, fresh allowance from the reopen, the new words as the check of this leg) instead of the 409; `say` reopens too; new actions `reopen`, `set_limits`, `undo_limits`; Hand back to Shadow on every finished card. The transition table is not loosened. Lanes: test_shadow_v41_engine.py (25), test_shadow_v41_routes.py (28), test_shadow_v41_ui.js (8); two old 409 pins moved.

## 2.287.4 (2026-09-20)

- **Prompt-time budgets raised** (founder 2026-09-20: "Budget has to be increased now."): `ups.steps_ledger` 6000 -> 10000 ms, the UserPromptSubmit event wall 40 -> 50 s, the host timeout of the UserPromptSubmit hook 20 -> 30 s. Worst-case bounds only; a normal prompt is unchanged. DeepSeek review folded.

## 2.287.3 (2026-09-20)

- **No silent ungoverned turn.** `ups.steps_ledger` gets 6000 ms (2500 was exceeded on a loaded box after a reload; the turn then ran with no ledger and no refusal). A killed native runtime step now prints a systemMessage, not only a stderr line. When a real prompt's ledger is missing at the first tool call, `pre.adherence_gate` opens it itself (shared `sutra_steps_open_ledger`), prints `ledger opened late`, and evaluates the rules as usual; only a synthetic prompt keeps the bootstrap allow. Tests: test-adherence case 12 rewritten, case 16 added. DeepSeek review folded.

## 2.287.2 (2026-09-20)

- **Sutra Desktop: one Org button again.** The one-screen Org (2.275.0) is now the first row of the Org accordion, labelled "Org structure"; the accordion reads "Org" instead of "Old Org", and the rail shows seven destinations. Entering Org lands on Org structure; `flags.org2: false` drops that row and lands on the Workspace or Departments as before. Founder 2026-09-20.

## 2.287.1 (2026-09-20)

- **v2.287.0 never built a DMG, and neither did v2.286.1.** Both died on the dmg leg's "Engine + importer tests" step before a single build command ran. Nothing in either release caused it: the suite is pinned to the departments export checked into `website/domains/`, and the unattended publisher had regenerated that export from one machine's own registry — the fourth time (bb66966, 7973d6c, c991193b, 33b7be5f). That commit is reverted here, so this tag carries everything 2.287.0 carried and actually ships it.
- **The 2.263.1 never-shrink guard did not catch this one, because nothing shrank.** The regenerating machine's registry was a *superset* — 77 rows against 55 — and it added three machine-local roots (Asawa Holding, Claude, Desktop) above the published tree. Both halves of the guard, the row-count precheck and the page-loss dry-run, pass a superset. It needs a root-set check; that is not in this release.
- **The release gates now run the suite that keeps breaking.** `scripts/release-desktop.sh` simulated the Panel step and not this one, so `check` printed READY for both failed releases. `gate_engine_importer` runs the workflow's exact command, names each red test and says what usually causes it. Verified red against the export as 33b7be5f left it and green against the reverted one; release-script unit tests 88 passed.

## 2.287.0 (2026-09-20)

- **Shadow settles its own checks now (D-SH-1).** Across every mission on the founder's install, 9 done-when checks out of 9 were `founder_confirm` and every one carried `proposed_tier: None` — Shadow had never once closed a check by itself. Not distrust: vocabulary. Its only machine lane could read a file, so "the tests pass", "nothing else broke" and "that is the root cause, not a workaround" all fell off the end of `tier_for` and went to a signature.
- **Two new lanes.** A **command probe** (`command_succeeds`) settles "it builds / the suite is green / nothing unrelated broke": an argv list, `shell=False`, floor-screened, confined cwd, bounded clock and output — never a shell string. An **evidence judge** (`judge` tier) settles "root cause, not a workaround": a one-shot process reads `git diff` plus probe output and returns met / unmet / **cannot_tell**. It never sees the worker's prose — `evidence_for` builds its blob from git and from probes and has no transcript parameter to pass one through.
- **`FALLBACK_TIER` moves from `founder_confirm` to `judge`,** which is safe only because `cannot_tell` exists: a wrong routing now costs one model call and hands the row back to the founder with its wording untouched, instead of leaving a check nobody ever answers. A bare `founder_confirm` proposal no longer suffices on its own — all nine live checks reached the founder exactly that way — and mid-mission `ask_founder` is admitted only for floor / founder-fact / taste, with the question screened against its own label. Two refusals in a row and the third is admitted regardless, so the gate cannot ping-pong a mission to death. Unchanged and still the founder's: the three floors, facts only they hold, and taste.
- **The task pane is one scrolling conversation, not five boxes that each scroll** (founder: "no unnecessary scrolls"). A blocked task could put four scrollbars on screen while the conversation sat pinned at its 220px floor and the ask above it took 38% of the height. The briefing card, intervention, thread, log and DONE summary stop being capped self-scrolling blocks; the card is the first message in the thread, sized by its content, and the whole pane scrolls once. A live turn count sits on the one line that never scrolls.
- **Shadow can fill in what the founder already told it.** `shadow_remember` writes one line into either of the two "What Shadow knows" boxes — write-inert by shape: two named boxes, one collapsed line, deduped, capped from the oldest end, and plain editable text the founder reads back and can delete. `shadow_forget` takes it out again.
- **One `x` files a task, a second erases it.** Archived is a place in the list, not an absence from it; the rows sit back and come forward on hover and in focus. The status pills came off the row and the card, so the dot carries the state — QUEUED, PAUSED and DRAFT stopped sharing one identical grey.
- Tests: `test_shadow_verification_lanes.py` (57) and `test_shadow_delete_archive.py` (12) are new; 65 Python lanes and 47 JS suites green, `test_panel.js` 5/5 consecutive. Also carries 2.286.2 (adherence row 6.2), which had no desktop tag of its own.

## 2.286.2 (2026-09-20)

- **Adherence row 6.2: the blueprint's own steps print as they pass.** New PostToolUse step `post.blueprint_progress` runs the blueprint's verify commands not yet passed after every tool call (1.5 s each, 3 s per call), writes `<turn>.progress.json` (runtime-owned) and prints `[sutra <t8>] blueprint step n/N done: <do>` the moment a step flips; slow and manual steps are marked once and left to the sealed Stop lane, which stays the record. The Stop table and `sutra-steps statusline` show the blueprint's steps as a second bar. Tests: test-blueprint-progress 30. DeepSeek review folded (3 P1 fixed, 2 rejected with reason).

## 2.286.1 (2026-09-20)

- **Fixed: the whole-article read-through threw away its own corrections.** The last check before publishing reads the article end to end and looks for contradictions: a rule stated in one section and broken in another, one thing scored on two different scales, two figures for the same thing. To fix them it used to rewrite the entire article, and while rewriting it dropped the source tags: 52% of them in one article and 77% in another on 2026-09-18. A guard correctly refused a rewrite that loses its sources, the single retry made the same mistake, and both articles published with their real errors still in them. One of them states a 45% loss where its own figures give 23%.
- **It now returns each fix on its own**, as the exact sentence to replace and what it becomes, and each one is checked and applied by itself. A fix that would drop a source tag, invent a number, touch a heading or smuggle in a rewrite is refused on its own, and the others still land. A corrected figure the article's own arithmetic produces is allowed, as long as the fix shows which figures it came from.
- **Nothing is dropped silently any more.** Whatever could not be applied is named in the run and kept in the report, so a person can see what the check wanted to change and decide.

## 2.286.0 (2026-09-19)

- **Adherence row 6, slice 1: the gate reads a rules table, not the model's markers.** `runtime/rules/gates.json` declares rules R1-R9; `pre.adherence_gate` evaluates them all on every tool call and names every unmet rule in one refusal. Two judgments become validated artifacts: `<turn>.blueprint.json` (steps with verify commands the runtime runs at Stop; a manual verify counts as open, never done) and `<turn>.build_layer.json` (L1 with promotion fields, or L2 with a reason); `placement.json` answers a no-match, `depth.json` may only raise the rubric's number. Lane verdicts are sealed (HMAC with a per-box key) and only a sealed, corroborated verdict of this or the previous turn counts for step 8; the codex marker is no longer evidence. When the mode is exactly `on`, the runtime arms the rules gate per event and the eleven legacy PreToolUse gate scripts still run but their decisions go to `<turn>.truthdiff.jsonl` and are dropped (`sutra-steps truthdiff`); unarmed they decide as before. The turn's facts, ledger and lane files are runtime-owned. `sutra-steps statusline|pretty|truthdiff`. Tests: test-gate-rules 82, test-adherence 187, test-review-lane 38; parity unchanged with the flags absent.

## 2.285.5 (2026-09-19)

- **Read only is something a person picks, not something a write can leave behind.** The owner's machine opened on Read only again five minutes before the 2.285.4 release that was meant to end it: its settings.json carried `permission_mode: plan` with the `permission_mode_chosen` stamp beside it, written by a POST no log, transcript or UI path identifies.
- **Naming a mode is no longer the same as choosing one.** `save_settings` stamped whenever a mode was named; an echo of the value already on screen names one too, and the server cannot tell the two apart by comparison alone. The caller now states intent -- `chosen`, defaulting True for direct Python calls and False at the unauthenticated HTTP boundary, with the two controls a human presses sending it explicitly.
- **An unclaimed write still sets the mode**, it just cannot pin the floor mode past a restart; one that moves the mode drops a stamp left over from the value it replaced. The app opens on Read only only if a person pressed Read only.
- Tests: six cases in `test_access_options.py`, two at the route in `test_provider_routes.py`; six existing fixtures now send `chosen` because they all mean "the operator picked this".

## 2.285.4 (2026-09-19)

- Released from v2.285.3-desktop..HEAD: 1 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - release prep for v2.285.4-desktop
- Changed: 32 file(s), +2898/-273
- New test suites: test_shadow_delegate_focus.js

## 2.285.3 (2026-09-18)

- **Shadow's workspace keeps its place, its draft and its question.** Six founder reports from 2026-09-18, all of them the same class: a repaint taking away something the founder was in the middle of using.
- **NEEDS YOU kept the turn list and lost the conversation.** `.shwright>.shcard2` was unshrinkable inside a clipping column, so the sign-off list squeezed the conversation scroller to 0px with no scrollbar to reach it. The card now shrinks (capped at 32%) and scrolls itself, the conversation holds a min(220px, 40%) floor, and the question is pinned between the conversation and the composer rather than competing with it inside the scroller.
- **The workspace owns its own scroller.** `.shwork` is the pane's height, so the objective and the brief card stay pinned while the conversation scrolls, and the scroll position is snapshotted before `panesEl.innerHTML` replaces the panes row -- the old inline read measured a detached element and yanked the founder to the tail.
- **"Talk to Shadow" keeps what you typed.** The draft now lives in `S.shadowComposeDraft` and is rendered back, instead of existing only in a DOM node that `render()` replaces; the overlay's card swap snapshots and restores focus and caret the same way `render()` does.
- **A running task looks alive everywhere:** one `shadowTaskPillHtml` for the list row, the card and the workspace header, with the spinner `aria-hidden` and stopped under reduced-motion.
- **Turn 1 is turn 1.** `mission_engine` stamps `turn_open` before the spawner awaits the whole first agentic turn, and clears it if the spawn raises, so the first turn no longer reads "turn 0 of 25" for its entire duration.
- **A failed transcript read leaves what we hold.** `goalMessages` no longer writes null over an on-screen conversation when `/api/sessions/<sid>` 404s.
- Tests: `test_shadow_compose_focus.js` and `test_shadow_task_spinner.js` are new and wired into release-dmg.yml's Panel step; `test_shadow_v4_shell.js` grows the layout blocks; `test_shadow_supervisor_recovery.py` adds 136 lines. Release gates green: 46 JS suites, 26 Panel commands, 62 Python lanes.

## 2.285.2 (2026-09-18)

- **Fixed: the Prompts tab editor took one letter at a time.** The same repaint bug fixed in 2.284.0 for the Library boxes, in a box that fix did not name. The caret restore is now general: any text box that had focus keeps its focus, selection and scroll position through the timed repaint. This also fixes the Memory, Connections and competitor forms.
- **Team Library: an article reaches the team once it has a draft, and not before.** Empty rows made at the start of a run ("Writing…", 0 words) are never sent. One teammate's update had filled everybody's Library with nine of them.
- **The first draft is shared the moment it exists**, as a draft, without anyone having to mark it ready. Marking it ready or back to draft now reaches the team too.
- **Only the person who created an article can delete it**, and the delete removes it for everyone. Everyone can still open, edit and mark any article. A teammate's card says whose it is and has no bin.
- **A row whose run has stopped says "stopped"** instead of spinning for ever.
- **Tests can no longer touch a real install.** The test fixture picks a throwaway folder the moment it loads and refuses a data folder inside ~/.sutra-ui.

## 2.285.1 (2026-09-18)

- **Two holes closed in the adherence gate, and the prints made readable.** An adversarial review of 2.285.0 found that one Write to `~/.sutra-overrides` or a flag file switched the gate off, and that `bash x.sh`, `./x`, `source`, `make` and heredoc interpreters were classed as reads. Now the runtime's own files are runtime-owned (no tool call may name them in a path, a command or written content; the runtime flags are no longer override keys; an override file modified inside a session is ignored until the next one), every Bash segment is classed by its first word and fails closed (shells and interpreters with an argument, unknown programs and relative script paths are mutations; a version or help flag alone is a read), scripts and shebang content under exempt directories are not exempt. The live line is now `[sutra <turn>] lens done (evidence DOWN)  |  cynefin done (clear)` and the Stop print is a checkbox table with one count line. Tests: test-adherence 168, test-overrides 25; parity unchanged with the flags absent.

## 2.285.0 (2026-09-17)

- **Adherence rows 1.1-5: the runtime renders the block stack, brings the lens and cynefin prompts to the step, runs the test command and a second-lane review itself, and reads one override file.** `ups.steps_ledger` now emits a RENDERED STACK from facts (`<<FILL:x>>` for judgment fields) plus the lens/cynefin prompts while pending; `stop.review_lane` detaches the declared `test_command` and a DeepSeek review of the turn's diff, writing `<turn>.tests.json` / `.review.json` (the codex-consult gate accepts a fresh runtime-written verdict); `~/.sutra-overrides` replaces the per-gate ACK env vars (applied by `sutra-turn` before step 0, audited). Row 1.1: the two legacy gates no longer refuse the adherence artifacts, Bash exemption is quote-aware and judged on mutating segments only, the creation Stop check counts a rule-covered path as placed. Tests: test-adherence 121, test-review-lane 34, test-overrides 15; parity unchanged with the flags absent.

## 2.284.0 (2026-09-17)

- **Fixed: the AI edit box only took one letter at a time.** The Library panel repaints on a timer (every second while a run is live), and the repaint put focus back for the whole-article title and body boxes but not for the two per-section boxes. So every keystroke in "Edit with AI" or the by-hand box threw the caret out and you had to click back in. All four boxes now keep the caret. Reported by Aparna, 2026-09-17.
- **New: rewrite a whole article from feedback.** Editing with AI worked one section at a time, which is no use when the problem is the writing across the whole piece. An opened article now has "Rewrite with AI" beside "Edit whole article": paste a review, get the rewrite as a diff, keep it or discard it. It may not add, drop or change a number, a source tag or a heading, and nothing is saved until Save.
- **The writer now knows who the competitors are.** `knowledge/competitors.json` was only ever read when suggesting topics, so the writing pipeline never saw it. One shipped article was about 45% a competitor, with the competitor's name in two headings and its survey as the headline statistic. The writer is now given that list, and a competitor may be the subject of a sentence but never the authority for a claim, never appear in a heading, never supply the article's headline number, and never be mentioned twice in one section. A heading that still names one is caught and rewritten before the article is assembled.
- **One study is no longer written as a verdict.** Articles were claiming a single paper "settles" a question, or that "there is no number at all" anywhere. Both are now banned: the writer says what the study found, names it with its size and years before quoting its number, and says what was actually checked rather than claiming the whole world was searched.
- **Sources are ranked.** Government and official statistics first, then peer-reviewed work, then research institutions, then reputable press, and vendor research last and named as such. The research steps prefer the higher tier too when they have a choice.
- **Four more AI tells are stripped out.** The "not X, not Y" tic, the bare significance line ("that gap matters more than it sounds"), personifying the evidence ("line the sources up and they agree"), and the clever flourish used as a conclusion. All four are now credibility-level faults, with the real examples in the rules.
- **The target register has a worked example.** The writing prompt now carries a real before-and-after of a shipped paragraph, so the model matches a written rewrite rather than a description of one.
- **The FAQ cannot repeat the article.** Questions that restate a heading are dropped and replaced once, checked in code rather than asked for in the prompt.
- **Percentages that read as rival headline figures get their difference stated.** Two survey numbers answering different questions were printed as if they competed. Pairs like that are now found after the body is written and the distinguishing clause (what was asked, of whom, when) is added, with no number changed.
- **A caveat is made once**, in full, where it first matters, instead of being re-explained in every later section.
- **Internal links and the product mention both have to earn their place.** A link only stays if a reader stuck at that sentence would click it, and the product follows the insight instead of opening the thought.
- **The Prompts tab gained two:** the AI-tells ban list, so a content reviewer can add banned phrases without a developer, and the rules for rewriting an article from feedback.

## 2.283.0 (2026-09-17)

- **Adherence row 1: the runtime keeps a step ledger per turn, prints a STEP TRACE, and refuses a mutation until the turn's lens and cynefin artifacts exist.** Three native steps (`ups.steps_ledger`, `pre.adherence_gate`, `stop.steps_close`) behind the per-box flag `~/.sutra-runtime-adherence` (`on|warn|off`, absent = off, kill `~/.sutra-runtime-adherence-disabled`); `bin/sutra-steps` prints the ledger; typed artifacts at `.sutra/turn/<sid>/<turn>.{lens,cynefin}.json` are checked for turn, session, freshness and shape, and a repeated prompt after Stop rotates them so they must be re-authored. The synthetic-prompt guard moves to `runtime/lib/prompt.sh` and now skips task notifications. Tests: test-adherence.sh 108 checks; golden parity unchanged with the flag absent.

## 2.282.9 (2026-09-17)

- **Fixed: a run on placeholder search numbers never said why the research stopped.** With no DataForSEO login, a run said "no DataForSEO login, so none of these numbers are real" once and then carried on regardless — researching, and often failing the thin-material guard, with DataForSEO never named again. One user's run tried three times over 26 minutes on fake numbers, then sat waiting 17 hours with the real cause never repeated. A run with no DataForSEO login now refuses at the top, the same way an empty balance already does, naming what is missing and both ways out (connect it, or ask for placeholder numbers on purpose). Asking for placeholder numbers still runs exactly as before, and a connected login is unaffected. If a placeholder run still comes back too thin to write from, that message now says why: the numbers were never real.

## 2.282.8 (2026-09-17)

- **Fixed: articles saved before 2026-09-16 never reached the team.** `loop.save_to_library` only started pushing a `library` row on 2026-09-16, so every article finished before that sat on its own Mac for good — Devansh's own workspace held 3 Library rows and had sent none of them. A new Library backfill (mirroring the existing idea-sheet one) checks each local row against the team's table and sends only what is missing, once, through the same push path a fresh save uses. It never bumps a row's version or touches an editor field — this is a send, not an edit — and runs by itself on every Mac, including teammates', the next time the workspace tab is open.

## 2.282.7 (2026-09-17)

- **Fixed: every model call dying after an update.** The backend could inherit a working directory an install had already deleted, so `claude`/`codex` calls failed with "the current working directory was deleted". Every CLI launch now gets an explicit, guaranteed-to-exist directory (the SEO agent's own data root), and that specific failure is treated as retryable so a run already in flight survives it.
- **Fixed: a monthly spend limit waited instead of stopping.** That message also names a session reset time, so it was read as a normal usage-limit pause. It is now recognised on its own and stops the run immediately with what to do (raise the limit, or wait for the billing period).
- **Stop moved out of the composer.** While a run was live, the message box was disabled and Send was replaced by a Stop square in the same spot, so one stray click could kill a run that had been running for hours. Stop now lives beside the run's own status line, asks for confirmation past a minute, and the run's duration is no longer shown there. The message box stays usable while a run works — a message typed then is held and delivered the moment the run next asks a question — and a stopped run offers a Continue button.
- **Two research numbers on the Prompts tab.** Researchers (how many personas interview an expert, default 3) and Gap rounds (how many extra evidence rounds fill in what the first pass missed, default 1) are now visible and changeable, saved the way the model-call slots setting already works.

## 2.282.6 (2026-09-17)

- No commits since v2.282.5-desktop; released to rebuild the app from the same tree.

## 2.282.5 (2026-09-17)

- Released from v2.282.4-desktop..HEAD: 1 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - fix: fail release when DMG stapling fails
- Changed: 1 file(s), +3/-1

## 2.282.4 (2026-09-17)

- Released from v2.282.3-desktop..HEAD: 2 commit(s). Each line below is a commit subject from that range, quoted, not a summary of the code.
  - release prep for v2.282.4-desktop
  - Release: automate macOS desktop deployment
- Changed: 3 file(s), +918/-0

## 2.282.3 (2026-09-16)

- **You can talk to a running task, and what you say governs it.** A second door on the task header, under "Open the chat", opens a floating panel that talks to that task's own Shadow chat (the existing `TaskChat.talk` route, which has no tools and so can only answer). It overlaps the brief rather than reflowing it, its history is read from that chat's own transcript so a reload and a restart both redraw it, and it neither spends a worker turn nor interrupts one. A terminal task refuses, and a `mission` fence now amends a draft only -- after Start it would have let a casual question re-scope live work.
- **One memory of the founder.** A talked line lands in the same `founder_says` the instruction composer writes, tagged by channel, so the decider sees everything the founder said -- whether the task chat is alive or the one-shot fallback is answering. The prompt now says the rule out loud: neither channel is a message for the worker, Shadow decides which parts are, carries only those, in its own words. "Say anything" is renamed "Give instruction to Shadow"; its path is unchanged.
- **Standing instructions.** A new `standing_instructions` field holds what currently governs a task -- Shadow's own restatement, sent on every later decision and never consumed, so a constraint stated once is respected on every turn. The decider replaces the set whole, so newer founder intent supersedes older without any edit language, and `founder_says` is never rewritten. Absent means keep, so a fallback decider cannot drop the founder's constraints.
- **The worker writes its own turn report.** The timeline line under each turn is now a worker-authored `REPORT:` line rather than an excerpt, and a turn still in flight shows its number and nothing else.
- **Fixed:** the `seen` cursor on founder asides was never persisted -- it was written to a record the loop then re-read over -- so one sentence steered every later turn for the life of a mission.
- **Release gate:** the eight `test_shadow_v4_*.js` suites are wired into the DMG build's Panel step; they landed after the list was written and were gating nothing.

Tests: `test_shadow_v4_talk.js` (9), `test_shadow_v4_unified_input.py` (12), `test_shadow_v4_standing.py` (20), `test_shadow_v4_report.js` (23), plus 9 new checks at the task-chat route.

## 2.282.2 (2026-09-16)

- **A card you opened stays on Now until you answer it.** Opening a needs-you card marks it seen (the dot stops counting it, the card draws lighter) instead of retiring it; it leaves Now only when its task is approved, answered or deleted. Tests: 1 new feed check, the Now suite moved to the new contract.

## 2.282.1 (2026-09-16)

- **Now shows only what waits on you.** A card lives while its task exists and needs an answer (a brief to confirm, a question, a held say, a paused task to resume); a failed task keeps its card for a day; finished, deleted or resumed tasks lose theirs on the next read, and one task carries one card. Before this the feed only grew (23 cards, 8 for deleted tasks). Tests: 8 new feed checks; 2 lanes moved to the new contract.

## 2.282.0 (2026-09-16)

- **Runtime MVP-1: native steps write the turn's four markers** (input-routed, depth-registered, flow-classified, flow-type-resolved) plus a per-turn facts file, behind the per-box flag `~/.sutra-runtime-markers` (`on|shadow|off`, absent = off); a runtime-written depth body never authorizes an Edit/Write, and a Stop-side shadow diff feeds the fleet flip gate. UserPromptSubmit and Stop host caps 20 s / 165 s (post-phase steps change the cap model to max(parallel) + sum(post)), spec-check 14, selftest native counts.
- **Golden corpus ships complete**: the 250 fixture `.claude/` trees the plugin `.gitignore` excluded since W0a are tracked now (parity was red from every fresh checkout); `test-charcap-parity.sh` fails on an incomplete corpus.

## 2.281.2 (2026-09-16)

- **Ten fixes to the Library from a first real pass over 2.281.1.** One fixed size for all five
  tabs. Open is a margin-bordered layer over the whole window, not a full-bleed takeover. TL;DR
  loses its colour block. Section editing moves to a right-hand panel (hover-to-edit, and the
  pencil's "by hand" / "with AI" choice), replacing the inline block editor — which also had a
  stray CSS class collision making its own mode toggle balloon into a full-screen box. Undo/Redo
  fixed (the save route was not returning fresh history) and brighter. Copy markdown removed.
  Library card trimmed to title, the five tabs, the on/off-topic tag, and Open/Back to draft/delete.
  The on-topic tag now renders, so the three backfilled articles show it.

## 2.281.1 (2026-09-16)

- **Stop really stops, and the run picks up where it left off.** A Stop now kills the model call in flight, and every paid step checks for a stop before it starts more work. A message sent after a Stop continues the same run from its saved steps instead of restarting it. Fixed a bug where a finished wait could write a malformed turn into the chat.
- **Format and word count are decided once and never re-decided.** One `decisions.json` per run holds the format, the word target and the measured competitor band, written about 4 minutes into research; every later step reads it instead of guessing again. Off-topic no longer blocks a run outright.
- **The Library has new card columns and a full-width reader.** Reading typography is fixed (the all-caps bug was a CSS class collision), and there's a new AI-rewrite animation.
- **The Library gets five tabs: Search picture, Research, Architect, Draft, Edits.** Each stacks as its own overlay, with a Purpose button, three more openable files (the dossier, the source check, voices from the field), and edit versions with Undo and Redo. The three existing Library rows are backfilled once with the new fields.

## 2.281.0 (2026-09-16)

- **Shadow runs each task as its own chat, and the Now box starts them.** Type one or many things into the Now box; Shadow splits them into tasks, shows a draft card for each, and Start (or Start all) opens a Shadow chat per task that writes the brief, reads the worker and steers every turn. The Shadow view shows Shadow's words and cards only; the raw chat stays in Chats. "How Shadow behaves" on the What Shadow knows sheet (and a Shadow app in its department) shapes Shadow's voice. When Shadow needs a yes, the exact text sits on the task card with a one-use Approve. The old form stays one click away. Tests: 72 Python checks, 33 JS checks, 5 evals.

## 2.280.4 (2026-09-16)

- **The app is quick again: clicks land, screens switch.** With 1,500+ sessions the panel repainted everything once a second and each repaint took half a second, so presses were swallowed and navigation lagged. The rail label is now decided once per repaint instead of once per row per session, the Now feed repaints only when it changed, and the repository read is no longer restarted by every repaint. Click cost 450-2,066 ms -> 43-170 ms. Tests: 3 new panel checks.

## 2.280.3 (2026-09-16)

- **The Setup screens are cleaned up.** Every Setup screen has the same shape: a title, one line under it, then rows with aligned labels and one action on the right. The Updates rows line up and the "Sutra does not manage this one" command lines are gone. Usage bars use the theme colours. Gemini CLI is no longer offered anywhere. Provider status pills are calmer, and "Make default" lives on the provider's own page instead of the list. The DeepSeek and Codex explainers sit behind Details. Connector rows show one state word and one action. Routine and Automation notes are one line each. Tests: node, pytest, SEO engine and manifest suites green, level with main.

## 2.280.2 (2026-09-16)

- **The Focus and Old Org submenus are back.** 2.280.1's click-outside closer also caught the click that opened the flyout (opening re-renders the rail and detaches the clicked row), so the flyout closed as it opened. The rail now stamps its own clicks and the closer ignores them. Tests: 1 new nav check.

## 2.280.1 (2026-09-16)

- **The rail settles down.** The Focus and Old Org flyout now closes when you pick a row, click anywhere else, or press Escape. The terminal button left the foot (Settings > Tools > Terminal still opens it) and the hide toggle left the top: the rail is permanent. The foot shows your company's letter in gold over "CEO of <company>". Tests: nav + panel suites green.
## 2.280.0 (2026-09-16)

- **The per-turn pipeline runs as one program (W0a of the Sutra runtime, D73, ADR-040).** `hooks/hooks.json` collapses from 92 registrations to 7: one `bin/sutra-turn run --event <E>` per event with at least one step plus `bin/sutra-canary` on UserPromptSubmit; the 92-entry registry is kept verbatim as `hooks/hooks.json.step3` and is the legacy path behind the kill-switch (`~/.sutra-runtime-disabled` or `SUTRA_RUNTIME_DISABLED=1`), which says so out loud when the snapshot is missing. `runtime/pipeline.json` is the spec (6 events, 92 steps, 87 scripts, 25 deleted with reasons, `matcher_semantics: anchored-ere`); `runtime/spec-check.sh` enforces it (13 checks), `runtime/selftest.sh` checks the install (`sutra-turn --selftest`). sutra-turn runs an event's steps concurrently like the host, merges JSON output under most-restrictive-wins with a rule for every key any hook emits, passes every step's stderr through, and writes one ledger row per step under `.sutra/turn/<session>/` with a stage digest; `bin/sutra-overhead` reads it. `bin/sutra-charcap` plus `hooks/tests/golden` (9 families, 259 cases) prove that every hook's stdout, stderr and exit code are reproduced byte for byte on both runners, on any machine and at any plugin version (the normaliser is word-bound and version-aware); the merged per-event emit is covered by `runtime/tests/test-turn-merge-roundtrip.sh` over the 18 JSON shapes the corpus records, and recorded-aggregate parity is W1 work. `tests/run-all.sh --set runtime` and `.github/workflows/plugin-release-gate.yml` gate every push (parity on macOS, the rest on both runners). `hooks/sessionstart-auto-update.sh` finally ships executable. Nothing changes in day-to-day use.

## 2.279.1 (2026-09-16)

- **One sidebar: a 72px icon rail.** The wide sidebar is gone. Each destination is an icon with its name written under it, hover only highlights, the active row and the rail carry soft elevation in both themes, and "Agent Marketplace" reads "Market" in the rail. Focus and Old Org open their rows as a flyout beside the rail; the avatar and terminal stack at the foot. Tests: nav + panel contracts moved to 72px.
## 2.278.12 (2026-09-16)

- **Shadow answers to you: how far it may go, how long it may take, what kinds of work it takes on, and when it is allowed to speak.** Four new settings, and a task that survives Shadow's own faults. **Autonomy** sets how far Shadow may act on its own, in four levels — Watch (says nothing), Suggest (every instruction waits for your yes), Draft (it works, but only reads and plans), and Act (it works at your own permission level) — read fresh on every turn, so changing it takes effect at once. "Ask me before the very top tier" adds one confirmation on the first instruction of a task. **Budget per task** sets the turns each kind of work gets, 1 to 100, and applies to the next task rather than re-budgeting one already running. **Delegate offers** is the list of kinds Shadow may propose; it can no longer offer one you have retired. **Presence** decides when the corner dot appears: on every screen or not, hidden inside a chosen app, silent during quiet hours, and capped to a number of nudges an hour — all of it remembered across a reload and a restart. And a fault in Shadow itself no longer reads as failed work: a task whose instruction never left, or whose turn Shadow could not decide, now waits for you instead of dying with the work already on disk. Two copies of Sutra open at once can no longer disturb each other's tasks. Tests: 399 checks across 16 suites, and the release build now runs all 11 Shadow screen suites — it ran none of them before.

## 2.278.11 (2026-09-16)

- **Four SEO Writer changes in one release.** Sources are now checked after the article is written, claim by claim against the page each one cites: a claim the page does not support gets a replacement source (up to 10 hunts), is softened, or is removed, and one line in the chat links to the full report. Each running article gets its own share of model calls (3 at once, 9 across the app; the number is a setting under Connections), so three articles at once each keep one article's speed, and a run that hits your Claude usage limit waits for the reset and carries on instead of failing. The Asset ideas tab shows every idea, dropped ones too, with a Write this button on each row that opens a new chat with the message typed for you. A saved Library article can be edited section by section, by hand or with AI (you see the change before it is kept), keeps a version and an undo, refuses to overwrite a teammate's newer save, and reaches your team's workspace when one is connected. Tests: 39 suites, all green.

## 2.278.10 (2026-09-15)

- **An article that failed on a model error no longer starts over.** If the SEO Writer stopped because Claude's usage limit ran out (or a model call failed some other way), sending a message afterwards started the article from nothing and paid for the research again. It now carries on in the same run and reuses every step already saved. Stopping a run yourself still starts fresh. Tests: 3 checks.

## 2.278.9 (2026-09-15)

- **Closing Sutra no longer throws away an article's progress.** If the app was quit while the SEO Writer was mid-step, sending a message afterwards started the article over from nothing and paid for the research again. It now carries on in the same run and reuses every step already saved. Stopping a run yourself still starts fresh. Tests: 2 checks.

## 2.278.8 (2026-09-15)

- **The app stays quick while Shadow is driving a chat.** 2.278.7 stopped re-reading unchanged transcripts; this covers the ones that change every second. A driven chat's title is now read from its new lines only (a 57 MB chat cost 0.22 s per refresh before), the Activity panel opens only agents that are actually running (113 files, 2 live: 550 ms to 2 ms) and waits for one answer before asking again, and a driven chat refreshes the Chats list at most every 5 s instead of on every write. Tests: 8 new checks.

## 2.278.7 (2026-09-15)

- **The app no longer burns CPU while idle.** With four Shadow runtimes writing, the backend sat at 60-85% CPU and the app felt slow: every refresh of the Chats list re-read all 1,500 transcripts (3.7 s), and the open pane re-parsed all 113 of its agents every 1.5 s (0.7 s). Both now remember what they read per file and only re-read a file that has changed: 0.19 s and 0.04 s. A rename in Claude still shows on the next refresh. Tests: 4 new checks.

## 2.278.6 (2026-09-15)

- **SEO Writer research survives a bad moment at DataForSEO.** One failed search out of about 48 used to stop the whole research step and throw away what the research team had found, so "Try again" paid for every search twice. Temporary DataForSEO errors are now waited out and retried, a search that still fails is skipped and counted, and the interviews are saved as they go, so a retry picks up where it stopped. A real refusal (bad login, no credits) is still reported at once, and research with no searches at all still stops. Tests: 31 checks.

## 2.278.5 (2026-09-15)

- **No empty gap under the running step.** While an agent worked, the live step showed a blank block about three lines tall between its subtitle and the "N earlier …" list. The list now sits right under the subtitle. The text, order and behaviour are unchanged; only the spacing is fixed. It was a shared style name between that line and the "More are coming" banner on the Agents shelf.

## 2.278.4 (2026-09-15)

- **You can switch or add a Claude account again.** Setup, then AI providers, then Claude Code, now shows who is signed in with a Switch account (or Sign in) button, which runs Claude's own browser sign-in. It went missing when the usage screen was rebuilt.

## 2.278.3 (2026-09-15)

- **Re-aiming an article actually re-researches it.** When the SEO Writer turned a topic down and you asked it to aim the article at a different reader, it replayed the first attempt's saved results and gave the same answer in under a second. A new topic or angle now starts the research fresh, and the "is this topic ours?" check sees the article's title and angle instead of only Google's first page. Tests: 4 checks.

## 2.278.2 (2026-09-15)

- **Review folds for the speed release (DeepSeek, CHANGES-REQUIRED, 22 items, 4 folded).** The incremental transcript read now treats only true appends as appends: the file must have grown, kept its inode, and the last 64 bytes before the old offset must still read the same, otherwise it re-parses from zero; a complete last record without its newline shows provisionally; the memo keeps 16 files, least-recently-read leaving first. The registry memo's key gains the inode, so a file swapped in by rename with copied timestamps is never a hit.

## 2.278.1 (2026-09-15)

- **The app stays responsive while a chat is being written.** An open chat pane re-reads its transcript on every write; the whole file was parsed each time, so a long live session (58 MB on the founder's machine) cost seconds of CPU per second for as long as it ran. The transcript is now read from where the last read stopped and the messages appended; a rewritten or shrunk file is parsed from zero. Same output, a fraction of the work.
- **Registry reads stop re-parsing files that did not change.** Placements, charter bodies and sidecars are memoised per file and re-validated by stat on every read, so no writer needs to know. The Org screen's filter, Health and search scan the charters once per request instead of once per department. Measured: department read 190 to 77 ms, Health 1071 to 570 ms before the per-request scan, /org/charters 885 to 454 ms.
- **The startup project import runs in a background thread**, so the panel answers immediately after a start; new departments appear on the next tree read.

## 2.278.0 (2026-09-15)

- **The new Org tab is on by default.** The rail shows **Org** above **Old Org** unless `~/.sutra-ui/settings.json` says `flags.org2: false`. Old Org keeps every screen, id and test.
- **Edit a charter, by succession.** The pencil gains **Edit charter…** (and an empty charter view offers **Write the charter**). The sheet files a proposal; approval mints a new charter body that supersedes the old one, carries its status, artifacts, links, goals, metrics, milestones and todos, and re-points the work filed under it. The old body stays on disk, listed under Other charters. Nothing is edited in place (founder ruling D-O3). Filed work now lists current placements only, so a re-pointed item shows once.

## 2.277.2 (2026-09-15)

- **New Org screen: a changed registry says so.** Each department read carries the registry's history length; when it differs from the one the tree was loaded with, one line, "The registry changed", offers Refresh, which re-reads the tree and what is open.
- **Review folds (DeepSeek, ADVISORY, 25 items, 5 folded).** A rename or a new sub-department is refused, at request time and again at approval, when a live sibling already carries the name. A save that fails after the document was left shows "Not saved" once instead of vanishing. A stale filter answer no longer clears the newer request's in-flight flag. The kind backfill reports rows actually written. A merge with no successor leaves the children's kind alone.

## 2.277.1 (2026-09-15)

- **The new Org screen starts at the root.** It had been reading the role-scoped slice Old Org's studio uses (on the live registry: 43 of 76 departments, topped by the inner "Sutra"), so the machine and the other organisations were missing and the address facet began mid-tree. It now builds from the whole registry the app already fetches and opens on the rooted tree.

## 2.277.0 (2026-09-15)

- **The registry stores each department's kind.** Every department row now carries `node_kind` (root, machine, organisation, department), set when it is minted and re-set when it moves to or from under the root; rows from before the field get it once, on the app's startup import (`backfill_node_kind`, one history line for the batch). The new Org screen reads the stored kind and falls back to its old rule only for a row not yet filled. Design rationale: a kind derived from a name broke the day the instance was renamed.
- **New Org screen, slice C** (still behind `flags.org2`): arrow keys walk the tree (right opens then descends, left closes then climbs, Enter selects, focus survives the paint); a Recent group after the charter lists the last four things opened in that department this session; the viewer title shows an `unsaved` chip while the editor has changes; an app page is asked for before it is framed, and one that does not answer says "Nothing to show yet" with Retry. Tests: `test_org2.js` 55, `test_org2_api.py` 14.

## 2.276.1 (2026-09-15)

- **Move preview shows only what the move adds.** Seen live on the registry: the preview listed every finding the tree already had, sixteen lines of old debris above the one about the move. It now subtracts the tree's standing findings and collapses duplicates; a clean move reads "Nothing in the way".

## 2.276.0 (2026-09-15)

- **The new Org screen edits, filters and asks.** Still behind `flags.org2`. The screen now takes the whole row like Agents does, so the tree, the list and the viewer are always beside each other. A document opens in the Workspace's own editor and saves in place; a file changed elsewhere shows one line, "Changed in another session", with Reload. Search reaches charter titles, filed work and documents (`GET /api/org2/search`); the funnel beside it filters by kind and by charter state (`GET /api/org2/filter`). The pencil gains Rename, Move (with a preview from the same check the studio uses) and New sub-department: each files a proposal (`POST /api/org2/request`) that waits in Approvals, and an approval applies it registry-only through the new `org2_apply.py`. Health adds what the server reads from charters: departments with no charter, one-line charters and overlapping siblings (`GET /api/org2/health/{ref}`). A filed .html opens in the app page frame under the same CSP (`GET /api/org2/page`). Old Org is untouched. Tests: `test_org2.js` 48, `test_org2_api.py` 13.

## 2.275.0 (2026-09-15)

- **A new Org screen, behind a flag.** Set `flags.org2: true` in `~/.sutra-ui/settings.json` and the rail gains **Org** above the earlier Org, which now reads **Old Org** and keeps every screen it had. The new screen is one tree of department names with one Search field, a department strip with Chart and a pencil, a list of names (Charter, Departments, Filed work, Other charters, Documents, Apps), and a viewer that opens on the charter with its facets beneath, a document in place, an app in its page frame, or the chart from that level. The pencil holds Changes, Approvals and Health for that department. One new read-only route, `GET /api/org2/department/{ref}`, under the same forbidden-calls guard as the org routes. Design and plan: holding `departments/experience/org/` (BUILD-PLAN.md, canvas 6e5e3f8b). Tests: `test_org2.js` 35, `test_org2_api.py` 7.

## 2.274.2 (2026-09-15)

- **A finished Shadow task stays in the list.** The row left the moment a mission completed, taking the completion summary with it -- so unless you were already on that card, there was no way back to what was done. A completion now stays until it is retried, the same rule a failure and a founder-stopped task already follow. Nothing is stored or transitioned differently; the list simply stops discarding records the server was already sending.
- **The Shadow workspace drops the old existing-chat surface.** The "Working with" chat picker, the recent-chat chips and the "Say anything -- it starts or continues a task" box with its "Work in an existing chat instead" door are gone. What stays is the one composer that delegates: "Tell Shadow what outcome you want". + Delegate, starting a task, mission actions, take over, delete, and the NEEDS YOU / intervention answer path are all unchanged.
- **A "done when" line you type is yours to confirm again.** Since 2.274.0 the Delegate form guessed a tier from the SHAPE of each line, so anything short and plain -- "The file contains HELLO", "Tests cover it." -- became a literal transcript search. Those describe a state; the worker proves them by doing the thing, never by repeating the sentence, so the check could never pass and Shadow spent its whole budget asking for more proof of finished work. Four missions died that way. Founder-typed criteria go back to being yours to sign off.

## 2.274.1 (2026-09-15)

- **A usage card no longer says "in 4 hr 60 min".** For the last half-minute of every hour, the time until your usage resets was written with sixty minutes in it instead of rolling over into the next hour. An exact five hours now reads "in 5 hr". Every other way that line can be written -- minutes, hours and minutes, a weekday, a date -- is unchanged.
- **This release also carries the Intel build, which 2.274.0 was missing.** The same rounding bug failed that build before its installer was made, so 2.274.0 published for Apple Silicon only. Everything in 2.274.0 is included here.

## 2.274.0 (2026-09-15)

- **Shadow can ask you a proper question.** Instead of one short sentence, it can put up a small form -- several fields, each checked as you fill it in -- and your answer goes straight back to the same worker, which picks up where it left off instead of starting over. The form shows the exact check your Yes signs off.
- **A task shows how much of its turn budget it has spent.** A bar fills as the task works and changes colour as it nears its limit. A task with no limit shows no bar rather than a misleading empty one, and a task that runs past its limit fills the bar without spilling out of the card.
- **A finished task tells you what it did.** The result stays open to be read, copies out with confirmation, and the card says how fresh the information it drew is. Work that only restates the instruction no longer counts as progress.
- **Restarts, resumes and escalation are steadier.** A restart picks up a task whose worker is genuinely gone, a resumed task no longer starts from an empty slate, and an escalation reaches you.

## 2.273.3 (2026-09-14)

- **Settings is now called Setup, and it has been redesigned.** Each section has its own icon, the screens use one consistent panel and row style, and every dropdown and field lines up. Opening it still lands on the overview, never on what you last had open.
- **Workspace and folder, and Advanced, were rebuilt.** The folder screen leads with the field and states where it is working and what it is allowed inside. Advanced is now three panels of values instead of collapsed folds of prose.
- **Less text.** Long explanations from the server are cut to one sentence with a "More" link, and the Help screen's empty state is a short line instead of a paragraph.

## 2.273.2 (2026-09-14)

- **The model picker lives in the chat's three-dot menu now.** One row at the top opens it: provider tabs, that provider's models, More models, thinking levels and Fast mode. Access (Read only, Accept edits, Approve for me, Full access) stays under the message box, where you change it while typing.
- **That menu is tidier.** The separate "Chat AI Provider" and Permissions controls are gone, since the picker's tabs move a chat and the access control covers permissions, and what is left is grouped under headings.
- **Settings looks like something.** A tighter column, one clear title per screen, quieter borders, colour kept for state, and cards that lift when you point at them. A provider that is not ready now says what to do ("Add key", "Sign in", "Install") instead of showing a disabled button.
- **Tests no longer write into your chat history.** A test run was filing Shadow fixtures in the live chats folder; the test setup now redirects it, like it already did for the registry, the agent data and Shadow's home.

## 2.273.1 (2026-09-14)

- **Every AI tool now plugs in the same way.** One adapter per provider owns how it starts, resumes, what it may do and what its answers mean, so the main chat code no longer branches per tool and a vendor's change lands in one file. Old chats, settings and routines are untouched: 56 safety-net checks replay the recorded behaviour and open all 139 of the owner's real chats. Tests: 405 new checks.
- **The chat shows what the AI actually did.** A tool call now arrives with its kind, title and details, and the screen draws a card per kind: subagent, command, file edit, file read, search, web search, web fetch, plan, to-do, notebook, MCP and context compaction. Old chats get the same cards, with nothing rewritten on disk.
- **One model button next to the message box.** Provider tabs, that tool's models with older versions under "More models", thinking levels limited to what the model supports, and a Fast mode switch for Codex. Claude gains `best` (the newest model your account can run) and pinned Opus 4.8, 4.7, 4.6 and Sonnet 4.6.
- **Access in plain words, per chat.** Read only, Accept edits, Approve for me and Full access, with anything a tool cannot enforce hidden rather than silently downgraded. Older saved modes keep working under Advanced.
- **Settings opens on a settings overview**, not on whatever you last had open, with a page per AI tool: its state in one sentence, its default model and access, its version, and its own switches (Claude: Chrome, subagents, workflows; Codex: memory, subagents).
- **Usage limits for every tool on one page**, with the plan badge, a bar per limit and real reset times, plus the DeepSeek balance. **Updates** now lists each AI tool's installed and latest version with an Update button, refusing while a chat is running and never touching a Homebrew install.
- **Two fixes:** a declined permission request was recorded as approved, and a non-streaming answer could be replayed with its text already on screen.

## 2.273.0 (2026-09-14)

- **Deleting a Shadow task takes one click.** The x on a task row turned the row into "Delete? Yes / No" in place -- the gesture the Agents rail uses. In the task list that ask painted underneath neighbouring Shadow UI, so the Yes it demanded could not reliably be clicked and the delete was, in practice, unreachable. The ask is gone: x deletes. The server path is untouched -- the same single POST to the existing `/act` endpoint, the same `founder_stop` / `cancel_queued` / `release_delegate` ordering, the same `target_mode` ownership rule (a chat Shadow MADE goes with the task; a founder's own chat never does), and the mission record still erased last. No `confirm()` replaces it: the dialog blocks the Electron window. Tests: `test_shadow_home.js` test 30, `test_shadow_task_lifecycle.py` 25 checks.
- **A mission reads RUNNING when execution begins, not when turn one ends.** `spawn_delegate_session` publishes the chat the moment the CLI announces a session id but does not return until `demux_turn` finishes the whole first agentic turn, so `provision_target` returned late and `start_mission` admitted late with it: on m-b697c6ac8ee7 the card said QUEUED, turn 0 of 20, for 94 seconds while the worker was visibly talking in its chat. Eight real starts measured 7, 10, 12, 14, 15, 31, 44 and 95 seconds; median 15. Tests: `test_shadow_early_admit.py`, 10 checks.
- **A replacement runtime is always observable.** `_OBSERVED` was a set of `id(rt)`, and CPython reuses the address of a collected object, so a brand-new `SessionRuntime` could land on the id of one Shadow had already observed and reaped -- `attach_observer` returned early, nothing subscribed, and the mission waited on a queue nobody fed and died at `STALL_SECS` blaming the worker for Shadow's own bookkeeping. The session-keyed half is the same lifecycle's other failure: `_LAST_FRAME_TS`, `_RECENT_TEXT` and `_BOUNDARIES` outlive the runtime that filled them, so a stale stamp read as "silent since then" and stale prose as what the new worker just said. Tests: `test_shadow_observer_lifecycle.py`, 8 checks.
- **A stalled turn asks the founder; it does not quietly fail a goal.** Every other machine-run exit in `run_mission` -- budget exhausted, ping-pong, ask_founder, undecided, an undelivered say -- goes through `_out_of_road` and its V5 rule: an attempt of a goal blocks and the founder is asked, a standalone mission keeps its historical terminal state. The waiter-timeout exit called `store.transition(mid, "failed")` directly, so a goal whose worker went quiet died FAILED with the founder never asked. The waiter is unchanged -- only where its False is routed. Tests: `test_shadow_stall_routing.py`, 7 checks.
- **A start that never gets off the ground ends, instead of hanging as QUEUED.** `start_mission_async.go()` catches what a start can throw and, pre-launch, calls `store.transition(mid, "failed", ...)` -- but TRANSITIONS listed `failed` under neither `brief_confirm` nor `queued`, so the call raised ValueError and the handler's own `except Exception: pass` ate it. The mission stayed `brief_confirm` with `start_requested_at` set, which the list draws as QUEUED with no Start button: a dead row, forever, with no record of why. Tests: `test_shadow_start_failure.py`, 7 checks.
- **Take Over stays PAUSED, even when it lands mid-compose.** Composing an instruction is a model call -- 9 seconds on m-8935e9a46557 -- and the loop had already passed its top-of-iteration state check when the takeover landed inside that gap. Holding a pre-takeover snapshot it said into a session whose runtime had just been reaped, got `no_live_runtime` back, and sent a deliberate disownment down `_out_of_road` as a failure, clearing `pause_reason` on the way so the record stopped saying the founder had taken over at all. Tests: `test_shadow_takeover_race.py`, 9 checks.
- **A floor pause reads as NEEDS YOU.** `run_mission` pauses with `pause_reason="floor_confirm"` when a say trips a floor and needs founder authority. `MissionEngine.pending_confirmations()` already classes that with `founder_confirm`, but the UI predicate recognised only `founder_confirm`, so Shadow stopped BECAUSE it needed the founder and the card said PAUSED -- which tells the founder nothing is being asked of them. No new state and no new vocabulary. Tests: `test_shadow_floor_needs_you.js`, 3 checks.
- **Create Task shows the chat it just started.** One click already created the mission, started it through the existing `start_now` path and published a delegate chat ~1.4s later; the founder then watched a static brief -- QUEUED, turn 0 of 20 -- for fourteen seconds, because the task pane never drew the conversation. `shadowTaskChatHtml` now calls the Assignment workspace's existing transcript machinery rather than copying it, and degrades to the old brief when that module is absent. Tests: `test_shadow_task_chat.js`, 11 checks.
- **The list and the task card agree.** "LHS says RUNNING, task detail says QUEUED" was never one mission: `shadowSelectedTask`'s fallback ranked `brief_confirm` above `running`, and a `brief_confirm` row whose start was already accepted draws as QUEUED indefinitely -- one stale row captured the detail pane for every task created afterwards. Split with `shadowMissionStartable`, the predicate the card already uses. Tests: `test_shadow_task_status.js`, 8 checks.

## 2.272.1 (2026-09-14)

- **Routines run their scripts, and a dead lock no longer skips a routine forever (mission m-fd37a09d7fb4).** Nine routines had never done their work since 2026-08-07: under `dontAsk` with user-only settings and no allow-list, every Bash call was denied, and the runner before 09-02 recorded those turns as `ok` (116 of 116 for analytics-collect-3h). The records now carry a scoped `allowed_tools` entry per prompt command (an env-prefixed literal such as `Bash(AUDIT_COMMIT=1 bash holding/scripts/daily-governance-audit.sh:*)`, which a dry run showed is the only form that matches). The runner's `.lock` carries its holder's pid; a dead pid, or a pid-less lock older than 2x the watchdog, is cleared, recorded as `skipped` with `stale_lock: true`, and re-acquired, so the lock observability-synthesis-3h had held since 2026-08-07 (279 skips) cannot recur. The runner sets `SUTRA_ROUTINE=1` and `SUTRA_DEFAULTS_DISABLED=1` so plugin nudges stay quiet in a headless run (409 s of wall for 23 s of API before). daily-publish-gate: model sonnet (an empty model meant Fable and a spent $1 budget), budget 2.0, and the deleted `test_local.py` dropped from its prompt. Tests: `test_routine_lock.py` 7 checks.
## 2.272.0 (2026-09-14)

- **Shadow finishes a delegated mission.** Reliability fixes found in live flights, each pinned by a test that fails against the old behaviour. **A long turn is not a dead turn**: `waiter` waited a flat `BOUNDARY_TIMEOUT_S` = 300s wall clock from the say, while measured worker turns ran 73s, 138s, 62s, 273s, 209s and turn 7 was killed at exactly 300s with the delegate alive and still working — the mission died `failed` at 6 of 20 turns, and the only other multi-turn mission in the app's history died the same way, also at exactly 300s. The wait now takes two independent bounds — no frame for `STALL_SECS` = 240 (reading the `_LAST_FRAME_TS` stamp `attach_observer` has always written), re-checked every `POLL_SECS` = 15, and an absolute `MAX_TURN_SECS` = 3600 ceiling for the runaway case silence cannot catch. `BOUNDARY_TIMEOUT_S` is retired. **A confirmation pause must be earned**: `all(...)` over an empty generator is True, so a mission whose checks were all `founder_confirm` paused on its first evaluation having driven nothing — turn 1 of 20, no decider call, no instruction sent, three of three real missions hit it; the boundary now requires a machine check to exist and to have passed, and the Delegate form's `Done When` criteria go through `goalCriteriaToChecks`, the classifier the goal card already uses, instead of stamping `founder_confirm` on every criterion. **One source of truth for permission mode**: `_shadow_args` passed a literal `"plan"`, so a founder in `acceptEdits` got chat panes that could write and delegates that could not; it now makes the same `providers.effective_permission_mode(load_settings()["permission_mode"])` call `ws_chat` makes, so every gate is inherited rather than re-implemented — it inherits whatever mode is set and widens nothing. **The decider reads prose, not JSON**: the evidence blob was built json-last and `_decision_context` takes the last 2000 characters, so on a live delegate where `json.dumps(doc)` alone was 90,676 chars the whole window fell inside the serialization and cost a turn re-issuing completed work; clean streamed prose is now appended after the blob (`DECIDE_PROSE_TAIL` = 2000), leaving the 40k blob an exact prefix so the verifier's evidence is unchanged. Canonical Shadow docs land under `docs/shadow/`. Tests: waiter 13, premature pause 8, evidence prose 7, permission inherit 10, worker permissions 20, goal live 35 (js).

## 2.271.8 (2026-09-14)

- **Codex shows every model it offers.** Until the Codex settings row had been opened, the picker listed only "CLI default" and the model in your Codex config. It now reads the model list Codex keeps on disk (GPT-5.6-Terra, GPT-5.6-Luna, GPT-5.5 on the owner's account), in chat and in the SEO Writer. Tests: 5 checks.

## 2.271.7 (2026-09-14)

- **Fable can be picked.** Claude's model list now offers Fable beside Opus, Sonnet and Haiku, in chat, routines and the SEO Writer, with its 1M context window. The SEO Writer's empty choice reads "account default", since it is whatever Claude Code picks for the account, not a separate model.

## 2.271.6 (2026-09-14)

- **The SEO Writer reads a CLI reply that arrives with extra output.** "Model call failed: Claude CLI did not return JSON (exit 0)" was a good reply with something else printed beside it; `llm._cli_result` now finds the result object in the output. Tests: 5 checks.
- **The SEO Writer runs on the model you pick.** Claude, Codex or DeepSeek, the same providers and sign-ins as Sutra's chat, picked next to the message box or in Connections. Defaults to the chat's provider; falls back to Claude when the pick cannot run. Tests: 22 checks, 2 UI pins.
- **A new release arriving no longer breaks the waiting one.** Staging held the update lock for the whole download, so installing the waiting update timed out ("the update state is in use by another process") and the download overwrote its image. Downloads now run unlocked into a private folder and land under a versioned name; a busy lock is retried quietly instead of shown as a failure. Tests: 14 checks.

## 2.271.3 (2026-09-13)

- **The team's idea sheet reaches everyone who joins.** Nothing ever sent the sheet to the team's `ideas` table and the knowledge pack skips `assets/`, so a joiner's Asset ideas tab stayed empty (0 on the team, 1,892 on the owner's Mac). Every save now sends what changed: up to 25 rows through the queue, more as bulk upserts of 500 that fall back to the queue on failure. Rows from the team are written with `push=False` so they never bounce back. `sync.backfill_ideas` sends an existing sheet once to an empty team, at most every 10 minutes until it finishes. A sheet is only sent when a fifth of its linked rows point at this Mac's catalogue domain, which replaced a "first team member" gate that wrongly refused the owner's own Mac. The Asset ideas tab re-reads the sheet every fourth refresh tick while open. Tests: `test_workspace_ideas`, 37 checks.

## 2.271.0 (2026-09-13)

- **The desktop tag and the manifests agree again.** `v2.268.0-desktop`, `v2.269.0-desktop` and `v2.270.0-desktop` were cut while the manifests still read 2.267.1/2.267.3, so `release-dmg`'s version guard rejected all three before any runner started — no DMG, no Release, three dangling tags. Manifests now read 2.271.0, above every dangling tag, so a fresh `v2.271.0-desktop` passes without rewriting a pushed tag. `test-validate-manifest-json.sh` gains the local twin of that guard: the manifest version must exceed every existing `v*-desktop` tag, and the top `CURRENT-VERSION.md` / `CHANGELOG.md` entries must match it. Tests: 2 new checks.

## 2.267.3 (2026-09-13)

- **A test run can no longer write the live registry.** `tests/unit/test-balance-endpoint.sh` boots a real server, and a real server runs the project import at startup; it now starts with `SUTRA_SKIP_PROJECT_IMPORT=1` and a throwaway `SUTRA_NATIVE_HOME`. This is how the second parent-less root of 2026-09-13 01:33 was written: a workflow agent ran the test from an older plugin copy against the operator's own registry.

## 2.267.2 (2026-09-13)

- **A retired project folder is not re-imported, and a stray root cannot hijack the tree (DIR-14).** The startup import matched folders against active departments only, so the seven folders the operator had merged into the organisation (Asawa Holding, Sutra, Sutra UI, ...) came back as twins under Desktop on every launch; a retired folder now resolves to its successor and links there, minting nothing. The engine's root readers (`live_root`, `_root_ref`, `_tenant_root`, the I-D6 reuse) and the importer's root pick now take the rooted tree first, so a second parent-less record written by older code no longer becomes the Apps view's root and empties it. Tests: importer 5, root invariant 2.

## 2.265.19 (2026-09-13)

- **Shadow state tells the truth after a restart (mission m-320173edefa9).** `shadow_app_state.sessions_live` counted a liveness value that never occurs and read 0 forever; it now counts `active`, the rule every other reader uses (`sessions_idle` added). Tests can no longer write the live `~/.sutra-ui/shadow`: conftest redirects the home before collection and re-asserts it before every test, and `shadow_ledger.shadow_home()` refuses the default home under pytest (34 fixture missions and 57 fixture ledger rows had leaked that way). A restart no longer pauses watch missions, and a mission the app itself paused resumes on its own when its chat re-attaches, under Start's cap and one-per-chat rule; delegates stay fenced. `shadow_archive_fixtures.py` moves the leaked debris aside (dry-run by default). Opt-in `test_shadow_smoke_cycle.py` runs one real watch -> say -> verify cycle. Tests: app state 2, home guard 4, restart 10, archive 3.

## 2.265.18 (2026-09-12)

- **Apps publish from the header; installed apps learn about updates (Publish program P3+P4).** With `flags.apps_publish` on, **Publish…** joins Edit in chat on any of your apps: it opens a chat that reads the record, runs the checks, asks for the version bump and PROPOSES through `sutra_app_publish`; your approval in the panel exports the app, assigns the version, signs the registry entry with this machine's key and stages entry and tarball under `~/.sutra-ui/publish/`; the copy into the registry and the push stay yours. An app built before the frameworks is brought in first, like Edit. **Check for updates** in the Apps bar asks the registries and writes what it found (one event); an installed app with a newer version reads "update available" and offers **Update**, a verified install. Kit 1.1.1: the C8 check reads a published app's publish block as the desktop's. The Sutra Apps registry now holds its first app, the kit's own lending example. Tests: apps panel 27 (+4), apps api 40 (+5), mcp 6 (+2).

## 2.265.17 (2026-09-12)

- **Apps registry: hosted, signed, verified (Publish program P1+P2, ADR-041 Accepted).** The Sutra Apps registry lives at https://sankalpasawa.github.io/sutra/apps/registry.json (website/apps/ in the sutra repo; zero apps yet, one publisher); the desktop ships its publisher key pinned (`registries.json`) and pins any other registry on first install. `POST /api/modules/install {registry, id}` fetches the index and the artifact over https only, verifies the entry's ed25519 signature against the pinned key before the archive is opened, refuses unsigned entries, swapped artifacts, edited entries and swapped keys, and refuses a downgrade unless `replace` and `downgrade` are both given. Everything stays behind `flags.apps_publish` (off). New: `modules_sign.py` (cryptography 46.0.0, universal2 wheel checked for both arches), `modules_registry.py` (check | add). Tests: sign 7 (RFC 8032 vectors), registry 7, package 17.

## 2.265.16 (2026-09-12)

- **Five more checks block "done" (kit 1.1.0).** C2 (success and failure answers are real sentences), C6 (the Department row matches where the app is filed), C7 (a review date), C22 (a regression check someone can act on) and C36 (the page renders in both themes with no console errors) are must-fix, by founder direction ahead of field data: 23 of 38 block, 15 advise. Folds: C6 fails when the row names a department the app is not filed under; C22 accepts "verify", "confirm", "visible", "appears", "loads" and "look". The render lane no longer counts Chrome's own about:blank abort as a failed load, waits for the load event instead of sleeping 700 ms, and retries a navigation the start-up commit aborted. Apps already ready keep their status; imported and adopted apps keep their `not recorded` warnings. Tests: kit files 8, runner 15 (+2 render), upgrade 5, apps api 35.

## 2.265.15 (2026-09-12)

- **Shadow workspace renders its two columns.** The 2.265.14 merge kept both branches' Shadow CSS. Three pre-merge rules with no emitter left (`.shwork` twice, the base `.shchev`) leaked `flex-direction:column`, card chrome and a hairline colour into Joy's workspace container and chevrons; the global `.shcompwrap` and `.shtarget` leaked column direction and full width into the right pane. Dead rules removed; Joy's scoped rules now state `flex-direction:row` and `width:auto`. Found by the codex + DeepSeek review of the merge (both FAIL on `.shwork`).

## 2.265.14 (2026-09-12)

- **Shadow delegates a task (branch `shadow/joy`, 2 commits, merged).** Shadow Home is the v7 workspace: the delegate composer and task list on the left, the task in focus on the right; the session a delegated task starts is a normal Sutra chat, its link opens the chat, the task can be signed off, and Shadow Settings has its own page. `panel.css` merge resolved by hand (Shadow Settings block before Org > Apps; Shadow workspace block at the end). Tests: panel 384, shadow home + overlay green, pytest 337 across 5 lanes; `test_shadow_briefing.js` (the superseded V5 briefing layout) is red on the branch as pushed and stays red here.

## 2.265.13 (2026-09-12)

- **Editing any app runs through its framework; nothing to press.** The "Add the frameworks" control from 2.265.8 is gone (founder, D75 amendment: "whenever a task is given, a framework should be there, and it should run via that framework; if not, then a framework should be created"). **Edit in chat** on an app built before the kit now brings the app in first, then opens the chat on the stamped record with the kit lines and the `not recorded` rows to fill; one adoption per app even on a double press; no chat opens if the adoption fails or no provider is connected. An edit that reaches the desktop by another path adopts on its completion touch, attributed to that chat. Event `app.kit_adopted` names the actor. Tests: kit upgrade 5, apps panel 23.

## 2.265.9 (2026-09-12)

- **Creation guard: image files are not artifacts.** `.png`, `.jpg`, `.jpeg`, `.gif`, `.svg`, `.webp`, `.ico`, `.icns` pass the guard without a kind, mirroring the census's exclusion list (a design mock is a binary asset of the document or app it belongs to); the Stop check no longer reports them as NEW KIND.

## 2.265.8 (2026-09-12)

- **An app built before the frameworks can adopt them from its header.** Org › Apps shows **Add the frameworks** on any of your apps that carries no kit stamp. One press: the desktop writes the stamp (with the adoption date) and the record `APP.md`, every answer it cannot know reading `not recorded`; the checks chip appears; nothing else changes and the app keeps its status. A later **Mark ready** is gated by the checks like any stamped app (a page whose colours are not the desktop's tokens is refused until fixed). Audited as `app.kit_adopted`. Edit in chat points at the button for unstamped apps and, after adoption, hands the `not recorded` rows to the chat. Tests: kit upgrade 4 (+3), apps panel 23 (+1).
- Native plugin manifest 1.5.2: its site link is https://sankalpasawa.github.io/sutra/ (the core manifests already were, since 2.265.3).

## 2.265.6 (2026-09-12)

- **Creation guard: a rules row may declare the charter.** `.claude/creation-guard-rules.json` rows accept `charter` next to `prefix` and `domain`, so a routine's output folder (the daily governance audit, the eval program's runs) passes without a session placement or a CHARTER.md up its tree; `runs/*.json` and `triage-runs/*.log` classify as ledger. Test `rule-charter`. Also fixes the jq form of the existing domain-rule lookup (`.prefix` was evaluated against the path string, so rules only ever resolved through the no-jq fallback).

## 2.265.5 (2026-09-12)

- **Creation guard: `.eval` files are ledgers.** The eval program's run logs (`*.eval`) now classify as kind `ledger`, like `.jsonl`/`.log`/`.csv`, instead of tripping a NEW KIND event at Stop; the census already read them that way.

## 2.265.4 (2026-09-12)

- **One active root per registry, enforced where roots are made (I-D6, founder direction D76).** `placement_engine.mint_domain` with no parent now returns the existing root (with a `root_reused` event) instead of creating a second one, whatever the requested name or tenant label; `set_domain_fields` cannot lift a node to a second root and `unretire` cannot resurrect one. This closes the path by which the desktop's startup import re-created an account-named root beside the organisation on 2026-09-12. Tests: `lib/tests/test_root_invariant.py` (4), `test_project_import.py` (+1); three engine tests now seed a second root as an on-disk damage fixture.

## 2.265.3 (2026-09-12)

- **Shadow's goal proposals work again, and the goal workspace is back on screen.** The 2026-09-11 v7-mock commit replaced `shadow_protocol.py`, `panel.css` and `panel.html` with a stale working copy, dropping the `goal` fence and tier contract (051b130), 680 lines of goal-workspace CSS and the `18-goal-workspace.js` script tag while the server kept handling goal blocks. All three are restored on top of the `module` fence; a parity test now fails if SHADOW.md documents a fence the parser lacks, if app.py routes a block the parser never emits, or if a panel script goes unreferenced. Tests: proposal tiers 21, goal creation 16 (+3 parity).
- **Codex replays keep their tool activity.** `transcript_ir.from_codex_file` translates `function_call` / `function_call_output` (4,321 pairs on this machine), `web_search_call` and `tool_search_call` / `tool_search_output`; an output without a `call_id` is dropped, never attached to an id-less search. Tests: transcript IR 66 (+5).
- **A switch to Codex is sized per model.** `gpt-5.3-codex-spark` declares 121,600 where `gpt-5.5` declares 258,400; `budget.window_for("codex", model)` now reads the window the discovered roster declares (model/list first, codex's own cache file last), source `declared`; `""` and unlisted ids keep the 258,400 default. Tests: budget 29, codex models 36 (+7).
- `test_runtime_characterization` binds its own chats store; an earlier unisolated run had written a `dead-0000` seed into the operator's real `~/.sutra-ui/chats`, so the dead-seed test was reading a live one.

## 2.265.2 (2026-09-12)

- **The department importer no longer names a root after your Mac account (D76).** `project_import.apply_forest` reuses the live root whatever it is called (preferring one named `Sutra`), mints `Sutra` only on an empty registry, and files every top-level imported folder under a `Desktop` node instead of at the top. On the founder's machine the old rule had created a second root carrying the account's full name with nine duplicate departments under it. Tests: `test_project_import.py` (51, two new).

## 2.265.1 (2026-09-12)

- Answering a question in chat no longer throws you out to the company screen; two Agents handlers shared one name, so the later one never ran (fixes landed by the parallel session, commits 1b7d338 and a08507f).

## 2.265.0 (2026-09-12)

- **Apps frameworks: every app built through "+ New app" or "Edit in chat" is now shaped the way Sutra is built (D75).** Pick page, chat or link and the folder appears with a starter, a record (`APP.md`, stamped with the kit version) and the manifest; the chat opens inside it, asks six plain questions per kind, builds the surface, fills the record and runs `check.py` before saying done. Six angle frameworks (product, strategy, design, engineering, backend, frontend) drive the questions; 18 must-fix checks block "done" in this version, 20 more advise; a checks chip sits in the app header; the department pin travels as a session option, never as chat text. Apps created before the kit list, open and edit exactly as before.
- Kit at `sutra-ui/apps-frameworks/` (single authored source `angles/*.json`, generated twins, `kit.json` digest); new `GET /api/modules/frameworks` and read-only `GET /api/modules/<id>/checks`; `migrate_kit` action (a plugin upgrade never rewrites an app; the builder says yes); import reconstructs the record; `sutra_app_check` MCP tool for permission-denied chats. Tests: kit 30, modules +4, mcp 4, node 22; PUBLISH-CHECK lane 3e. Program `holding/plans/apps-frameworks/PROGRAM.md` (codex Phase A consult + R2 folded).

## 2.264.2 (2026-09-12)

- **The first module to load no longer decides the registry for everything loaded after it.** `org_api` used to write the resolved registry path back into `os.environ["SUTRA_NATIVE_HOME"]` at import, the poisoning step behind the 2026-09-11 wipe (RCA fix row 4). It now exposes `registry_root()` (the engine's own binding, with the default as fallback) and leaves the environment alone; `app.py` hands the Sutra MCP children that root explicitly through `_mcp_env_for_children()` in both config shapes. `test_org_api_env.py` proves it in a child interpreter with the variable and `PYTEST_CURRENT_TEST` removed. `optimus_api` docstring updated; its own root resolution is unchanged.

## 2.264.1 (2026-09-11)

- **Every sutra-ui test now runs against a throwaway registry, not only the tests that remembered to.** `sutra-ui/conftest.py` sets `SUTRA_NATIVE_HOME` to a fresh temp dir before pytest imports any test module, unless the operator already pointed it outside `~/.sutra-native` or set `SUTRA_ALLOW_DEFAULT_HOME_IN_TESTS=1`; this closes the gap the 2.264.0 engine guard left, where 16 tests that import `app` could only error. `tests/temp-root-guard-test.sh` (4 checks) requires the assignment itself, not a mention.

## 2.264.0 (2026-09-11)

- **A test run can no longer empty your departments.** On 2026-09-11 a whole-directory `sutra-ui` pytest run deleted 68 domain records from the real `~/.sutra-native/user-kit` (RCA: `holding/research/2026-09-11-registry-reset-rca.md`): an early module imported the app with the real registry bound, and two Apps test modules then emptied `E.DOMAINS`. Fix: `placement_engine` refuses the default home while pytest runs (I-T1, override `SUTRA_ALLOW_DEFAULT_HOME_IN_TESTS=1`), `test_modules_api.py` / `test_modules_events.py` re-import the engine after binding their temp home and assert it before cleaning, and `test_registry_isolation.py` replays the destructive order under a throwaway HOME with a canary.
- Two monitors: `pytest-isolation-guard.sh` (PreToolUse Bash) snapshots the registry to `~/.sutra-native/backups/` before any test run that reaches the plugin code, scanning one level into scripts; `registry-shrink-banner.sh` (SessionStart, plus audit check C3) keeps a grow-only baseline of `domains/dref-*.json` and prints a box when the count drops. Tests: `hooks/tests/test-pytest-isolation-guard.sh` (8), `hooks/tests/test-registry-shrink-banner.sh` (6). Deferred: `org_api.py` still exports the resolved path into the environment (needs the `app.py` subprocess contract moved first).

- **Creation guard (D74): anything new brings its domain, charter, placement and artifact kind with it.** `hooks/creation-guard.sh` (PreToolUse Edit|Write, new paths only) reports the missing dimension; `hooks/creation-stop-check.sh` (Stop) catches files created by Bash, subagents or scripts so nothing bypasses the check; a path that fits no artifact kind is a highlighted NEW KIND event routed to NEW-THING-PROTOCOL section 2a, never a silent addition. Default WARN; `echo hard > .claude/creation-guard-mode` per repo; kill-switch `~/.creation-guard-disabled` (audited). Tests: `tests/creation-guard-test.sh`, 13 cases. Brief for the Stop-time subagent: `hooks/creation-check-brief.md`. Design: `holding/directory/GUARD-DESIGN.md` (Directory Program phase G).

## 2.263.1 (2026-09-11)

- **Release repair: the published departments site can no longer shrink by accident.** The desktop build for 2.263.0 failed its importer suite because `domains-site-refresh.sh` had regenerated `website/domains` from a machine holding a partial registry (twice now: bb66966, c991193; the drift commit is reverted). The hook now refuses, with the reason in `.claude/domains-refresh.err`, when the registry has fewer department rows than the site has pages, and the full regen renders into a temp dir first and refuses if any published `dref-*.html` or `C-*.html` page would go missing; publishing is an overlay that never deletes. Test: `hooks/tests/test-domains-site-refresh-guard.sh` (3 cases). Apps (2.263.0) unchanged.

## 2.263.0 (2026-09-11)

- **Org > Apps: the things you build inside Sutra, filed under your departments.** The left rail is the department tree with each app under the department it serves; an app opens as a header and then the app itself (a chat's instructions, a page in a sandboxed iframe, or a link). **Edit in chat** opens a chat in the app's folder that already knows the department and the files; **+ New app** opens a chat that asks what kind of app to build. No forms. Opt out with `flags.modules=false`.
- The app folder is also the package (ADR-039): `module.json` gains `department` and an optional `publish` block, schema 2, so an app can be exported and installed later without a migration; export/import exist behind `flags.apps_publish` (off by default) with the extraction contract in `APPS-THREATS.md`. Tests: `test_modules_api.py` 30, `test_modules_pkg.py` 12, `test_modules_events.py` 5, `test_modules.js` 17; qa lanes `qa-shell/apps-*.mjs`. Program: `holding/plans/apps-program/PROGRAM.md` (five codex reviews folded).

## 2.262.0 (2026-09-11)

- **Writing-style gate v1.2: the sinks are closed.** Three verification lenses (65 false negatives, 11 guard bypasses, 18 stale references) and a codex + DeepSeek consult: an unterminated fence or box, a blockquote, a header-shaped line or a governance label no longer hides prose from WS-1..WS-4; one giant line counts once per 200 chars; quoted spans blank at 80 chars; the audience downgrade needs authoring intent; pinned status also comes from the directory name; 19 widened phrase rows with false-positive guards; bullets, arrows, dingbats and emoji block like box-drawing; task tables need Impact and Effort in distinct cells. Gate tests 81 -> 126.
- **blueprint-check v3.1.** The LAST BLUEPRINT of a turn is the contract (a corrected re-emit supersedes), and a `Verify:` on the line after its step is inline. 5 new tests.
- **Stale pointers repointed** to `core:writing-style` in the start table, catalog, charters (SPEED, HUMAN-SUTRA-LAYER), defaults architecture, session-retrieve, capability audit, marketplace description, llms.txt and the terminal FAQ; skill v1.2 folds 15 rules the completeness sweep found missing (llms.txt hub of hubs, split wide tables, decision-box trade-off and verdict lines, estimation and handoff shapes).

## 2.261.0 (2026-09-11)

- **Writing-style gate: six verification folds.** The HARD Stop gate `writing-style-gate.sh` (shipped silently in 2.247.0 with `core:writing-style`, D72) widens after an adversarial verification run (0 P1, 6 P2) and a codex + DeepSeek consult: ask-to-run, closer, summary, glaze, apology and pleasantry variants (closers sentence-anchored); fully quoted and `--` prefixed lines now count toward the prose budget; governance field values are judged by unanchored rows only and padded fields (over 160 chars, or past the 45th) count as prose; geometric, braille and symbol glyph ranges block like box-drawing; GFM tables without outer pipes are checked for Impact + Effort. Tests 54 -> 81.

## 2.260.2 (2026-09-11)

- **Two scanner false-positive classes closed at the root.** The Bash mutation scanner now walks tokens per segment: a segment's COMMAND WORD (`path/scrub.sh in > out`), an interpreter's script operand (`bash x.sh`), a codex `-m`/`--model` value (`gpt-5.5`) and a quoted sed script (`'s/x/y/'`) are no longer scored as mutation targets. Operands of tee/cp/mv/sed -i/git add are kept, `sh -c`/`python3 -c` stay opaque, verb detection is untouched, and the 30-candidate cap is global again. `test-atom-floor-scanner.sh` (20 cases).
- **One implementation.** `dispatch-gate.sh` and `atom-floor.sh` export `DISPATCH_GATE_API=1` / `ATOM_FLOOR_API=1` so a host repo can shim onto them and fail closed when the plugin is absent (Asawa's holding copies are now such shims; its orchestrator derives targets through the shared `dispatch_gate_targets`). codex: CHANGES-REQUIRED x2 folded, ADVISORY x1.

## 2.258.1 (2026-09-10)

- A repo with no `.claude/dispatch-mode` file leaked the shell's own "No such file" line to stderr on every gated call (redirection order; caught by the fleet-shaped smoke test). Both runners now test readability first. Runner test 24/24.

## 2.258.0 (2026-09-10)

- **The dispatch gate and atom floor now actually run on every install.** Both hooks were wired in `hooks.json` but shipped as function libraries with no entrypoint, so outside the holding repo they were silent no-ops. `dispatch-gate.sh` gains a runner (reads the hook JSON, derives targets through one shared `dispatch_gate_targets`, enforces floor + envelope + Agent model binding), `atom-floor.sh` delegates to it, and the 2026-09-08 model-alias bridge, codex `-m` parsing, WORKROOT check and CLASS>=4 workflow floor are promoted from holding L1 to plugin L0 (`hooks/lib/wf-evidence.sh` added).
- Mode is `.claude/dispatch-mode` = `hard` | `warn`, default warn with no auto-promotion (WDP D-C keeps fleet HARD a founder call); malformed hook input fails closed in hard mode; a repo carrying the holding orchestrator is left to it. Tests: `test-dispatch-gate-runner.sh` (23) + `test-dispatch-agent-model-binding.sh` (9). codex CHANGES-REQUIRED folded (4 P1, 4 P2).

## 2.253.0 (2026-09-09)

**Reddit reads again, and it was blocking three things at once.** Every plain request from this
machine came back 403, and old.reddit answered a login page with a success code, which is why one
site's eighteen candidate communities all sat unverified. A real browser goes straight through:
warm the origin once, then fetch from inside the page. `research/reddit.py` is now the one place
anything asks Reddit anything, with a three-state answer that never confuses "nobody talks about
this" with "we could not look". Re-run live against the real 18: **10 kept, 8 dropped, 0
unverified, in 42 seconds.** Two bugs surfaced only by running it: a subreddit that does not exist
answers with subreddit rows instead of posts, so `r/ExperiencedRecruiter` reported "8 posts" titled
*googlejobs* and *Oil and Gas Life*. The Study Trends builder was on the same broken path and is
moved across.

**The length is one number, chosen by a person.** It was decided twice by two steps that never
spoke: the architect budgeted from the pages that actually rank, then the readable pass re-decided
it from a hardcoded 2,100 that knew nothing about them. Competitors at 3,200 words and competitors
at 1,400 both produced an article cut to 2,100. That ceiling is deleted, not softened. One question
now, asked once per run, before the expensive research: here is what the ranking pages run, here is
the average, use it or type your own. A typed number wins. Every step downstream reads that one
number, including the internal-link budget, which was the last one still measuring the draft.

`WORDS_PER_FACT` is now shared by the body writer and the rewrite instead of being one step's
private preference. The fact count follows the length rather than a fixed number.

**234 lines of the owner's own prompt writing, restored.** His edits were a week old and the app was
running older copies. The rewrite pass alone was missing "professional, not chatty", "put the basics
first", "connect the sections", and a far stronger rule about sections that wander off the
headline's promise. It was still carrying the chatty example AS ITS MODEL. A new parity suite now
fails by name when his originals drift ahead again, which is exactly how this went unnoticed.

**The three stations that only reported are now doing the work.** Enrich goes and researches what
the structure says is thin, instead of writing a note about it; nine sections on one real article
had asked and got nothing. A dead source is hunted and replaced rather than reported. And voices
from the field is built: it reads where practitioners argue in public and weaves the real arguments
in, which on the owner's own article was worth 1,273 words. All three log live. All three carry the
same honesty rule: a page that will not load is dropped, and a quote that is not really on the page
it claims is thrown away.

**A Prompts tab.** The words the agent writes by, editable without a developer: the eight format
rulebooks and the six writing prompts, with a flow at the top showing how an article actually gets
made. Edits live beside the owner's own files, so an app update never overwrites them, and Reset
puts a prompt back to what shipped. A save that loses a placeholder the code fills is refused with
the missing ones named, rather than breaking a run three steps later.

Also: the Library says what shape each article was written to · a takeaway block no longer ships
under a heading that promises a quick answer · the per-format wrapper rules the owner wrote are
wired in, so a comparison and a glossary no longer open and close alike.

## 2.252.0 (2026-09-09)

**The agent stops interrupting you.** A run used to stop five times. It now stops twice, at the two
that are decisions rather than reviews: which topic, and whether the draft is finished. The brand
pack, the research brief and the plan are written, announced in one line, and passed. The rule is
written into the code for whoever wants to add a stop later: the test is whether the agent genuinely
cannot continue without an answer, and "look at this" is not that.

**Nothing is lost, because the Library now shows the work as it is made.** A row appears the moment
an article starts and fills in piece by piece: researched, planned, the search picture, written,
edited. Each one clickable. A run that crashes leaves a row honestly showing how far it got.

The row is derived from the run, never copied out of it, so it cannot drift from what actually
happened, and a list of 300 rows with the full strip reads in 14 milliseconds. Its id is a pure
function of the run, which makes opening it idempotent by construction: two threads racing cannot
make two rows, and the rename at the end cannot move a row somebody is watching. A row whose run
folder is gone shows no strip at all rather than five empty boxes, because "we cannot know" and "it
never got that far" are different facts.

**The search picture.** One readable page of what the search results actually said: the keyword and
its numbers, who ranks, what they all cover, what none of them cover, what to avoid, the questions
worth answering, and who the article is written for. Pure assembly, no model call, so what you read
is what the steps produced rather than a summary of it. It counts both filter stages and lists the
questions that were set aside, so "22 elsewhere and 9 here" is answerable instead of looking like
things went missing.

**An article run no longer starts when it cannot measure anything.** The old balance guard sat below
the first step and behind a resume check, so a resumed run skipped it entirely and then quietly
substituted placeholder figures for every search call. That is the twenty minutes of work on numbers
nobody measured. It is now one pre-flight at the top that refuses before anything starts, naming the
balance, the floor and both ways out. It fails OPEN in every direction: no credentials, an
unreadable balance, a changed response shape, or nothing paid left to run all proceed, because a
network blip must never stop somebody writing. The floor is resolved at import, so a constant that
vanishes is an error rather than a guard that silently passes everything.

A placeholder run is still possible, but only by asking for it in so many words.

## 2.250.1 (2026-09-09)

**A sheet of ideas the workflow already produced can be loaded straight in.** Somebody who has run
the original `02-asset-engine` by hand does not have to pay for it twice: its `clubbed-ideas.csv`
loads into the Asset ideas tab in the shape a built sheet has. Columns are read by name, so their
order does not matter, and a file that is not a sheet is refused naming the column it wanted.

Two things it will not invent. The merged sheet carries no linkability score, so a loaded idea is
unscored rather than scored zero, because a zero reads exactly like a real rejection. And the fit
tag IS the outcome of the original's ownability test, so that verdict is carried rather than
guessed at.

**Three things found by loading the owner's own 1,892 ideas into it**, none of which a test would
have caught. The list drew every row at once: 41,000 elements and a page 165,000 pixels tall, which
is not a list anybody can use. It pages twenty-five at a time now, with the same control the site
catalogue already uses, so there is one idiom on that screen and not two. The summary sentence
reached the screen reading "1892 ideas from competitor-study, model-other-niches", which is right in
a file path and wrong in a sentence a person reads; there is one table of plain names now and
anything writing a line for the screen goes through it. And the ids were minted without their band,
so a loaded sheet could have collided with a built one.

## 2.250.0 (2026-09-09)

**Sutra can now work out WHAT to write, not just write it.** Layer 02 of the workflow, the asset
engine, is ported: three ways of finding ideas that never see each other's output until the end,
then a merge, then a check against pages the company already has.

Method 1 studies which competitor pages actually earn links and takes the FORMAT, never the topic.
Method 2 lifts shapes proven in other industries, from a table of nineteen copied verbatim off the
workflow rather than remembered by a model. Method 3 reads what the audience argues about in public
and turns recurring arguments into ideas. The three are kept apart on purpose: one method finds one
kind of idea, and letting them talk before the merge would collapse three independent signals into
one. They meet exactly once, where an idea all three found arrives carrying three kinds of evidence.

**All three judge with the SAME two tests, in the same words.** Ownability and Linkability live in
one file and no method may write its own. That is the original's own argument for why the pools can
be ranked against each other at the end; three paraphrases could not be. Linkability is scored out
of four by the model and the keep-or-drop line is derived in CODE, never asked.

**The engine stops twice and asks you**, through the same checkpoint every approval already uses:
the competitor shortlist and the subreddit list. A rewritten list wins over the proposal, always.
Taking the proposal anyway when somebody clearly typed something else would make the gate
decorative, which is worse than not having one. The answer lands in a file the builder checks on
its next run, so an approval survives a crash, a quit and a week off.

**A new Asset ideas tab.** The next unwritten idea sits at the top as a chip that writes the message
for you. The chip carries the idea's id as DATA and the id travels BESIDE the message, never inside
the words: it reaches the run's state before the model reads anything, so nothing has to read an id
out of prose and decide to look it up. That is a step that can quietly not happen and nobody would
know it had been skipped. The warning that the topic gate can still turn the idea down is on screen
before you send, not after.

**Ticking is provenance only.** A run that began at an idea ticks that idea when it reaches the
Library. An article you typed yourself ticks nothing, and nothing is matched by meaning. Matching
adds a whole class of wrong answers to save a rare piece of bookkeeping, and a wrong tick silently
drops an idea out of the queue where nobody would find it.

**Honest about what it could not do.** A method that ran and found nothing, and one that never ran
at all, are different facts and the screen says which. The competitor study needs DataForSEO credit
and refuses cleanly without spending; the trends method inherits the subreddit checker's rule that a
rate-limited Reddit is "unknown", never "empty".

Also: the writer brief box is capped short with an Open control that puts the whole file in the side
panel; page types carry plain-English display names; and three defects were found by building
against the shared file rather than reading it. Ids from three pools were going to collide. A
forgotten idea came back scored zero, which reads exactly like a genuine drop, so a keep-or-drop
decision was resting on a phrase in a sentence. And an idea row had nowhere to say it needs building
rather than writing, which the original added after its own engine turned 1,143 of 2,213 ideas into
calculators.

## 2.249.1 (2026-09-09)

**Installing Sutra no longer writes the new app on top of the old one.** When you open the app
from the disk image it offers to move itself to Applications, and Electron's own mover refuses a
read-only source, so almost every first install actually goes through the fallback underneath it.
That fallback was one line: copy this bundle onto `/Applications/` under the same name. `ditto`
merges rather than replaces, so every file the new version had deleted stayed on disk and the
installed app no longer matched its own signature. It also never looked at what was already there,
and never checked whether that app was running.

It now does what the updater has always done: copy alongside the target, swap the two with
renames, and put the old one back if the swap fails. A bundle already in Applications is only
replaced when it is the same app by its bundle identifier, and never while something is still
running out of it. Anything it refuses to do, it says, instead of half-installing and going quiet.
Found by opening the shipped app to check this release, which overwrote a real install.

**A quoted line break no longer makes your own numbers look confirmed.** Every drafted row in
stats.md carries a hidden marker saying the machine wrote it, and a row without one means a person
confirmed it, which is what stops a rebuild overwriting your edits. The stat, the number, the URL
and the quote all come back from the model, and they were written into the row as they arrived. A
quote that happened to contain a line break split the row in two: the marker rode away on the
second half and the first half was left looking exactly like a row somebody had confirmed. One
newline was enough to make the whole file read as finished, after which the next rebuild would
send its drafts to a side file instead of into stats.md. Four of forty-three rows split this way
on a first real run. Cells are now flattened to one line, and a pipe inside a value can no longer
open a column either.

**The style guide's "confirm with marketing" gate is written down and now has a test.** The
original workflow flags two fields for a person to confirm, the same shape as the persona gate. It
turned out to be ported already, across the template, the prompt and the builder's note, and a
review had recorded it as missing. Nothing tied those three pieces together, so any one of them
could have gone and the gate would have quietly stopped existing. `seo_agent/CONTRACTS.md` now
lists both confirm-a-draft gates and where each one surfaces.

## 2.249.0 (2026-09-09)

**The Knowledge tab stops nagging and starts reading like a document.** The brand pack asked to be
confirmed in four different places at once: a yellow banner, a warning symbol on every drafted row,
a "N to confirm" pill per file, and a review list. All of it is gone. The symbol that marked a
machine draft becomes a hidden marker, so a rebuild still never touches a row someone edited, but
nothing on screen tells them off. Legacy files are migrated on their next run and a legacy row is
still read correctly until then.

That hidden marker would have shipped VISIBLE. `mdHtml` escapes every `<` and `>` before it does
anything else, which is the whole safety argument of that function, so `<!--d-->` would have
rendered as those literal characters on every row -- worse than the symbol it replaced. It is
stripped after escaping, never before: stripping raw source could splice `<sc<!---->ript>` back
into a real tag. One strip covers all three hidden markers the app now uses.

**opinions.md is deleted.** Nothing ever read it. It asked the owner to answer an interview whose
answers no step used.

**The tab is rebuilt around the one file a writer actually reads.** The writer brief is on the page
in full, and the files it was assembled from sit behind one control. The four gate chips
(`enumeration accounting`, `response integrity`, `extraction coverage`, `traffic check`) are off the
screen; they still run and still write to catalogue-report.json. The meaning-index section and its
stats are gone, and the one sentence worth keeping became the map's caption. The page list shows
five rows. A standing screen carries no nags; a live checkpoint still says what it is waiting for.

**That door lists what the builder really read, not what was assumed.** The first version claimed
features.md, which writer_brief.py excludes BY NAME with a comment giving the reason, and omitted
voices.md, which it reads as one of four classified sources. So "Who writes" is not idle after all,
and features.md moved to where it belongs: read on every article, but not a source of the brief.

**The pages a call to action may link to are now a list you edit.** The format lives in one module,
so what the screen writes is what the writer parses. A row you add survives a rebuild. A page the
crawl has never seen is accepted and says so rather than failing silently.

**A first-run interview puts the questions the workflow has always asked out loud.** Six of them, in
the chat, once, each skippable, and a skip recorded as a skip rather than as an empty answer.
voices.md was the real hole: its builder drafts nothing by design, so it shipped with seven
placeholders that nothing was ever going to fill.

**A language prefix in a URL is a language, never a kind of page.** Thirteen of one site's
thirty-nine types were language codes, and 584 pages added by a refresh had no type at all: 2,933
of 12,318 rows mis-filed. The type list drops to 25 real kinds, the translations rejoin their
English originals, and languages become their own filter with real names. Page types also gained
plain-English display names, decided in the one model call that already classifies them.

**Library editing is back.** It was built, then lost when a corrupted git store forced a fresh
clone, which left the route calling a `store.library_update` that no longer existed. Both restored.

Also fixed: the honesty contract's "what the product is NOT" slot never filled, because it demanded
a comma-separated list and the only real boundary in the pack was a single item; `.ag-editrow`,
`.ag-libedit` and `.ag-lbl` had no CSS at all, so the traffic-import form rendered unstyled; the
confidence pill's hover text leaked "enumeration accounting" onto the screen; "meaning vectors" was
still in the Connections copy; and opening a file shifted the reader's position by several hundred
pixels, because `haspanel` reflows the left column three ways at once.

## 2.246.1 (2026-09-08)

- **The 2.246.0 DMG never built, and the reason was not the signing failure it looked like.**
  CI stopped at `Sutra.app: invalid destination for symbolic link in bundle`, after signing had
  reported success. The actual defect was in the bundle: @electron/packager 20.3.0 REWRITES
  RELATIVE SYMLINKS AS ABSOLUTE ONES when it copies an `--extra-resource`, so all eleven links
  in the runtime came out pointing at the build machine's own checkout --

      source   payload/python/bin/python3  ->  python3.12
      bundled  .../python/bin/python3      ->  /Users/<builder>/.../electron/payload/python/bin/python3.12

  Nine CPython links (`python3`, `python`, `2to3`, `idle3`, `pydoc3`, `python3-config`, two in
  `lib/pkgconfig/`, one in `share/man/`) and both npm ones (`npm`, `npx`). Those paths exist on
  no user's Mac, so had this shipped, every install would have carried a dangling `python3` and
  a dangling `npm`. codesign is simply what noticed first. The packager was upgraded from 18.3.6
  in 2.246.0 because 18.3.6 exits 0 while producing nothing on Node 26; 18.3.6 preserved these
  links relative, which is why v2.244.0's DMG carries the same nine and verifies clean.
- **`--extra-resource` is gone; `ditto` copies the payload instead.** It reproduces a tree
  verbatim, symlinks included, resolving none of them. `--no-deref-symlinks` was tried first and
  has no effect on extra resources.
- **The check that should have caught this now can.** `[ -x .../payload/python/bin/python3 ]`
  FOLLOWS the symlink, and on the build machine the absolute target genuinely is there -- so it
  passed, on the one machine where it could not fail, while producing a bundle broken everywhere
  else. Every symlink in the bundle is now resolved against its own directory and required to
  land inside the bundle; absolute targets and `../` chains that climb out both stop the build.
  Verified both ways: the broken bundle is refused and named link by link, the fixed one passes
  with 25 links checked, including Electron's own framework links.

**Not tested locally: Developer ID signing and notarization.** The fix was verified with an
AD-HOC signature only -- `codesign --verify --deep --strict` answers "valid on disk" and
"satisfies its Designated Requirement" on the ditto build and fails on the `--extra-resource`
one. Nothing in this change touches the Developer ID or notarization path, but that path has run
only in CI, not here.

Gate (code truth): four node suites re-run and green -- panel 304, governance 104, charters 31,
agents 34. Steps 4 and 4b were NOT re-run: this release changes one shell script, no Python and
no JavaScript, and both were green at 2.246.0 (pytest 1044 passed / 23 pre-existing failures,
eleven SEO suites ALL PASS). Production truth (qa-shell) and design truth (qa/) were not run.

## 2.246.0 (2026-09-08)

- **Codex has two sign-ins and you can switch between them without losing one.** Codex keeps
  exactly one credential -- `~/.codex/auth.json` carries `auth_mode` as either `chatgpt` or
  `apikey` -- and signing in with either DELETES the other. Measured on codex-cli 0.153.2 in a
  `CODEX_HOME` copy: switching to an API key removes `tokens` and `last_refresh` outright. So
  anyone who moved from a key to ChatGPT lost the key permanently, and Sutra had never held a
  copy. Sutra now stores the key in the login keychain (service `com.sutra.provider`, account
  `codex:api-key`) and can put either mode back on a click. The row reads the live mode from
  `codex login status` on every open and reconciles against it, so a `codex login` run in a
  terminal is shown as the truth rather than the stored preference.
- **A key is checked with OpenAI before anything is written.** `codex login --with-api-key`
  validates nothing: it takes any non-empty string, exits 0 and prints "Successfully logged
  in". A deliberately fake key was therefore accepted and the row read "billed per token",
  and every call afterwards failed with a raw 401 retried five times carrying websocket URLs
  and Rust module paths -- output nobody would trace back to a paste. Sutra now makes one
  authenticated GET to `api.openai.com/v1/models` (~0.4s to a 401) BEFORE the login spawn, not
  after: the login is what destroys the credential already there, so a rejected key must never
  reach `~/.codex`. 401/403/402/429/404 and transport failures each get their own sentence, and
  an unconfirmed key is refused rather than saved with a caveat. Restoring a saved key
  re-checks it too, since a key can be revoked after it was stored -- and a failed re-check
  KEEPS the saved copy, because the network may be at fault and it is the only copy.
- **The key never touches HTTP.** It crosses one pipe from the desktop shell to a Python child
  that owns the keychain -- the seam `updates_cli.py` already established -- so it is never in
  a request body, never through uvicorn's logging or validation surface, never in the backend's
  memory, and never in argv. Nothing on the return path can carry it: what comes back is the
  masked stub codex itself prints.
- **Keychain items are deletable across code identities.** Ad-hoc signing gives the app a new
  code identity on every install, and items written under the old one could not be removed by
  the new one -- leaving credentials nobody could reach or delete.
- **install.sh stages the connectors package, and proves the backend imports before claiming
  success.** `stage_runtime()` copied `sutra-ui/` and `lib/` and never `connectors/`, so a
  staged install produced a backend that died at import with `ModuleNotFoundError: No module
  named 'connectors'` -- app.py imports connectors_api, which resolves the package as a sibling.
  Staging still reported success, because the only assertions were for `app.py` and
  `placement_engine.py`. The DMG path was never affected: bundle-runtime.sh rsyncs the whole
  plugin tree rather than naming directories. There is now a third copy, an assertion for it,
  and an `import app` check that aborts the install -- so the next forgotten dependency fails on
  the machine doing the installing rather than at someone else's first launch.
- **The Electron build no longer fails silently.** `electron-packager` began exiting 0 while
  producing nothing: @electron/packager 18.3.6 -> extract-zip 2.0.1 -> yauzl 2.10.0 stalls
  mid-extraction on Node 26 and its promise never settles, so the process exits when the event
  loop empties. install.sh sent that output to `/dev/null` and only checked whether a directory
  appeared, so it fell back to the script bundle -- which has no desktop bridge, silently
  removing every IPC-only feature. Upgraded to @electron/packager 20.3.0, which replaced
  extract-zip with `@electron-internal/extract-zip`; the packager's output is now kept and its
  tail shown on failure. `npm run package` also lacked the `--ignore` flags that install.sh and
  make-dmg.sh both carry, so it swept in node_modules and the 95MB payload: app.asar was 309MB,
  now 0.2MB. `--prune` was removed (20.x prunes by default), and `execFile` -- used by
  `updateCli` and never imported -- was added, which had been throwing ReferenceError on every
  attach-mode update.
- **Two gate steps could not run at all.** Step 4 aborted with 50 collection errors on any
  machine that had built a DMG: `electron/payload/` and `electron/dist/` are gitignored build
  artifacts carrying a second copy of every `test_*.py`, and pytest refuses duplicate basenames.
  Step 4b died on every suite with `No such file or directory` because `run_all.sh` used `$PY`
  unquoted and this checkout's path contains a space; its summary grep matched none of that, so
  eleven suites printed a header and nothing else. Both fixed, and a failing suite now always
  prints its own tail.

**Not in this release, though it was on the list:** per-provider models, usage display and
context windows, DeepSeek's model selection reaching the CLI, and DeepSeek permission modes
applying -- all of that shipped in 2.243.0 (commit 2ced10b), including the `/api/settings`
change from a flat `models` list to `models_by_provider`.

**Known gaps.** Signing in to Codex still does NOT make it selectable: there is no Codex chat
adapter, and the row says so rather than implying otherwise. Validation stops a bad key being
saved but does not stop the 401 storm itself -- a key revoked AFTER saving still produces it on
the chat path, because that is raw ACP error surfacing in the streaming layer, not in this
credential code; restore-time re-checking narrows the window without closing it. The restore
spawn was never exercised end-to-end against the real `codex` binary: `CODEX_HOME` is stripped
from the spawn environment by design, so it cannot be sandboxed, and running it for real would
overwrite the operator's live sign-in.

Gate (code truth): four node suites green -- panel 304, governance 104, charters 31, agents 34
(473 counted checks). Eleven SEO engine suites ALL PASS. pytest 1044 passed, 23 failed -- the
same failures carried at v2.242.0-desktop and v2.243.0-desktop, none new: the release range
touches none of the seven files involved, nor anything they import. 15 fail standalone on
`asyncio.get_event_loop()` under the venv's Python 3.9; the rest appear only under the full run
and pass in isolation. Production truth (qa-shell) and design truth (qa/) were NOT run for this
release.

## 2.245.0 (2026-09-07)

- **The app carries its own Node, so a valid DeepSeek key is enough.** 2.244.1 closed the three
  client-side ways a validated key could end at no CLI. One was left and it was not about the
  client: DeepSeek is an npm package (`@sluisr/deepseek-cli`) that Sutra installs on demand and
  then SPAWNS, and the .app bundled its own CPython but no Node -- so on a Mac without Node the
  key saved, the install refused with a nodejs.org pointer, and the provider stayed
  unselectable. `bundle-runtime.sh` now vendors the official darwin Node tarball into
  `payload/node`, pinned and checksum-verified against two hashes written in that file, the same
  discipline the CPython interpreter and the SilverBullet sidecar are held to.
- **It is not a second copy of the operator's Node.** `deepseek_install.py` spends a paragraph
  refusing to install Node ONTO a machine and that reasoning stands -- it is a runtime other
  tools share. This one ships inside `Sutra.app`, is reachable only through the payload, is
  consulted only after the login-shell PATH and the usual install locations find nothing, and
  goes away when the app is dragged to the Trash. A Mac with Node keeps using its own; a test
  pins that order, because "prefer the version we tested against" is the plausible change that
  would break it.
- **Node reaches PATH for the spawn, not only the install.** The `deepseek` command npm
  publishes is a shim beginning `#!/usr/bin/env node`, so Node has to resolve on every later
  launch -- and those launches install nothing, so the PATH fix inside `npm_path()` never runs.
  Without `providers.ensure_bundled_node_path()` at the spawn, a perfect install dies as
  `env: node: No such file or directory`, which reads like a broken install rather than a
  missing runtime.
- **The binary is stripped and re-signed in the same block.** `node` is the largest file in the
  DMG; `strip -x` takes it from 122MB to 93MB (payload total 110MB after dropping headers, man
  pages and corepack). strip invalidates the signature the tarball ships with, and macOS does
  not refuse such a binary politely -- it SIGKILLs it, so the symptom is exit 137 with no
  message. An ad-hoc signature goes on immediately, and `make-dmg.sh`'s inside-out loop replaces
  it with the real identity.
- **Verified end to end, not by construction.** The payload was built, `PATH` and
  `_known_bin_dirs` were emptied to stand in for a Mac with no Node, and the bundled npm
  fetched the CLI and ran it: `deepseek --version` -> `1.3.2`. DMG grows by ~110MB.

## 2.244.1 (2026-09-07)

- **A DeepSeek pane stops failing with a Gemini error.** Every DeepSeek session died at
  `session/new failed: {'code': -32000, 'message': 'Gemini API key is missing or not
  configured.'}` -- a Gemini sentence, on a DeepSeek pane, with a valid DeepSeek key saved and
  the CLI installed. The key was put in the spawn environment and nowhere else. That is enough
  for the fork's own `refreshAuth`, but not for the step before it: the agent picks its auth
  type as `settings.security.auth.selectedType || USE_GEMINI`, with no environment arm for
  DeepSeek, and then refuses a Gemini session for want of a Gemini key. Any Mac that had never
  run `deepseek` interactively -- which is every Mac Sutra installs the CLI onto -- had nothing
  in that setting. Sutra now calls ACP `authenticate` with the fork's own method id
  (`deepseek-api-key`) and the key, once per spawn, between `initialize` and `session/new`.
  That is the vendor's path: it authenticates the connection and persists the setting the
  session creation reads.
- **A rejected key is refused where it happened.** A failed `authenticate` kills the process
  and says the provider did not accept the saved key, instead of falling through to
  `session/new` and resurfacing as the Gemini sentence above.
- **The stub agent now enforces the gate.** `qa/fake_acp_agent.py` answers `session/new` and
  `session/load` with that exact -32000 message until `authenticate` has run, and records the
  call. `TestDeepSeekSpawnedModel.test_the_session_is_authenticated_as_deepseek_before_it_is_created`
  reads that recording back from inside the spawned process, so the regression fails the suite
  rather than only the operator.
- **A correct key now means the install is attempted, whatever the client does.** The
  key->install chain lived in the browser, so everything it needed could be gone a moment
  after the key was written -- window closed, page reloaded, desktop bridge dead, or an app
  binary too old to carry the verb (the panel is served fresh by the backend while preload.js
  ships frozen inside Sutra.app). Each ended at a validated key on a Mac with no CLI and
  nothing running that would fix it. `POST /providers/deepseek/key` now starts the install
  itself, off-request, on `SAVED_NO_CLI`. The panel still calls the install route -- that call
  is what puts progress and a real failure sentence on screen.
- **npm is single-flighted.** The panel's install and the server's now both run for one key,
  and npm has no opinion about two of itself unpacking into one prefix. `install()` takes a
  lock; the second caller waits and is answered `ALREADY` from the first one's result.
  Measured without it: three of four concurrent installs failed.

- **Not `GEMINI_CLI_HOME`.** Pointing the fork at a Sutra-owned state directory would set the
  same setting, and would also move its session store (`~/.gemini/tmp/<project>/chats`) --
  orphaning every transcript `session/load` resumes from.

## 2.244.0 (2026-09-07)

- **Entering a DeepSeek key installs the DeepSeek CLI.** DeepSeek needs two things and the
  panel supplied one. A validated key was confirmed with "DeepSeek accepted the key and it is
  saved on this Mac -- DeepSeek is selectable above now" printed directly beneath a row that
  correctly read "Not installed on this Mac", because `installed` is `shutil.which()` and
  Sutra answers a message by spawning `<bin> --acp`. The operator had done everything the
  screen asked and had a provider that could not answer. The message now tells the truth when
  the CLI is missing, and the panel then installs it without a second click; a key saved
  earlier gets an Install button in the signed-in block.
- **The install is `--prefix`, never `-g`.** A global npm install writes to whatever prefix
  node was configured with, which on a Homebrew or system node is root-owned -- so it fails
  with EACCES, and the only ways out are sudo (which a GUI app must not ask for) or
  permanently repointing the operator's npm prefix. The package goes into
  `~/.sutra-ui/providers/deepseek` instead and the binary is registered through
  `provider_bins`, the settings-backed override the resolver already consulted ahead of PATH
  and which had never had a control in front of it. No sudo, no PATH edit, no shell rc file,
  nothing outside `~/.sutra-ui`, and the row flips on the next read with no restart.
- **The version is pinned to the build the adapter was measured against.** `@sluisr/deepseek-cli@1.3.2`
  is what the ACP transport was read out of and probed against on the wire; `latest` would
  point a verified adapter at an unverified CLI.
- **Each failure names its own fix.** No npm, npm exiting non-zero, npm succeeding while
  publishing no `deepseek` command, a slow registry, and an install shadowed by a live
  `SUTRA_UI_DEEPSEEK_BIN` are five different problems, and each says which happened. Sutra
  does not install Node: a Mac without it is pointed at nodejs.org rather than given a second
  copy somewhere unexpected.
- **A registered path whose file has gone no longer hides a working CLI.** `provider_bins` is
  validated when written, so this only happens afterwards -- clearing `~/.sutra-ui`, or
  deleting the install by hand. Honouring the stale record meant reporting "not installed" on
  a Mac where the operator had since installed the CLI globally and it was sitting on PATH.
- **An app older than this feature says so in one sentence.** The panel is served by the
  backend and is current while `preload.js` ships frozen in the bundle, so the button can
  exist before the verb behind it does. That case is detected rather than thrown, and answers
  "Update the Sutra app to install the DeepSeek CLI from here" -- not a raw npm command, which
  both leaked internals the install copy is scrubbed of and recommended the global install
  this change exists to avoid.

## 2.243.0 (2026-09-07)

- **DeepSeek is a provider you sign in to.** Sign-in happens in a browser; the key goes to
  the login keychain and the settings marker keeps only its mask. Where the marker and the
  keychain disagree the marker is dropped, so the row flips back to not-signed-in on the
  next read instead of reporting an unexplained failure.
- **Each provider brings its own models, and DeepSeek's reach the CLI.** The picker is built
  from the provider's own catalogue rather than one shared list, and the chosen model is
  passed on the flag that provider actually reads.
- **A pane knows its provider before the first message.** It no longer has to send a turn to
  find out, and the settings section is called AI Provider again.
- **A pane only shows the controls its provider can honour.** Turn options and permission
  modes are DECLARED per provider and the client renders from that declaration. On a DeepSeek
  pane all five turn options were previously collected, sent and dropped -- ACP's prompt
  request has no field for them to travel in -- while the control still displayed the
  operator's choice. A mode stored globally under Claude but unavailable here is still shown
  and still selected, disabled and labelled with the reason, because filtering it out left
  the browser displaying the first option instead: a pane running `default` claiming `plan`.
- **DeepSeek's permission mode reaches the CLI, and a mode that cannot be set says so.** The
  panel had been asking with `session/set_session_mode`, a method the installed CLI does not
  implement, and mapping `acceptEdits` to the argv spelling `auto_edit` rather than the wire's
  `autoEdit`. The response was never read, so the runtime recorded the mode it had ASKED for:
  every DeepSeek pane this panel has run displayed the operator's mode while the session ran
  in `default`, and a pane set to plan was not read-only. The response is now checked, the
  recorded mode is what the CLI reported, and a divergence is stated on the pane. Verified
  against the real CLI: under plan a write was attempted and refused; under bypassPermissions
  the same prompt wrote the file.
- **Usage reports what the provider actually has,** and a context window can no longer
  quietly shrink to a default when the real figure is unknown.
- **Codex signs in and out without Electron,** and the Codex row says which credential is
  paying for it.
- **Routines moves back to Settings -> Automation.** It spent two days as its own rail
  destination (2.237.0, 2026-09-02). The rail is the standing surface -- the places you work
  from all day -- and Routines is a screen you open when you set a schedule up, not while the
  schedule runs. Eight destinations made the rail a list; seven make it a set of places. Same
  row, same screen, same name, back in the position it held before: after Automation and
  before Connectors. An operator parked on the old destination is carried across rather than
  dropped on Now, and deep links keep working.
- **The Shadow delegate path is guarded to Claude,** with a characterization test.
- **Two "no key" tests stopped being machine-independent and were fixed.** `_fetch` resolves
  through one path (SUTRA_UI_DEEPSEEK_API_KEY, then DEEPSEEK_API_KEY, then the keychain), so
  clearing one env var left a signed-in Mac reaching the real balance endpoint and reading a
  live balance. The suite now empties the resolution path, not one of its three inputs, and
  the reason sentence still comes from the real producer.
- **QA note:** the system Python behind `.venv` sets `sys.pycache_prefix`, so bytecode for
  `sutra-ui/*.py` lands under `~/Library/Caches/com.apple.python/` and not in a tree
  `__pycache__`. Sabotage checks must clear that cache or they report a confident wrong answer.

Gate (code truth): eleven SEO engine suites ALL PASS; all 14 node suites green (668
counted checks across the eleven that count, all-green from the three that do not);
pytest 907 passed, 23 failed -- every failure present by name at v2.242.0-desktop, none
new, two fixed. Production truth (qa-shell) and design truth (qa/) were not run for this
release.

## 2.242.0 (2026-09-05)

- **The research is a team asking questions, not a keyword lookup.** Four researchers with
  different jobs (the builder, the sceptic, the evidence one, the practitioner) each interview
  an expert, every question seeing the previous answers. Their findings are written up as a
  cited dossier, and the article's facts are lifted from that. Measured on a live run: 16
  questions across 48 searches, a 14,856-word dossier, 483 facts, and 256 of them citing more
  than one source. A fact that no single page states was impossible before.
- **The site catalogue reads the whole site.** A cap you gave once ("read at most 400 pages")
  was frozen into the cache and reused by every later run, and all four coverage checks still
  said PASS. The cache key now carries what shaped the file, the default cap is gone, and a
  catalogue with URLs found but never read FAILS its check and says so. Testlify went from 400
  pages to 11,734, every URL read.
- **The brand pack is rebuilt on that catalogue** and is now richer than the workflow it was
  ported from: customer stories 9,555 words (it was empty), brand cards 47 (there were none),
  product facts 12,833 words. Writing examples are always real published articles, never the
  homepage or a pricing page.
- **The run log groups by stage.** Setup, Topic, Research, Blueprint, Draft: one line each with
  its time and what it found. Click one to see every step inside it.
- **A research run ends in documents again.** The brief and the bundle are written as files,
  and the evidence trail names all twenty working files in plain English so any step of the
  research can be opened and read in the panel.
- **The app repairs its own runtime.** A setup made before a library was added stayed without
  it forever, and the failure surfaced as a crawl that read zero pages ("No module named
  'bs4'"). The app now checks at launch, installs what is missing, and if it cannot, says which
  library is missing and what it is for.
- Honest reporting throughout: a low DataForSEO balance is said in the first message rather
  than a footnote, paid steps check the balance before spending, an article never cites its own
  publisher as a source, demo research is stamped on the draft, and unverified claims reach the
  summary instead of a JSON field.

## 2.241.0 (2026-09-04)

**Chat says which message is running and which is waiting.** Typing a second
message while a turn is still streaming is normal, and the message was never
lost -- the client sends it at once and the server queues it -- but every turn
was marked "thinking" the instant it was sent, so a queued message showed the
same breathing pulse as the one actually running. Two turns both claimed to be
working and there was no way to tell whether the new input had been taken.

A turn that has been sent but not started now shows "Queued -- sends when the
turn above finishes" (with its place in line when more than one waits), or
"Sent -- waiting for the agent to start" for the first message of a cold pane.
The state is derived from the send queue rather than a stored flag, so a turn
cannot get stranded looking queued. Verified end to end by driving the real
composer (the Send button becomes Stop mid-turn, so the submit path is Enter)
through the full queued -> running -> answered lifecycle.

## 2.240.0 (2026-09-04)

- **The SEO Writer is now a port of the whole workflow, not a sketch of it.** Setup reads
  every page of the site the way the workflow's catalogue engine does (CMS API, sitemaps,
  web archive, crawl, with coverage gates), indexes every page by meaning with Voyage, and
  builds the brand pack from the site's own pages: voice, style guide, product facts,
  readers, real numbers, customer stories, brand cards, the pages a call to action may link
  to, and the writer brief every article follows. You confirm the flagged rows before they
  are used. Per article it runs the content machine (the world statement, real keyword
  numbers with the world check, the live results with Google's own answer, the winning
  pages, evidence with verbatim quotes and sources, the gap check, your own pages found by
  meaning) and the write phase (planner, architect by format, the writer with its editing
  passes, internal links laid in by meaning and judged on real page text, sources numbered).
- **Sites behind a bot wall can be read.** A real customer site answered every plain request
  with a JavaScript challenge, robots.txt and the sitemap included, and cookies from a
  browser did not help a plain client. The agent now recognises a challenge and reads that
  site through a real browser: the app's own hidden window. One request in flight, loopback
  only, a token per launch. On a developer machine Playwright does the same job.
- **Knowledge shows what the agent knows.** The company record you can edit, the page
  catalogue with its coverage gates and a search box, the page index with a map of the
  pages by meaning, and every brand file, readable and editable in the panel.
- **No credit talk.** Every step runs when called. Paid steps check the DataForSEO balance
  first and say plainly when they skipped. Five stages on the bar, five checkpoints: the
  brand pack once, then the topics, the brief, the plan and the draft.
- **Memory reaches the work.** A rule you save once is handed to every step that shapes or
  writes prose, and to the research steps that decide topic and angle.
- **A fresh chat knows what is already done.** The agent is told what Knowledge holds (catalogue,
  page index, brand pack) so it goes straight to the article instead of re-running setup. The
  source check and the research page reader read walled sites through the browser too.
- **Approving the draft saves it.** The Library entry is written by the app the moment you
  approve, titled from the article's own H1; the agent can no longer say "saved" before it is.
- **Tools in plain English.** What each does, when it runs, what it needs, how long.
- Engine: `sutra-ui/seo_agent/` gains `foundation/`, `brand/`, `research/`, `write/`, the
  Voyage index (`tools/_index.py`, `tools/voyage.py`) and the browser client
  (`tools/_browser.py`); 74 prompts ported near-verbatim under `prompts/`. Shell: a
  loopback fetch service in `electron/main.js`. `requirements.txt` gains `numpy==2.0.2`
  (wheels for both Mac architectures, and the dev venv's Python 3.9). Suites: engine
  ALL SUITES PASS (foundation 75, browser 18, brand 140, research 69, write 141 plus the
  older six); `test_agents.js` 30; `test_agents_api.py` 16; `test_shell_browser_fetch.py` 8.

## 2.239.1 (2026-09-03)

- **An app run from the installer disk image now offers to install itself.** Open
  the DMG, double-click Sutra without dragging it anywhere, and it opens and works
  and says nothing. A disk image is read-only, so that copy can never replace
  itself: every update from then on is impossible, and nothing says so. A user
  ran 2.238.0 that way for weeks and found out only when an update finally
  refused. macOS cannot fix this from the other end, because opening a disk image
  is not allowed to run code, so the app has to move itself. It now asks once, on
  launch, and moves and reopens from Applications when you say yes. "Do not ask
  again" is honoured; a source checkout is never asked.
- **The refusal says what is wrong instead of naming a permission bit.** The old
  message was "/Volumes/Sutra 2.238.0 is not writable by this user -- install the
  DMG manually", which names a folder and a flag and never the cause. It now says
  Sutra is running from the installer disk image, that a disk image is read-only,
  and what to do about it, in that order.
- **And it says so before the download, not after.** Both update paths asked for
  240MB first and refused second. The automatic one is the worse of the two: on a
  machine that can never install, it re-fetched the whole image on every schedule
  tick, forever, with nobody watching.
- Guard: `updates.install_blocker()`, one rule asked by the manual button, the
  automatic staging route and the installer itself, so the sentence cannot differ
  by path. Shell: `ensureInstalled()` in `electron/main.js`, before the backend
  starts, using Electron's own mover with a `ditto` fallback (a plain copy breaks
  the signature inside a .app). 14 new checks in `test_update_install_guard.py`.

## 2.239.0 (2026-09-03)

- **Agents, and the first one: the SEO Writer.** A new rail destination between Chats and
  Routines. Name a topic or ask for ideas; the agent indexes your website, learns how you
  write, researches the keyword with real search numbers, builds an article structure and
  writes the draft in your voice. It stops at four checkpoints -- topic ideas, the research
  brief, the blueprint, the draft -- and shows each in a review panel where you pick, reorder,
  or rewrite one paragraph at a time before it carries on. The next step reads your edited
  file, so redirecting the agent is editing the artifact, not arguing with it.
- **Every step is named before it is taken, and every credit asks first.** The run log reads
  the way a colleague would report: the sentence the agent wrote before acting sits under the
  step it took, sub-steps nest beneath it with their durations, and a failed step says what it
  will try instead. A paid step (topic ideas, research) stops with the cost stated and does
  nothing until you say yes; the gate is enforced by the loop, not asked of the model.
- **Bills the subscription the chat already uses.** The agent drives the `claude` CLI that
  `providers.py` resolves for the panel, so there is no API key anywhere and the billing
  invariant the rest of this app refuses to break holds here too. Transient upstream errors
  (a 529, a rate limit) are retried with backoff and never reported as a sign-in problem.
- **Honest about its data.** Without DataForSEO credentials the agent still runs, on keyword
  numbers labelled demo everywhere they appear. A site that refuses the crawl (a bot wall
  returning 429 on the first request, seen live) is indexed from what it ranks for instead,
  and the agent says plainly that it cannot learn a voice from titles.
- **Data lives beside the panel's own.** `~/.sutra-ui/agents/seo/` holds chats, runs,
  artifacts, knowledge, memory and the library; the DataForSEO credentials are owner-only
  and never echoed back to the screen. Nothing is written inside the bundle.
- Engine: `sutra-ui/seo_agent/`, a standalone package with its own 160-check suite; routes in
  `agents_api.py` under `/api/agents/seo/`; screen in `17-agents.js` + `agents.css`, drawn
  from Sutra's own tokens and components. `requirements.txt` gains `httpx` and
  `beautifulsoup4`, pure-Python so the DMG bundle carries them.

## 2.238.0 (2026-09-03)

- **A chat can change which AI answers it, and the conversation comes with it.** Pick a
  different assistant in Settings and your next message goes to it — carrying every prior
  turn verbatim, tool calls and their results included, with nothing summarised. The two
  providers cannot read each other's sessions, so the prior conversation is read out to the
  new one as its first prompt. A marker in the thread says what was carried and, when
  something could not be, why: a new assistant answering turn 51 as though it were turn 1 is
  the failure the whole feature exists to prevent.
- **The recording is fenced, and the actions in it are past tense.** A replay is mostly file
  contents and command output that nobody vetted, handed to a model that acts on what it
  reads. Each transcript is wrapped in a marker carrying a per-switch random nonce, so quoted
  text cannot close the fence and speak with the prompt's authority; the payload is refused
  outright if that boundary cannot be guaranteed. Tool calls are rendered as already executed,
  so the receiving assistant reads a record rather than a plan and does not re-apply an edit
  the disk already has.
- **Credentials are stripped on the way out, and the strip is auditable.** Twelve credential
  shapes — keys, tokens, JWTs, private keys, webhooks, database URLs — are redacted before
  anything leaves the machine. Because that happens silently, every switch appends a row
  recording which SHAPES matched and how many, never the values: a log holding what it caught
  would be a second copy of every secret.
- **Settings is where the assistant is chosen, and it says so in plain words.** "Settings ›
  Preferences › Settings" is now "Settings › System › AI Assistant" — the old row repeated its
  parent and named a group that held one thing. "Which AI CLI this panel drives … binary on
  PATH, config directory, adapter, stream-json protocol" is now "Which AI answers your
  messages", and a provider that cannot run says "Not installed on this Mac" before it says
  anything technical. Workdir is Project folder.
- **Usage follows the assistant you picked.** DeepSeek is pay-as-you-go, so it reports a
  balance where Claude reports a percentage of a rate-limit window. Usage now renders inside
  the AI Assistant screen rather than across the app, and the rail badge, the footer meter and
  the per-chat menu all read the same figure — they had each been deriving Claude's percentage
  directly, so selecting DeepSeek left three readings describing a plan the panel was no
  longer using.

## 2.237.1 (2026-09-02)

- **The Chats department view stopped hiding most of your chats.** It grouped only turns that
  carried a resolved department and silently dropped everything else — which on a real machine
  is most of the list: an unopened transcript has no turns loaded yet, a transcript that ran in
  the terminal carries no department by design, and a turn the engine could not place carries
  mode "none". The view read as a complete index of your work while showing the subset that
  happened to route. It now PARTITIONS the list: every chat Recent shows appears here too,
  under its departments or under a counted "No department yet" group that states which of the
  four reasons applies. Nothing is invented to fill the slot.
- **A department that left the registry no longer swallows its chats.** Its group could not
  render, but the chats were already counted as filed, so they fell between the two.

## 2.237.0 (2026-09-02)

- **Routines is its own rail destination.** It was a row two clicks deep under Settings →
  Automation; a routine is not a setting, it is work the operator scheduled. It now sits next
  to Chats — what you run, and what runs without you.
- **Chats groups by Recent or Dept only.** Project grouping and the sort control it fed were
  deleted: a chat's folder already appears on every row, so the mode bought a second way to
  read the same fact. Stored collapsed-project keys are dropped rather than carried forward.

## 2.236.2 (2026-08-28)

- **The usage-guard's deadlock exemption now checks path identity, not just a filename.** It
  previously exempted any Bash command whose target filename was `sutra-usage`, so a look-alike
  file could carry an arbitrary command past the hard block. The exemption now resolves the real
  path and requires this plugin's own helper, drops an interpreter token only when it resolves to
  a genuine bash, and refuses anything with pipes, redirection or chaining.
- **The block message now says the override must be run exactly as printed.** A command with a
  pipe appended misses the exemption and is blocked too, which reads as the guard being broken.

## 2.236.1 (2026-08-28)

- **The codex gate-log now records which model ran.** `model` added to the documented
  gate-log.jsonl schema. Until now the row carried verdict, tokens, mode and commit but NOT the
  model, so a silent revert to the top tier left no trace and no past review could be audited for
  which model executed it. Optional for legacy rows, required for new ones — readers that ignore
  unknown fields are unaffected (codex re-review, 2026-08-28).
- Not shipped: *enforcement* of the model pin. A codex re-review proved the planned
  dispatch-gate check cannot work as designed — `dispatch-gate.sh:58-59` returns early on
  `no-targets` (a read-only `codex exec` has no mutation target, so the check would never run) and
  `:46-49` establishes that Bash arguments are target PATHS, not the raw command, so there is no
  command line to inspect. Closing it requires a change to the dispatcher's gate contract, not a
  hook edit. Filed in holding/TODO.md with the findings.

## 2.236.0 (2026-08-27)

- **codex now runs the model the dispatcher chose.** The resolver has always returned a codex
  model per class (gpt-5.4-mini class 1, gpt-5.4 class 3, gpt-5.5 class 5), but nothing passed
  it, so codex silently used its server default — gpt-5.5, the most expensive tier — even for a
  class-1 unit. The tier decision was a no-op. Found by a four-agent verification run.
  `codex-sutra` gains a **Model resolution** section: it reads the frozen dispatch record and
  splices `-m` as a bash ARRAY, but only when `PROVIDER=codex`. A codex review of Claude work is
  review machinery, not a codex-provider dispatch unit, so those keep codex's default and no
  existing review changes behaviour. `codex exec resume` is excluded so a resumed session keeps
  its original model.
- **`sutra-dispatch` persists `PROVIDER`.** It gains `--provider` (default `claude`), passes it
  to the resolver, and writes `PROVIDER=` into the frozen record next to `MODEL=`. Without this
  the launcher could not tell whether to pin a model, so the skill-side fix alone would never
  have fired.
- Verified: `resolve --provider codex --class 3` freezes `PROVIDER=codex MODEL=gpt-5.4`; omitting
  the flag still freezes `PROVIDER=claude MODEL=claude-sonnet-5`. `-m` passthrough proven live —
  baseline banner reports gpt-5.5, `-m gpt-5.4` reports gpt-5.4, and a bogus model exits 1 with
  the API rejecting it, so the flag reaches the outbound request rather than only the banner.

## 2.235.4 (2026-08-26)

**"Claude is installed but the panel cannot find it" — four causes, four fixes.**

A user reported Claude installed and Settings showing `binary 'claude' not on
PATH (config found at ~/.claude)`. The tell was in the same screenshot: ALL
THREE providers reported "config found". Someone with ~/.claude, ~/.codex and
~/.gemini has all three CLIs — that is not three missing binaries, it is PATH
repair failing wholesale.

CLAUDE DESKTOP IS A DIFFERENT PRODUCT. Verified against an installed bundle:
/Applications/Claude.app contains no executable named `claude` anywhere.
Installing Desktop gives this panel nothing to drive. That case now says so and
names what to install, instead of reporting a PATH problem that does not exist
— the cruellest version of this bug, because nothing was broken and the message
sent the operator hunting.

THE SHIM DIRS WERE THE GAP. The known-locations probe covered Homebrew, npm,
yarn, bun, volta and deno but no version-manager shim directory — pnpm, mise,
asdf, nodenv, fnm. ~/Library/pnpm exists on the maintainer's own machine and
was not probed. A shim dir is exactly where a CLI lands when the operator
manages runtimes, and it is never on a GUI launch's PATH.

THE HARVEST FAILED SILENTLY. Reading the login shell's PATH had an 8s timeout;
a first GUI launch pays for the whole rc chain (nvm, conda, oh-my-zsh) and a
shell that takes nine seconds is slow, not broken. Raised to 25s, and the
failure is now explained: "your login shell took over 25s to start" and "your
shell startup printed output that hid its PATH" are different problems with
different fixes, and the panel could not previously tell them apart.

AND AN ESCAPE HATCH THE OPERATOR CAN REACH. The documented fix was
SUTRA_UI_CLAUDE_BIN. For a .app opened from Finder that means `launchctl
setenv` plus a relaunch, and it does not survive a reboot — the panel was
naming a fix most of the people who needed it could not perform. There is now
POST /api/settings/provider-bin, persisted to settings.json and consulted by
_bin_for. The env var still wins, so tests and terminal launches are unchanged.

The path is validated at SET time: a file that does not exist or is not
executable is refused rather than stored. Accepting it would trade "cannot find
it" for "found it and it will not run" — a worse error, later, and further from
the mistake.

Reads the settings file directly rather than through load_settings(), which
calls active_provider_detail() -> discover_providers() -> _describe() ->
_bin_for(); going through it would recurse on the first call. There is a test
for that specific loop.

16 tests, mutation-checked: reverting the Desktop branch, the settings
override, the set-time validation, or the timeout each fails the suite.
## 2.235.3 (2026-08-26)

- **The workspace stops falling apart in a narrow pane.** Drag the divider in
  and the document column used to collapse to zero width, throwing the
  editor's content outside its pane — over the next pane, swallowing clicks.
  The tree and the FILING rail now yield first, the document keeps a floor,
  and a table can no longer widen the editor past its column (prose stopped
  wrapping and both got clipped mid-word).
- **Clearing a search brings the tree back.** Typing then clearing the box (or
  pressing Escape) left an in-flight flag set forever, so the sidebar showed
  "searching…" permanently — tree and lens buttons gone until you searched
  again. Both found by a real-gesture sweep driving the app under 269
  background repaints.

## 2.235.2 (2026-08-26)

- **The whole panes row stops rebuilding when nothing changed** — hover
  states stop dying and buttons stop swapping mid-click on background
  activity (idle probe: 0 rebuilds in 10s, was every frame). Save-state chip
  updater un-broken (duplicate handler). Org/Folders rows gain the app's
  hover wash, radii, and 120ms motion (reduced-motion respected).

## 2.235.1 (2026-08-26)

- **The Folders lens works now** — the file walk capped at 4,000 files of any
  type, so most markdown folders never appeared; the walk now filters to
  markdown before the cap (3,013 docs, untruncated). Rebuilt as a real tree:
  collapsible folders with counts, root docs on top, tooling dot-dirs hidden,
  loading skeleton and a retryable error state.

## 2.235.0 (2026-08-26)

- **Tables never lose their shape.** They render as one solid block, always;
  click a cell to edit it in place (Enter commits, Tab hops cells, Esc
  cancels), "+ row" grows the table. The Done button is gone — docs are
  simply editable, autosave persists, a quiet chip shows save state. Editor
  scrolling is one scroller now (the wheel glitch is dead).

## 2.234.1 (2026-08-26)

- **The sidecar is gone, the folded screens are gone** (expired one-release
  clocks): sb_sidecar archived, `/api/files/status` + `S.sb` + `sbUrl` +
  Knowledge/Files code deleted; `openScreen` still redirects the old ids.
  Polish: shadow-FAB content gutter, git dense rows (35px) + filter, read-view
  metadata card, twin-title suffixes, search skeletons, editor/settings copy.

## 2.234.0 (2026-08-26)

Coverage trio (D31) ported fleet-side: auto-coverage (PostToolUse), coverage-gate (Stop, SOFT), log-coverage — repo registry at os/method-registry.jsonl with fallback to the plugin-shipped one. D69 migration seam: GitHub client id resolves env > ~/.sutra-connectors/github-client-id > legacy default, so the successor Asawa-owned App drops in with one echo, no code change. Connectors suite 217 green; seam+coverage sim 6/6.

## 2.233.0 (2026-08-26)

W-next closeout: bin/sutra-edge (A22 Edge Engine) ported fleet-generic — state at .sutra/edges/, repo-root from CLAUDE_PROJECT_DIR/git; round-trip sim 6/6 (add/list/fire/flags/clear/check). New skill updating-canon: five-step routing for canon edits (charter section / new ADR / both / archive / reject), generalized from the Asawa D54 discipline.

## 2.232.1 (2026-08-26)

- **The Edit button is gone** — docs open in edit; remaining read views enter
  edit by clicking the body (selections/links safe) or pressing `e`. Sidebar
  highlight now follows the open screen (was stuck on Org). Audit batch:
  evals goal ellipsis, teamsutra newest-first, usage name dedupe, verdict
  dates unwrapped, git rows deduped, connectors title, Optimus placeholder.

## 2.232.0 (2026-08-26)

Scanner FP fix (atom-floor.sh, both twins): sed pipe-delimited expressions, slash-only string args, and quoted reader-segment patterns (grep/jq/awk) no longer become envelope-gate mutation targets; in-place editors (sed --in-place anywhere, gawk -i inplace) now correctly gate. FP-replay suite #15-#17, 28/28. Governance loop ported fleet-side: daily-governance-audit.sh (generic checks: hooks.json integrity, project json, unarmed git gates, failing routines, missing GOVBLOCK; ledger at .sutra/governance/findings.jsonl), findings-banner.sh on SessionStart, governance-triage-headless.sh fix-one LLM pass. Fresh-repo sim 9/9.

## 2.231.2 (2026-08-25)

- **Desktop DMG builds again**: sutra-ui `.venv` had been committed as a
  machine-local symlink (dangling on CI, packaged into the bundle, codesign
  verify failed both arches — v2.228.0 + v2.231.1 tags). Removed from the
  index; `.gitignore` pattern hardened (`.venv` matches symlinks too).

## 2.231.1 (2026-08-25)

- **Default-edit now reaches every doc** (87% of the corpus was unfiled and
  excluded — guard dropped, File-it banner rides above the editor); **search
  moved into the pane header**, the `.ws-top` band deleted (search sits at the
  pane top); read renderer keeps wrapped bullet lines + `_em_`; search focus
  ring; tree-row path tooltips. First visual-bug audit: 49 findings filed.

## 2.231.0 (2026-08-25)

W4 closing wave: workflow-floor.sh — Stop ADVISORY for heavy multi-file turns with no Agent/Workflow dispatch (G5; default OFF, enable via ~/.sutra/workflow-floor-enabled; never blocks). capability-audit.sh gains an install-surface section (settings-wired hooks without plugin twins, git hooksPath, launchd routines) so parity gaps stop hiding. Floor smoke 4/4.

## 2.230.0 (2026-08-25)

W3 scheduler: new bin/sutra-routine — user-level scheduled routines (add/list/status/run/remove) backed by launchd agents os.sutra.plugin.* through the stable ~/.sutra/bin shim; run ledger at ~/.sutra/routines/runs.jsonl; cron suggestion on non-macOS. /core:uninstall documents full reversal (gates, routines, shims); /core:start company banner points at sutra-routine and the standalone native@sutra runtime. Routine lifecycle sim 11/11.

## 2.229.0 (2026-08-25)

W2 installer wave: /core:start on profile=company (or --os / --git-gates) scaffolds an os/ operating layer (TODO, DIRECTIONS, SYSTEM-MAP, department registry; only-if-absent, never overwrites), installs .githooks pre-commit/pre-push test gates via the stable ~/.sutra/bin shim, and extends the managed CLAUDE.md block with PLACEMENT, DISPATCH+Work-Atom, and marker-lifecycle contracts. New: bin/sutra-test-gate (armed by test_command in .claude/sutra-project.json), /core:company and /core:onboard (single-repo 8-phase). Fresh-repo sim 15/15.

## 2.228.0 (2026-08-25)

- **Sign in from the app.** The Usage screen's Account card gains a Sign in /
  Switch account button — it runs Claude's own browser auth flow; the button
  doubles as Cancel while a sign-in waits. The card slims to the four rows you
  act on, with diagnostics behind Details, and the screen's explainer notes
  shrink to one line.

## 2.227.0 (2026-08-25)

W1 fleet parity: md-standard-gate (PostToolUse Edit|Write) and atom-cards-stop-check (Stop) promoted from asawa-holding to plugin L0 and wired in hooks.json. Ships 4 engine-of-record mirrors, canon seed (13 charters + 36 ADRs) at os/canon/, and 4 authoring skills (writing-llm-md, writing-adr, writing-engine-charter, skill-resolution). Suites: atom-cards 11/11, md-gate smoke 3/3 (incl. new macOS /var symlink canonicalization fix), ownership-audit PASS.

## 2.226.3 (2026-08-25)

- **Attach mode no longer costs you updates.** The shell gains an update
  sidecar: in attach mode (a CLI or checkout serving the pinned port) every
  update verb runs the BUNDLE's own python (`updates_cli.py` wrapping the
  untouched `updates.py` machinery) — no HTTP, no token, same staging state
  machine, now flock-serialised across processes. New `sutra:update-state`
  IPC + feature-detected renderer (Settings row, background stage, countdown
  banner read the shell in attach mode) — inert until the next DMG, lies in
  no old/new combination. 11 new CLI tests + 9 source pins.

## 2.226.2 (2026-08-25)

- **CI green for the desktop lane**: org-import test pins updated to the grown
  registry (55 domains, 162 charters; Sutra OS gained the Sutra Desktop
  domain) — the v2.226.1-desktop DMG run failed on the stale counts.

## 2.226.1 (2026-08-25) 

- **Workspace docs open in the editor by default** (read-first stays for
  restore/search/read-only/unfiled/gone); tables now render as tables inside
  the editor; `[[wiki-link]]` docs no longer crash the mount (fork host fix,
  bundle re-pinned); header gap tightened ~35px; left tree scroll survives
  background repaints. Dual consult folded; 44/220/230 suites green.

## 2.226.0 (2026-08-25)

- **Focus and Org fold into the rail.** Their rows now open as an inline
  accordion under the destination button; the 240px second plane no longer
  appears for them, so the screen takes its width. Click the open parent to
  fold it; the screen stays. Rows still come from `DEST_PLANES`; a remembered
  pick still lands. Design: founder canvas 68c685b1; codex P1/P2 folded
  (child rows bypass the rail capture handler, one `destNoPlane` predicate,
  `railOpen` never survives a destination change). 7 new nav tests.

## 2.225.1 (2026-08-25)

- **Editor reviewer round: the light-mode blocker is dead.** The async mount
  could land in a container a re-render had already replaced (invisible
  editor, flat white); the mount now re-queries the live container and the
  wire hook re-attaches a surviving editor after any re-render. Meta reads
  "saved/unsaved" while editing (mock-07); SB's emphasis classes carry real
  weights so bold is bold when the marks hide. Proven: 56 distinct colors in
  the previously single-color region; both themes mount at ~530ms.

## 2.225.0 (2026-08-25)

- **Editing is native.** SilverBullet's editor core — forked at
  sankalpasawa/silverbullet (MIT, pinned 2.10.0, attribution kept) — now
  mounts directly in the panel as a vendored, hash-pinned bundle: live
  preview, real markdown behavior, our tokens, one origin. Saves flow
  through /api/fs/write with base-bytes conflict detection; autosave
  debounces and pauses on conflict. The SilverBullet iframes are GONE
  (edit mode and the folded Files screen) and the sidecar is no longer
  started by the panel. PLAN-25-EDITOR S1-S17.

## 2.224.8 — Shadow answers fast

Shadow boots in its own clean workdir (persona-pure, no repo governance overhead — turns drop from 40s+); the card shows waking/thinking states and guards in-flight sends.

## 2.224.7 — Shadow complete loop

The engine is mounted: delegate from chat (structured mission blocks), Start drives the target chat to done, rescue signals feed Now, takeover pauses, badge counts. Home controls act; chips generate from replies.

## 2.224.6 (2026-08-25)

- **Settings > Usage opens with the Account.** Which Claude account the panel
  runs on, before how much of it is used: signed-in name, email, plan (friendly
  name only on an exact match, raw organizationType · tier shown beside it),
  subscription + billing + since, organization + role, rate-limit tier, extra
  usage, account created, short IDs, data age. New `/api/account` reads
  `~/.claude.json` and the non-secret fields of the credential record — local
  only, allow-listed, tokens excluded by construction and pinned by test.
  Manifests re-synced (2.224.5 bumped the changelog only).

## 2.224.5 — Shadow interactive

The dot has a home corner and opens the card on click; the card mounts and sends (Enter + chips); Now's empty state starts a Shadow chat.

## 2.224.4 (2026-08-25)

- Vertical rhythm: content starts 22px under the search bar (was 40px+ of
  stacked dead space); crumb and tree tops tightened. Departments with no
  documents keep their row but recede (muted, regular weight).

## 2.224.3 — Shadow visible

The overlay boots on load and Focus lands on Shadow (first plane row, new default). Earlier builds served the code without calling it.

## 2.224.2 (2026-08-25)

- Theme header comment now states v3 (the atom-verify floor caught it still
  claiming v2); marker-versioned upgrade carries it to every space.

## 2.224.1 (2026-08-25)

- **Closeout sweep (founder: "complete this off").** Theme v3 scales the
  edit surface to the read view (13.5px, mock-07 restraint). Reading column
  widened to 680px against a 232px meta pane (mock ratio). Per-boot panel
  token now required on browser-origin mutations (dual-consulted) — served
  only inside the panel, agent/CLI lane untouched. Native daemon hygiene:
  five accumulated daemons reduced to one with an honest pidfile.

## 2.224.0 (2026-08-25)

- **S92 cutover: the Workspace is the org surface.** The flag defaults ON
  fleet-wide (explicit `false` is the rollback switch). Knowledge and Files
  fold into the Workspace — their rail rows leave, their ids redirect, their
  code stays one release per the deletion rule. Entering Org lands on the
  Workspace.

## 2.223.1 (2026-08-25)

- **Workspace parity loop closed: SIGN-OFF.** The round-3 reviewer confirmed
  the panel-native read state in pixels (3/3 rounds identical) and caught one
  last real bug on the way out: the Edit-to-count swap never fired on the
  search render path — one shared top-bar builder now serves both (the code
  itself landed in fd66681). Remaining minors filed as named follow-ups:
  SB edit-surface skinning toward mock-07, reading-column measure,
  records-section + charter-crumb captures.

## 2.223.0 — Shadow v1 (flag-gated, default OFF)

Shadow: a chief-of-staff layer behind `shadow.enabled` (default OFF — zero behavior change until enabled). SessionRuntime substrate, gated MCP tools + capability-token say chain, mission engine with floors and scheduler, needs-you feed on Now, overlay dot/pill/card, Focus > Shadow home. 473 py + full node suites green; off-state invariants enforced.
## 2.222.9 (2026-08-25)

- **Reading is the panel's own view.** A document opens into a rendered,
  themed read state — serif title, proportional body, escaped-first markdown
  (headings, lists, code, quotes, tables) — exactly the locked mock. The
  SilverBullet editor iframe now appears only behind Edit, and Done returns
  to the refreshed read view. Charter pages gain their breadcrumb; the Edit
  link yields to the result count while searching; tree rows ellipsize.

## 2.222.8 (2026-08-25)

- **Review-loop round (reviewer agent + codex + deepseek).** Search shows its
  in-flight state and cold search is cached (mtime-keyed content cache) — the
  4-6s silent pane read as broken. Doc column no longer clips at the FILING
  boundary (fixed-620px removed). Doc filing agrees with the tree (the
  relativizing join reached _latest_placement_for). Keyboard cursor mirrors
  the collapsed tree exactly (one shared predicate). Big charters cap at 14
  rows with an honest "N more". Stable per-workdir sidecar port — the SB
  client's index now survives restarts instead of rebuilding per boot.
  IPv6 Host parsing fixed in the origin guard.

## 2.222.7 (2026-08-25)

- **Tree indents actually render.** The shared `.ws button` reset (0,1,1)
  had silently zeroed the charter/doc indents since the screen shipped —
  the hierarchy existed in markup only. Row rules now outrank the reset;
  DOM-verified 20px/32px against the mock spec across 3 capture rounds.

## 2.222.6 (2026-08-25)

- **Editing is on by default.** A human editing their own workdir is normal
  software; SUTRA_UI_READ_ONLY=1 is the kiosk opt-out (SUTRA_UI_ALLOW_EDIT
  now a harmless no-op). New origin/host guard refuses cross-origin browser
  mutations on the loopback port — the declared threat model, dual-consulted.
- **The tree reads like the org.** Departments collapse to a row + count by
  default; only the active path expands; the department row is the toggle.
  Unfiled collapses too. Tighter type scale in the tree and search bar.

## 2.222.5 (2026-08-25)

- **Settings > Updates: honest desktop row in attach mode.** When the desktop
  shell is attached to a Sutra server it did not start (CLI or source checkout
  on the pinned port), the row now says desktop updates are unavailable and how
  to restore them, instead of echoing the backend's "not managed here /
  source checkout" — which was false for installed-app users. Backend reason
  reworded to stop asserting "source checkout" as the only cause.

## 2.222.4 (2026-08-25)

- **Workspace/Files: the SilverBullet pane now looks like the design.** Theme
  v2 space style (marker-versioned, v1 upgraded in place): SB's top chrome
  hidden, panel tokens in both light and dark, serif headings per the locked
  mock. Search results: middle-dot location separator, soft dividers, tinted
  match highlights. Desktop shell: panel theme now drives nativeTheme so the
  editor iframe follows the toggle (effective from the next DMG).

## 2.222.3 (2026-08-24)

- **Optimus actions work in attach mode + chat-first.** The desktop-updater
  token gate (403 on every action against a dev-attached backend) is replaced
  by a rebinding-safe local-only guard (host+origin). "Too many text boxes":
  teach form -> seeded "Teach in chat"; approve behind Switch on; "Chat about
  this" opens a briefed session. Typed route-code + PID-echo unchanged.
- **Workspace: opening the screen loads it.** openScreen()'s per-screen
  dispatch lost its workspace line in a worktree restore, so the click path
  rendered an empty shell. Line restored; the dispatch is now pinned by a
  workspace-suite test.

## 2.222.2 (2026-08-24)

- **Optimus speaks customer (P0).** "Optimus is awake/asleep", "Waiting on
  you", "What Optimus knows how to do", "Teach Optimus something new"; honest
  trigger phrasing; Done-checked run cards. Ids, pids and raw evidence stay one
  glance away; the typed route-code approve gate is unchanged (trust boundary).

## 2.222.1 (2026-08-24)

- **Workspace: the flag now reaches the panel.** load_settings() carries a
  sanitized flags dict, so the rail's Workspace row renders when the flag is
  on. API and rail now read the same truth; 3 contract tests pin it.

## 2.222.0 (2026-08-24)

- **Optimus (Focus tab): the daemon, visible.** Status + PID, decision queue
  (fallback/throwback asks), routes with department/charter chips, recent runs,
  ask box, and the route builder — two-step typed approve, PID-echo stop. The
  screen only requests; every mutation shells the sutra-daemon CLI gate.

## 2.221.0 — 2026-08-24
- Workspace (flag-gated, default off): one screen over the organisation — Department > Charter > Document tree, merged document+registry search, charter pages, Unfiled, SilverBullet editing; 14 specced states; perf-hardened (tree 7.6ms warm).

## 2.220.4 (2026-08-24)

**Releases come from the pipeline. The Settings groups collapse individually.**

RELEASE OWNERSHIP. `.github/workflows/release-dmg.yml` already built, signed,
notarized and published every DMG on a v* tag, and already said "do not also
upload them by hand" -- in a file only CI reads. That did not stop three
hand-built releases. Measured on v2.220.2: a hand-made release at 09:08 was
overwritten by CI at 09:26 and 09:28 with different checksums, so a quarter of
an hour of local notarization was thrown away and the published release carried
unpipelined assets for eighteen minutes.

So the note becomes a guard. make-dmg.sh now REFUSES to notarize unless
SUTRA_RELEASE_CI=1, which only the workflow sets. `--skip-notarize` is
untouched and remains the right way to build for local testing -- Gatekeeper
does not gate a locally built app, so nothing is lost. Removing the variable
from the workflow does not silently produce an unsigned release; it fails the
build, which is the correct direction for that mistake.

The `fork` remote is gone. Development and pushes go to sankalpasawa/sutra
only, which is also where the update channel already pointed
(DESKTOP_REPO/PLUGIN_REPO, since 2.118.3).

SETTINGS GROUPS COLLAPSE INDIVIDUALLY. Tools, Automation, System and
Preferences each have their own control; collapsing one leaves the others
alone. State is keyed "<dest>:<label>", so Tools under Settings is not the same
switch as a same-named group elsewhere, and the store holds only the groups
explicitly closed -- re-expanding removes the key rather than recording false.

It reuses the session-group idiom (.rgrph/.rgtog/.rgchev) rather than a second
one, so both collapsible surfaces in the shell behave identically, including
the reduced-motion guard.

The orphaned railSections slot was renamed planeSections, and its contents are
NOT migrated. Verified against the real store: it had accumulated "org",
"sessions", "change", "runtime" -- bare pre-v3.3 rail names that can never match
a dest:label key, so importing them plants permanent dead entries. Dropping an
untranslatable key loses nothing, because the section it named is gone.

## 2.220.3 (2026-08-24)

- **Chat rows read human.** "transcript unread · 1.2 MB" is now "not opened
  yet" — file sizes and the word "transcript" left the rows; "reading
  transcript…" is "opening…", "unreadable" is "can't be opened". The
  workspace label shows only when the list actually spans more than one
  workspace. Kept: turn counts, live/running/agents badges, deleted-on-disk.
  Row helpers lifted to module scope and pinned (test_panel.js 44a-d).

## 2.220.2 (2026-08-24)

**Every connector type gets its own tile.**

Founder direction, non-negotiable. 2.220.0 rendered all four Claude-held
connections inside a single "Connected in Claude" card, which made Gmail, Google
Drive, Slack and Atlassian Rovo read as sub-items of a product that does not
exist. They are four separate connections and they now render as four tiles,
sitting beside GitHub's -- five connectors, five tiles, each with its own glyph,
its own membership state, its own account line, its own timestamp and its own
controls.

The probe is still ONE CLI run for all of them, because `claude mcp list`
returns every connector in a single invocation. So Re-check on any tile
refreshes every Claude connection. The button's tooltip says exactly that rather
than letting the per-tile placement imply it only refreshes its own -- the whole
point of this surface is not implying things it cannot support.

A tile whose connector reported needs-auth, probe-failed or not-configured
carries the warn border; healthy ones do not. Availability is per tile too: when
the check did not succeed, EVERY tile says so, rather than one shared banner
above tiles that would otherwise sit there asserting stale state.

Four tests, each mutation-checked: collapsing back to one tile, sharing a single
control set across tiles, and asserting absence while the check was unavailable
all fail the suite. One older test was replaced rather than repaired -- it
matched the literal string "Status unknown", which moved into a per-tile
subtitle; the replacement asserts the property (an unavailable check asserts
neither presence nor absence, quotes no observation, and still signals unknown),
which is stronger and survives the next copy change.

## 2.220.1 (2026-08-24)

- **Six vertical panes.** The session surface's pane cap rises from 2 to 6
  (founder: "the panes of the chats: 1, 2, 3, 4, 5, 6"). One helper, one
  rule: all three open paths share pushPane() — FIFO eviction of the oldest,
  never a duplicate. The pane row already scrolls horizontally with a 380px
  floor per pane, so six never crush. Pinned in test_panel.js 43a-c.

## 2.220.0 (2026-08-24)

**Slack stops being a connector Sutra owns. It is observed through Claude, like
Gmail and Google Drive.**

Founder direction: "let's not use app. We will use claude's credentials here."
Sutra no longer runs a Slack OAuth app and holds no Slack token.

THE CATALOGUE GENERALISED. mediated_connectors was hardcoded to two Google
hosts. It now takes a catalogue, and two things follow.

Slack has NO known MCP host. It has never been connected in Claude on this
machine, so `claude mcp list` has never reported its URL and there is nothing
to look up. Rather than guess -- a wrong host renders "not listed" forever,
confidently and wrongly -- the entry matches on the connector's display name
until a real row teaches us the host, which it then keeps. The collision suffix
the CLI appends (" (2)") is stripped before matching, and a name match never
overrides a host.

Anything Claude reports that Sutra has no entry for is now surfaced instead of
dropped. The operator has an Atlassian Rovo connector; the old catalogue knew
only Google and silently ignored it, which tells someone a connector they can
see in Claude does not exist.

SLACK RETIRED IN PLACE, NOT DELETED. Removing "slack" from the registry was
verified by execution to be the wrong move: nothing raises, but every
/api/connectors/slack/... route -- including DELETE -- starts returning 404.
That does not remove an upgrader's Slack tokens from the Keychain; it removes
their only way to remove them. So the spec stays registered with exactly one
capability left: destroy.

The second attempt raised from build_strategy. That 500s the entire
/api/connectors/providers endpoint, because build_service() constructs the
strategy eagerly -- a retired Slack took GitHub's tile down with it. The
shipped form is a RetiredStrategy that BUILDS and whose actions refuse.
can_resume() answers False rather than raising: it is a question, not an
action, and raising turned a render into a 500.

And the safety claim that "refresh() raises, so no credential can be minted"
was false. credential_for only reaches refresh() on the EXPIRED branch, so a
credential that had not expired yet would still be handed out and used. The
gate is now at the top of credential_for and is provider-agnostic, so the next
retirement gets it for free.

A retired provider's tile is omitted once nothing is stored, and KEPT while a
connector row still exists -- because that row's tokens can only be removed
through that provider's own DELETE route.

AN UNREADABLE ROW IS IGNORANCE, NOT ABSENCE. parse() set `saw` from the
`claude.ai ` line prefix but dropped rows whose shape it could not read, so one
CLI format change would stamp "not listed" on every other connector -- a parser
bug wearing the appearance of a fact. Unreadable rows are now counted, and a
single one blocks every absence claim in that snapshot.

The label is also scoped to the evidence: "Not listed by the Claude CLI", not
"Not added in Claude". Sutra sees what the CLI lists; that is not the same as
what the account holds.

## 2.119.5 (2026-08-24)

- **Subtitle round 3: free-form ritual trimmed.** parseGov lifts known blocks;
  pasted governance cards also open with CAPS-KEY headings ("CHARTER
  PURPOSE:") and metric parentheses. Leading lines of that shape are skipped
  (max 8, prose must remain; a lone "TODO: x" prompt keeps its text). L1 12j.

## 2.119.4 (2026-08-24)

- **The rail says Help — and Help opens directly.** The destination row still
  said Team Sutra (2.118.4 renamed the screen, 2.119.1 the selection bubble);
  now the rail matches, and its one-screen plane is gone: clicking Help lands
  on the page full-width. A remembered pick can no longer reroute it.

## 2.119.3 (2026-08-24)

- **The subtitle is the ask, never the ritual.** A first prompt that opens with
  governance blocks (PLACEMENT/INPUT/header) now has them lifted before the
  45-word cap, so the header's subtitle reads what the chat is about. An
  all-governance prompt falls back to the title. Pinned at L1 (12i) and L2 (42e).

## 2.119.2 (2026-08-24)

**Chat header round 2 + transcript noise removed (founder feedback).**

The session-pane header is now ONE bold title line + ONE faint subtitle line
(the 45-word summary), each single-line ellipsized -- never a wrapped clamp
whose tail is unreachable. Hovering the header shows the full title and
subtitle; the accessible name carries both. The header sits on the chat
column's vertical plane, and the department appears beside the live dot --
the latest FILED turn's leaf, honestly labelled "latest filed", absent when
nothing was ever filed. The per-turn "turn N · from transcript" pill and the
"Read from ~/.claude/projects" note are gone (the orphan warning stays), as
is the pane's "transcript" tag (fork stays). Pinned in test_panel.js 38a-d,
35j, 42a-d and two reworked lane checks.
- **The selection button says Help.** Selecting text used to offer "Ask Sutra"
  while the page it opens is called Help. The button, the chat's own title and
  the empty-state instruction now all say Help. Screen readers still hear the
  full sentence, since they reach the button without the surrounding context.

## 2.119.1 (2026-08-24)

- **The selection button says Help.** Selecting text used to offer "Ask Sutra"
  while the page it opens is called Help. The button, the chat's own title and
  the empty-state instruction now all say Help. Screen readers still hear the
  full sentence, since they reach the button without the surrounding context.

## 2.119.0 (2026-08-24)

- **One minimize, both lanes.** The sidebar toggle now collapses the rail AND
  the plane into a 46px strip — before, it left a broken half-grid where the
  detail crammed into a 240px track and screens overlapped.
- **Act as is functional.** Switching to CEO of Sutra scopes Departments,
  Charters and Placements to the Sutra subtree; Asawa restores the whole tree.

## 2.118.4 (2026-08-24)

- **Teamsutra is now Help.** The rail entry, the chat's source label and the
  in-app assistant say Help — the name describes what the page is for instead
  of what built it. Nothing moved underneath: the task store, the API and the
  MCP tool keep their names, so every filed task stays exactly where it was.

## 2.118.3 (2026-08-24)

**The update channel is founder-owned: sankalpasawa/sutra is the primary repo.**

`DESKTOP_REPO` now defaults to `sankalpasawa/sutra` -- the repo where releases
are built, signed and notarized. (`PLUGIN_REPO` already pointed there.) The
previous default, `tchandrakar/sutra`, becomes a one-time migration bridge: it
publishes this release once, and must never again publish a higher desktop
release, or users still on the old feed would be trapped on it (codex consult).
Pinned four ways in `test_update_channel.py`: the default, the plugin channel,
the env override (`SUTRA_UI_DESKTOP_REPO` still wins for dev/QA), and the
actual URL `_latest_desktop()` requests.

## 2.118.2 (2026-08-24)

Hotfix for the v3.3 shell: entering Focus or Team Sutra from the rail now
loads Balance/Teamsutra (shared openScreen path), and the terminal width
clamp reserves the second plane plus a 320px detail floor — it can no longer
cover the whole window. Three regression tests added.

## 2.118.1 (2026-08-24)

**Governance chips on transcript turns — the fix for "input routing is getting missed".**

Every real session is read from `~/.claude/projects`, so every real turn is a
transcript turn -- and the transcript branch of `turnBlock` never rendered the
governance chip while `gvBody` stripped the same content from the body. Net
effect: Input Routing, Depth, FLOW, BLUEPRINT and traces were captured nowhere
(found live on the installed 2.117.2, 2026-08-24). Now a transcript turn whose
text carries governance renders the chip, gated on an actual capture
(`gvHasCapture`: sections, verb or risk -- depth deliberately excluded, its
regex matches explanatory prose), keyed by a real `turnUid` so it toggles, and
labelled **terminal** instead of "unresolved": a terminal turn's missing
placement is a fact, not a classification failure. Prose-only transcript turns
stay chipless. Pinned at L1 (`test_governance.js` 15a-d), L2 (`test_panel.js`
41a-f) and L3 (two new lane-1 interrogations in `qa-shell/shell-check.mjs`);
codex consult converged on the gate and the uid anchor.

## 2.118.0 (2026-08-24)

**The v3.3 shell: six destinations, a second plane, an identity footer, one accent colour.**

The Home|Code tabs retire: one rail (Now placeholder, Focus with Balance, Chats,
Org, Team Sutra, Settings) with a fixed second plane listing the existing
screens — all 20 stay reachable (enforced by test_nav.js's coverage matrix).
The footer states the acting role; its menu is Act as + Switch theme + an
accent colour with a build-time 4.5:1 contrast floor. Stored Code-tab layouts
migrate to Chats.

## 2.117.2 (2026-08-23)

**The chat surface, redesigned and verified end-to-end in the shipped app.**

Every turn's governance is now CAPTURED, never leaked: the H-Sutra header,
Input Routing, Depth, FLOW (including the drawn `+-- FLOW --+` boxes),
BLUEPRINT, Build-Layer, Placement, Triage, the "Governance state" line and the
Output Trace -- in every form the plugin emits them -- lift out of the reply
into the turn's governance chip as a verbatim audit trail. The reply body is
the reply alone. The capture rules were checked against 5,657 real assistant
turns (0 prose lost) after an adversarial review produced 36 findings, each
pinned as a test with its reproduction.

A fan-out is visible: one row per subagent inside the turn (type, description,
elapsed, state), reusing the tool-row component, with a drill-down into the
subagent fold that already ships. The thinking loader opens into the turn's
step log, and says "nothing has run yet" instead of doing nothing.

The chat pane's chrome matches the founder's design: a minimal header -- what
the chat is about in at most 45 words, a live dot, the × close -- a left-edge
grip to fold the pane, a composer that opens with a single ⋯ menu carrying
Folder (with branch + working-tree state), Pull requests, Create PR,
Permissions, Model, Usage, Turn options, Routing, Fold and Close. The repo bar
above the composer and the ≡ control beside the send arrow are gone; the
message bar carries no placeholder. Routing is an indented department tree
with turn badges, not an org chart.

Fixed along the way: keyboard focus was lost on every streaming patch;
clicking an agent opened nothing in a live pane; a roster row rendered in
the browser's default black; the governance chip had no focus ring; the
subagent fold spilled into a collapsed pane.

A publish standard now exists (`sutra-ui/PUBLISH-CHECK.md`): two lanes --
state interrogation of the running app over CDP, then screenshots -- plus a
design-QA product extracted from DayFlow's in-app tester. Since builds are
bundled, the shell lane can run the real app against the repo backend
(`QA_BACKEND=repo`) without a rebuild.

**Two hardcoded defaults replaced with what Claude already knows.**

The rail footer rendered a literal `TC` -- a developer's own initials, shipped
to every operator. It now comes from the Claude account signed in on this
machine, via a new `claude_account` field on `/api/settings`.

One letter, not two: the display name here is "Tishant", so the initials are
"T". Padding a one-word name to two characters means inventing a letter from
the middle of a word, which reads as a typo. When Claude has no account on the
machine -- fresh install, signed out -- the chip renders a neutral dot rather
than a plausible-looking guess at who the operator is.

The agent's default working directory was `~/sutra-ui-workspace`, a folder
nothing else creates and nobody works in. It now falls back to the directory
the operator most recently worked in with Claude, read from the newest session
transcript's own `cwd` field rather than by decoding the projects directory
name (that encoding is lossy -- every path separator becomes the same character
as a literal hyphen in a folder name).

Precedence is unchanged where it matters: **stored > SUTRA_UI_WORKDIR > Claude's
recent > the old default**. This only ever supplies a DEFAULT, so a workdir the
operator has set is never overridden, and `workdir_source` in the settings
payload says which rule produced the answer.

The path is filtered through `workdir_allowed()` before it is offered. That
value becomes the spawned agent's cwd, so honouring a path outside the
permitted root because another program's config pointed there would be a real
escalation, not a convenience.

New `claude_local.py` holds both readers. Same rules as `mediated_connectors.py`
and for the same reason: read-only, config only -- never credential material --
and absence degrades to the documented default instead of raising, because
neither a page header nor a settings default is worth failing a page load over.

17 tests, mutation-checked: a stored workdir that stops winning, a dropped
`workdir_allowed` filter, and initials padded to two characters each fail.

## 2.117.1 (2026-08-22)

**Google connector: report what Claude knows, and say plainly what it does not.**

Gmail and Google Drive are connected inside Claude, not inside Sutra. Sutra now
shows them, as a new and deliberately weaker class of tile -- a MEDIATED
connector: one Sutra observes and cannot act on. See ADR-035.

Google is NOT registered as a connector provider, because the data model would
force it to lie: Credential rejects an empty access_token, the OAuth strategy
column is CHECK-constrained to the three strategies Sutra implements, and
provider_account_id is NOT NULL. There is no token, no strategy and no account
id to put in them. The module sits beside providers.py and imports nothing from
connectors.*, so it cannot reach the credential store even by accident.

Two kinds of fact, rendered differently, because only one of them is stable:

  - MEMBERSHIP is durable. "This Claude account has a Gmail connector" comes
    from the account's connector list, and is rendered as state.
  - The STATUS STRING is a five-second probe. The same unchanged Google Drive
    connector was observed reporting four different things within one hour --
    "Connected - tools fetch failed", "Connected", "Needs authentication", and
    back again. It is rendered as a quoted observation attributed to the check
    that produced it, never as a claim about the connector.

**The connected Google account is not shown, because it is not knowable.** The
payload Claude fetches carries no account, email or subject; no local store
records the binding; and neither Google MCP server exposes a whoami tool or
requests an identity scope, so even a fully credentialed caller could not ask.
The tile says exactly that. The tempting wrong answer was one lookup away and
would have looked right on most machines: ~/.claude.json holds the CLAUDE
account email, usually an @gmail.com address, and Claude injects it into every
session as plain text. Under a "Google account" label it would be wrong for
every operator whose Claude login differs from their Google connection. A test
asserts it appears neither in the payload nor in the rendered tile.

Absence is only asserted with proof of presence. Offline, `claude mcp list`
prints "No MCP servers configured." and exits 0 -- identical to being signed out
and to genuinely having none. "Not added in Claude" is therefore emitted only
when a claude.ai row was actually parsed; every other path renders "Status
unknown".

Checking is manual, capped at one real run per 60s and serialised by a lock,
because it is neither free nor inert: it runs the Claude CLI, which opens a live
connection to every one of the operator's connectors and rewrites Claude's own
cache. Opening the screen reads cache only. The tile discloses this.

The child process is contained: fixed argv, stdin closed, an explicit cwd (never
inherited -- the CLI enumerates .mcp.json from the working directory, so running
it inside a cloned repo could execute that repo's stdio command), and an
environment ALLOWLIST. A denylist was rejected: the backend's environment
carries SUTRA_DESKTOP_TOKEN, which authorises replacing /Applications/Sutra.app,
and `claude` plus every process it spawns would have inherited it.

## 2.117.0 (2026-08-22)

Rolls up the streaming, update-banner and connector-scoping work onto the
2.116.x line (Teamsutra + Files v1.1, documented below).

**Streaming text now flows instead of arriving in lumps.**

Two defects, both in how a reply is painted while it streams.

The reply was re-rendered from scratch on every frame: the whole `<div>` had its
`innerHTML` replaced, so every DOM node the operator might be interacting with
was destroyed and rebuilt ~30 times a second. Selecting a sentence in a reply
that was still being written was therefore impossible -- the selection was wiped
by the next frame. The rendered output is now split at the last settled
paragraph boundary; the settled prefix keeps its DOM identity untouched across
frames and only the live tail is re-rendered. The split is adopted only when
`html(prefix) + html(tail)` is byte-identical to `html(whole)`, so a clever
splitter can never change what is displayed -- if the check fails it falls back
to a whole render. Per-frame cost drops from O(reply) to O(paragraph).

The character drain that decouples display cadence from network cadence had no
upper bound on its per-frame step. The step was purely proportional to backlog,
so a long reply arriving in few chunks -- or a window returning to the
foreground after `requestAnimationFrame` had been paused -- painted hundreds of
characters in a single frame, which is the exact lump the drain exists to
remove. The step is now capped. Measured on a real 4850-character reply in the
installed app: the network delivered 38 chunks averaging 127 characters (peak
182), while the display advanced over 619 frames averaging 7.8 characters
(peak 26, the cap). Before the cap, display cadence tracked arrival exactly.

Also: a partial markdown table row is withheld until its line completes, so a
header no longer renders as a paragraph and then re-parses into a bordered
table one frame later; the caret sits inside the last block rather than after
it, and stops blinking only when the stream stalls; and both behaviours are
disabled under `prefers-reduced-motion`.

**"Not now" on the update banner now actually dismisses it.** Deferring set a
flag and re-rendered into a branch with no buttons, so the countdown became a
permanent notice until the app quit. Dismissal is keyed to the staged version,
so waving away one build does not silence the next; a failed or already-armed
install always shows.

**Connector lookups are scoped by provider, not just operator.** A connector
belonging to one provider could be read, validated and DISCONNECTED through
another provider's path; disconnecting a Slack connector through the GitHub
service left the Slack user token alive in the keychain after reporting the
connection gone. `get()` now scopes by provider at every service call site.
Also: the pagination cursor is validated before the not-installed early return,
and the loopback OAuth handler signals completion before writing its response
(fixes an intermittent AuthorizationPending race).

Housekeeping: a byte-identical duplicate of the Teamsutra board CSS block was
collapsed and given the section banner every other block already had.

## 2.116.1 — 2026-08-21
- Files: folder tree via vendored treeview plug (MIT, hash-pinned, only when editing is on); Files moves beside Knowledge; Knowledge results open their document in Files; hardened workspace writes (no clobber, no symlink escape, never wedges startup).

## 2.116.0 — 2026-08-21

- **Teamsutra reads like a person wrote it.** Each task is now a status in
  words, what YOU flagged (the text you highlighted or your own message, plus
  the screen), what SUTRA did, and one button. "Details" tells the same story
  in full — when, where, a timeline, and the change as before/after lines —
  so ids, status codes and raw errors never sit on the face of a card. An
  error shows only while it is the current state: an open pull request hides
  the apply error that preceded it. New tasks keep your own words
  (`source.ask`); existing tasks stay valid.
- Repairs 2.115.1, which shipped the new board's script without its styles
  and with a stale test export that made `test_panel.js` throw on load.

## 2.115.1 — 2026-08-21
- sutra-ui: Files screen — SilverBullet (MIT) sidecar, Sutra-skinned; edit follows SUTRA_UI_ALLOW_EDIT gate; pinned 2.10.0 + sha256, lazy start, dies with backend.

## 2.115.0 (2026-08-21)

**Slack works end to end.** First release where a Slack account can be
connected, disconnected and reconnected from the app.

Two defects, both found by using the installed app rather than by the suite:

- **A reconnected account was ACTIVE and invisible at the same time.**
  Disconnect soft-deletes so audit rows stay resolvable and a reconnect reuses
  the same connector id. Nothing cleared `disconnected_at` on the way back, and
  every listing filters on it being NULL -- so a successful reconnect showed
  nothing, while the row claimed it was connected. The user has no way to tell
  which of the two the system believes.
- **`validate` called GitHub's client method on a Slack client.** Identity
  resolution was moved onto the strategy for the connect path and this second
  caller was missed, so validating a Slack connector raised AttributeError.

Three tests now check the CLASS rather than those two instances: the service
may contain no provider-specific client call, must resolve identity through the
strategy, and may not name a provider except through its own config.

Also in this release, from 2.113.x:

- Slack connector: loopback redirect, bot + user tokens in separate credential
  slots, identity keyed `team_id:user_id`, token rotation honoured.
- Connectors screen is a provider tile view -- one tile per provider whether
  connected or not, each stating its auth mode, whether it can connect on this
  machine, and its caveat. Slack's says plainly that its flow is weaker than
  GitHub's.
- A dead OAuth transaction is retired instead of resurrected. An idempotent
  begin_connect kept handing back a transaction whose in-process listener died
  with a previous app process, making Connect permanently unusable.
- Tiles align, with actions pinned to the bottom edge.
- Connector errors render as a sentence and a code, not a raw JSON body.

201 connector + 152 panel + 51 governance + 12 UI wiring tests green.

## 2.113.3 (2026-08-21)

**Connecting Slack was permanently impossible after an app restart.**

Two decisions collided. `begin_connect` is idempotent -- an operator with an
open transaction gets that one back rather than opening a second, so a
double-clicked Connect does not strand a listener. And a redirect flow's
loopback listener lives IN-PROCESS, because a listener that outlived the app
would be a port held open by nothing.

Together: restart the app mid-flow and the transaction row survives while its
listener does not. Every subsequent Connect returned that same corpse, and
polling it answered *"restart the connection"* -- advice the UI had no way to
follow, because restarting produced the same dead transaction again.

Strategies now declare `can_resume()`. Device flow always can: the device_code
lives at the provider. A loopback flow can only while it still holds the
listener. A transaction nobody can finish is retired as `LISTENER_LOST` and a
fresh one opened.

Two tests, one per direction: a dead transaction must not be handed back, and a
live one must still be reused.

## 2.113.2 (2026-08-21)

- **Tiles align again.** 2.113.1 stopped tiles stretching, to kill the dead
  space a short tile showed -- which fixed the gap and left the row ragged.
  Tiles now stretch AND pin their action to the bottom edge, so the slack goes
  between the content and the button instead of after it. Verified at 2, 3 and
  4 columns: tops, bottoms and action buttons all on one line.
- **Connector errors read as sentences.** A failure rendered the whole
  structured body as raw JSON on screen. The panel now shows the message, a
  hint keyed to the provider's own error code, and the code itself -- so
  `bad_client_secret` says which field to copy and where it lives.

## 2.113.1 (2026-08-21)

**Three layout defects, one of them a regression this codebase caused
elsewhere.** All measured in a browser at the widths the panel actually uses.

- **A connector tile clipped its own Manage button.** At a 287px tile -- two
  columns, a normal width for this pane -- the account row wanted 283px in a
  259px box and the button overhung the tile by 22px with no way to reach it.
  The row now wraps and the account name truncates.
- **Tiles stretched to the tallest.** Grid's default `stretch` gave a tile with
  85px of content a 180px box. Now `align-items: start`.
- **`a.btn` carried a global `margin-top`** added for the connectors screen. It
  pushed every `<a class="btn">` 7px below any adjacent `<button class="btn">`
  panel-wide -- visibly misaligning "Release notes" against "Re-check" on the
  Updates screen. The margin is now scoped; the `inline-block` half of that
  rule, which is genuinely global, stays.
- **The device-code card overflowed.** Its button label was the entire URL
  including scheme, rendering 221px wide; with Cancel it needed 280px in a
  303px pane. The label is now "Open in browser" and the URL is shown as
  selectable text, which is also what a person wants to read or copy.

**Two new tests** cover the blast radius rather than these four instances: no
global margin on `a.btn`, and every selector the connectors CSS adds must be
scoped to a connector container. The second one immediately caught an unscoped
`.pglyph` that had shipped in 2.113.0.

## 2.113.0 (2026-08-21)

**Slack connector, and the Connectors screen becomes a provider tile view.**

- **Slack.** Browser redirect to a loopback port, because Slack offers no
  device flow. One authorization yields a **bot token and a user token**, which
  live in separate credential slots -- the bot posts (so agent actions are
  attributable to Sutra) and the user token reads and searches (a bot only ever
  sees conversations it was added to). Identity is keyed `team_id:user_id`,
  because a Slack user id is only unique within a workspace.
- **Tile view.** One tile per provider, connected or not. A provider with no
  connector still needs somewhere to live, and there is no connector row to
  render it from -- so the tiles come from a provider catalogue rather than the
  connector list. Each tile states its auth mode, whether it can connect at all
  on this machine, and any caveat.
- **Slack's tile says the flow is weaker than GitHub's**, in the tile, in
  words. Slack has no PKCE, so `state` is the only value binding the returned
  code to our request. A caveat nobody reads is not a caveat.
- **Provider registry**: adding a provider is a row plus a package. The service,
  the API and the screen are provider-agnostic.

Fixes found while building this:

- `list_connectors` did not filter by provider, so **every provider's service
  returned every connector** -- a GitHub connection rendered as a connected
  Slack account.
- A hostile probe to the loopback port **consumed the listener**, stranding the
  user's real callback. Probes are now refused without ending the wait.
- The tile endpoint collided with `org_api`'s `/api/providers` (AI CLI
  providers) and was silently shadowed, because that router registers first.

## 2.112.5 (2026-08-21)

**Two layout defects on the Connectors screen, both measured in a browser.**

- **"Open GitHub installations" overlapped the text around it.** An
  `<a class="btn">` computes `display: inline`, where padding does not affect
  line height, so the padded 27px box painted over its neighbouring lines. The
  panel's buttons are all `<button>`, so the rule never needed an explicit
  display until a link wore the same class. Anchors carrying `.btn` are now
  `inline-block` with a top margin. Verified: 0 collisions with surrounding
  text, down from an overlapping box in a 46.6px note rendering 67px tall.
- **The activity table was clipped, losing its last column.** It wanted 520px
  in a 407px pane with `overflow-x: visible`, so 113px including the `Resource`
  header was simply cut off. Tables now scroll inside their own container.
  A narrow pane is normal; silently dropping a column is not.

## 2.112.4 (2026-08-21)

**Every button on the Connectors screen now works.** They did nothing at all in
2.112.0-2.112.3.

The click handlers were added inside the `.rail` listener, which only sees
clicks inside `.rail`; every control on the screen lives in `#scBody`. So the
screen rendered correctly and no button responded -- rendering and event
handling are separate paths, and only one of them was wrong, which is why it
looked right in a screenshot.

Handlers now live in `12-connectors.js` as a document-level delegate scoped to
`#scBody`. Document-level because `#scBody` is rebuilt by `render()` on every
pass, so a listener bound to it would be discarded with the element.

**New suite: `test_connectors_ui.js`, 10 tests.** `test_panel.js` could not
catch this -- it extracts the inline `<script>` from `panel.html`, and this
screen is an external file, so 152 tests passed while every button was dead.
The load-bearing check is the general one: every `data-conn*` control the
markup emits must have a handler that reads it, and every handler must
correspond to a control that exists.

## 2.112.3 (2026-08-21)

**An empty installation set no longer defeats the cache.**

Measured on the installed app: every call to the connectors detail cost a live
GitHub round-trip, ~0.85s, on a connector that is authorized but not installed.
The sync condition was `if refresh or not installations` -- and for a connector
with no installations that is true on *every* request, so the 15-minute cache
was bypassed exactly when there was nothing to fetch.

A freshness marker now records that GitHub was asked and what it said,
including when the answer was none. "We have not asked" and "we asked and there
are none" look identical in an empty list and have very different costs.

Found by hammering the endpoints 60-deep after the 2.112.2 thread fix; one
request timed out behind the queue, which is what surfaced the per-call
round-trip underneath.

## 2.112.2 (2026-08-21)

**Fixes the Connectors screen returning 500. Root cause, not a workaround.**

`sqlite3.connect()` defaults to `check_same_thread=True`, so a connection binds
to the thread that created it. The panel serves its connector endpoints as
synchronous `def` handlers -- deliberately, so a blocking GitHub call cannot
stall the event loop -- and FastAPI runs those in a **threadpool**. One shared
connection therefore worked for the first request and raised
`ProgrammingError` as soon as the pool routed a later one to a different
worker:

    /api/connectors -> 200    first request, thread A
    /api/connectors -> 500    later request, thread B

It read as transient because restarting put a fresh connection on whichever
thread asked first, and it never appeared in the 164 tests or the CLI because
both are single-threaded.

- `Database` now holds **one connection per thread**. WAL lets independent
  connections read and write concurrently, so this is the right shape here
  rather than a global lock -- a lock would also have to cover cursor
  iteration, which several callers do lazily.
- `busy_timeout = 5000`, so two threads writing at once wait briefly instead of
  surfacing an immediate "database is locked".
- In-memory databases keep a single shared connection, because a memory
  database lives *inside* its connection and per-thread handles would give each
  thread its own empty one.
- **4 regression tests** that fail against the old code: read from another
  thread, write visible across threads, four concurrent workers, and the
  end-to-end shape -- build the service on one thread, call it from another.

The 2.112.1 diagnosability work below stands: it is what turns the *next*
unexpected failure into a message instead of a silent 500.

## 2.112.1 (2026-08-21)

**Connector panel errors are diagnosable, and the backend recovers on its own.**

The Connectors screen showed `/api/connectors -> 500` with no way to find out
why. Restarting the app cleared it and the root cause was never reproduced --
which is the point: two defects made a transient fault permanent and invisible.

- **Every connector endpoint returns a structured error.** They previously
  caught only `ConnectorError`; anything else became a bare 500. Electron
  buffers the backend's stderr in memory and surfaces it only if the process
  *exits*, so the reason existed nowhere a person could reach. Unexpected
  exceptions are now logged to `~/.sutra/panel-errors.log` and returned with a
  code, a message and that path.
- **`service()` rebuilds a dead handle.** It cached a module global holding a
  live SQLite connection for the life of the process, so a connection that went
  bad could never recover and the only cure was quitting the app. A failed
  construction is no longer cached either, so the next request retries instead
  of inheriting a permanent `None`.
- The screen distinguishes "the service did not answer" from "the service
  answered and told us what went wrong", and offers Retry.

## 2.112.0 (2026-08-20)

**Connectors screen + P3 permission layer.** The first user-facing half of the
connector rewrite: the panel gets a Connectors surface, and permission
decisions are now resolved from real settings files on disk.

- **P3 `permission_service.py`** — resolves the five settings sources from
  actual paths (managed / session / local / project / user), derives the
  working set from the connector's installations so a read outside the
  connector's scope prompts, persists "don't ask again" to
  `settings.local.json` (local, not project: a rule one operator accepted in a
  modal is not team policy), and exposes the capability read model. Malformed
  settings fail CLOSED -- an unreadable policy file must never read as "no
  policy", which is the widest state there is.
- **11 panel endpoints** under `/api/connectors`. Synchronous `def`, not
  `async def`: the GitHub client is blocking stdlib urllib, so FastAPI runs
  these in a threadpool and a slow GitHub call cannot freeze the panel.
- **Connectors screen** (`12-connectors.js`) — the External World block's
  operator projection per ADR-023. Connect via device flow with the code shown
  for transcription, repositories with per-repo capabilities, organizations
  separating membership from access, the live permission rule table in
  evaluation order, and the hash-chained audit trail. An in-flight device flow
  is labelled EPHEMERAL rather than rendered as settled state.
- "Authorized but not installed" and "installed but no repositories selected"
  render as two different states with two different fixes, because they are.
- 164 tests. 152 panel tests still green, including 21i, the grid guard that
  caught the last CSS regression.

## 2.111.0 (2026-08-20)

**Connector platform rewrite — phases P1 and P2, plus the permission engine.**
Replaces the layer removed in 96edce8. Nothing here is reachable from the
desktop app yet: the module ships as a library and a CLI, and the sutra-ui
wiring is later work. The version bump records that the code landed, not that
a user-facing feature did.

- **ADR-034 — connector token ownership.** The Connector Service is the only
  confidential client; the desktop renderer never holds a GitHub credential.
  Grounded in four verified GitHub facts, three of which contradict widely
  repeated older guidance: PKCE is now supported but does NOT relax the
  `client_secret` requirement on the web-flow code exchange, so a desktop
  binary cannot redeem a code; the device flow needs no secret; and device-flow
  refresh needs no secret either, which is what makes a secret-less local
  client viable with a full 8h/6-month lifecycle rather than a degraded one.
- **GitHub App, not OAuth App.** Per-repository, per-resource permissions are
  the only honest basis for "read-only on repo X". `administration` is not
  requested, so repository deletion is unreachable rather than merely denied.
- **Permission engine** — a faithful port of Claude Code's model: `Tool(specifier)`
  rules, deny -> ask -> allow with first-match-wins and no specificity reordering,
  six modes, a five-source settings hierarchy with managed settings undeniable,
  and hooks that can narrow but never widen.
- **P1 lifecycle** — schema and migrations, OAuth transaction FSM with
  database-enforced single-use redemption, device-flow strategy, macOS Keychain
  credential store via Security.framework (not the `security` CLI, which puts
  secrets in argv), connector lifecycle, reauthorization, disconnect.
- **P2 discovery** — installations, repositories and organizations through the
  GitHub App endpoints, Link-header pagination, HMAC-signed opaque cursors
  validated four ways before dereference, uninstall detection.
- 138 tests, stdlib only. No new runtime dependencies.
- Design pack: `marketplace/plugin/connectors/design/`.

## 2.110.2

- **The thinking log answers every click.** Opened with zero tool runs it
  says "nothing has run yet in this turn" — an open log never renders as
  nothing, which read as a dead button.
- **The lone streaming caret is gone.** The caret now waits for the first
  visible text in BOTH render paths (settled and per-token patch), which
  share one body builder.
- **Governance text no longer leaks into replies.** Unfenced INPUT:/TYPE:/
  ROUTE: runs are stripped like their fenced forms; a lone key-looking line
  inside prose survives.
- **Design-system fixes from the new design-qa sweep**: roster buttons paint
  token ink (not UA black), the governance chip has a visible focus ring,
  and the activity pulses honor prefers-reduced-motion.
- **New verification lanes in-repo**: `qa-shell/` (state + pixel checks vs
  the RUNNING app) and `qa/` (design-qa product sweep), with the four-level
  test-authoring standard in `PUBLISH-CHECK.md`.

## 2.107.3

- **Apply's transport commit passes the repo's pre-commit gate** with the
  gate's own recorded-reason channel — verification for a machine apply is
  the PR's CI plus your merge, and the smoke PR (#119) proves the full path.
- **Store writes can no longer tear under concurrency.** `_write_json`'s tmp
  file is now unique per writer; the fixed name let parallel same-record
  writes interleave and promote torn JSON (a 1-in-6 test flake, now 8/8).

## 2.107.2

- **Apply works on submodule checkouts.** The default target repo is a
  submodule, where `.git` is a file — 2.107.1 refused it as "not a git
  repo". Caught by the live smoke before any install.

## 2.107.1

- **Apply understands the worker's own diffs.** The patch-policy gate now
  accepts bare `---`/`+++` unified diffs (what the worker actually emits) —
  2.107.0's gate only knew `diff --git` headers and would have refused every
  real task. Both forms are policed identically.

## 2.107.0

- **One-click Apply.** A reviewed Teamsutra task now has an Apply button:
  the diff is policed (no CI files, no binaries), applied on an isolated
  `teamsutra/*` branch, and opened as a GitHub PR you merge yourself.
  Failures land on the card in words and stay re-clickable. Never touches
  main, never auto-merges.

## 2.106.2

- **The draft shows what you highlighted again.** Ask Sutra's pre-filled
  message carries your selection as a quote under the question — same as the
  original behavior, still fully editable, still sent only when you press
  Enter.

## 2.106.1

- **Ask Sutra no longer sends the first message for you.** The chat opens with
  "What is this about?" sitting in the composer as an editable draft — change
  it or keep it, and press Enter yourself. Nothing runs until you do.

## 2.106.0

- **Teamsutra: the task loop closes.** The Ask Sutra chat can file a bug as a
  draft task; you queue it; the hourly worker (read-only — plan mode, no write
  tools) picks it up oldest-first and returns a unified diff; you read the exact
  change on the new Teamsutra board and apply it yourself (copy the diff to
  `git apply`, or hand it to a Claude session) — a one-click apply is not in
  this release. A crashed claim
  stays claimed until you release it — no retry loops. Queue/drop/release are
  desktop-token-gated; a CLI-served panel shows why its buttons are disabled.

## 2.105.0

- **Ask Sutra: select text, get a briefed chat.** Highlight anything in the panel
  and an Ask Sutra button appears; it opens a chat that already knows which
  department the selection belongs to (per-turn provenance, DOM-first, never
  guessed — "no department" when nothing classified it). The briefing is budgeted
  byte-exact against the server's 8000-char cap and states when it was cut.
- **A durable task store** at `~/.sutra-ui/teamsutra/` (schema-checked, inert
  creation at draft) lands as the substrate for the queued-worker half, which is
  NOT in this release.
- **Scheduled-routine hardening**: `install_runner()` refuses a runner that does
  not compile, and the module docstring no longer claims `dontAsk` cannot write.

## 2.104.0

- **Balance screen IS the approved design.** The desktop Balance screen now renders
  the tabbed Five Hats design natively — TODAY / THIS WEEK / MONTH, stat tiles, the
  30-day role heatmap, hours-of-day chart, shipped timeline and per-role coaching —
  instead of the older card-and-strip shape. The nightly renderer emits
  `dashboard-data.json` as the canonical UI read model, so the generated dashboard
  and the panel consume the same semantic decisions and cannot drift apart.
- **Drop an actionable.** Each actionable carries a quiet `x`: clear one that
  doesn't matter without claiming it was done. A drop takes one of four fixed
  reasons (chips, no typing) and stays visible in a collapsed "N dropped" list —
  the ledger keeps it forever either way. Terminal state is now terminal for every
  verb (a duplicate drop no longer appends a second closing row) and responses
  carry `closed_as`.

## 2.103.0

- **Balance — the founder coach ships.** Observe-only wellbeing + executive
  coaching: the Balance screen lists your live actionables and marks them done
  in place, backed by a new token-gated `POST /api/balance/actionable` (the
  renderer never sees the token — a narrow preload verb carries the call; no
  unauthenticated fallback). The engine (15-min observer, nightly coach pass,
  dashboard generator) ships in `scripts/balance/` with per-instance state
  resolution; see `docs/BALANCE.md` to adopt it and ADR-033 for the custody
  split. Suites: `tests/unit/test-balance-endpoint.sh` (auth, 422s,
  idempotency, concurrent duplicates, CLI-mode 403).
- **Version reconciliation.** `plugin.json` and the marketplace catalog were
  stranded at 2.99.1 while desktop tags ran ahead to v2.102.0-desktop (that tag
  was cut without a manifest bump). Both manifests now say 2.103.0, matching
  the tag cut for this release.

## 2.99.1

- **Fix streamed text re-shaping ("text coming and going").** `mdHtml` now closes an
  unterminated code fence before parsing, so streamed fences render as code from the
  first token instead of prose-then-collapse; `patchStreaming` skips repaints whose
  rendered HTML is unchanged.

## 2.103.0

- **"Check for updates" now downloads.** It reported a new version and staged
  nothing: staging ran only on the Electron shell's timer (90s after launch,
  then every six hours), so a deliberate check left the operator with a pill and
  no download, and the only way forward was the blocking "Download & install"
  that quits the app. The panel cannot stage by itself —
  `/api/updates/desktop/stage` is token-authenticated and the token deliberately
  never reaches the renderer — so a third preload verb (`stageUpdate`) asks the
  shell, exactly as `applyUpdate`/`deferUpdate` do. One staging run at a time,
  shared with the scheduled path, so a click during a timer run joins it instead
  of starting a second 160MB download. The screen stays usable while it runs and
  reports what actually landed. 5 new tests.
- **Test pane removed** from the Organization nav. It rendered nothing by design
  and was wired at three sites (nav → TITLES → SCREENS); all three are gone,
  pinned by a test.

## 2.102.0

- **"Transcript not read yet" was a resting state, not a flash.** Reported on
  opening the app; reproduced in the running panel — a pane opened on an IDLE
  session sat at `loadState:"unread"` for 8s and never moved. `ensureTranscript()`
  only acts on `"unread"` and was only CALLED from the three sites that open a
  pane, so the ⋮ → "open in repo" action (which pushes into `openPanes` without
  it) stranded the pane permanently; the background re-read in
  `applySessionChange()` is no safety net because it fires on a WRITE to the
  file and an idle transcript is never written. `render()` now schedules the
  read for every open pane — idempotent, like `loadRepo` beside it — so the
  invariant is structural instead of a call every future open-path must
  remember. Second fix: `sessionBody()` claimed "not read yet" for any state
  that was not loading/error/empty, including the `ok`-with-zero-turns the busy
  guard produces without parsing; a session that HAS been read now says what was
  actually found. 5 new tests pin both facts; 86 panel tests green.

## 2.101.0

- **Connectors mirror Claude; configuring is delegated to Claude (Option A).** A new
  **Present in Claude** section on the Connectors screen reads the operator's own
  connectors live from `claude mcp list` — the authoritative source, since `~/.claude.json`
  misses claude.ai connectors (Gmail, Drive, …) — and shows each with a status badge
  (connected / needs auth / pending). Configuring is delegated, not rebuilt: the buttons
  type `claude mcp add` / `claude mcp login <name>` into the terminal (never executed for
  you), so people use Claude's own familiar flow and Sutra never handles an OAuth token.
  Display-only and fail-soft — a read-only `/api/connectors/configured` behind a
  subprocess timeout + 30s TTL cache; the governed `claude -p --strict-mcp-config` spawn
  path is untouched (claude.ai connectors are not reusable headless under strict-mcp-config,
  verified 2026-08-15). 10 new tests (parser fixtures + fail-soft + TTL cache); 66 connector
  tests green. Codex-consulted.

## 2.100.0

- **Capture the agentic output.** The transcript parser kept only the agent's text
  and tool NAMES — you could see that a Bash ran but never what it ran or what came
  back. Now `_parse_transcript` captures each tool call's INPUT (command / file /
  query) and its RESULT (output, with an error flag), matched by `tool_use` id — data
  that was previously dropped. The subagent viewer and the replayed main transcript
  render each call as a command line with a collapsible output; failed calls are
  flagged. Per-result payload is capped so a huge output can't bloat a transcript.

## 2.99.0

- **Connectors gallery — ~50 servers, grouped by category.** The default Connectors
  view goes from 6 presets to a browsable gallery of ~50 recognizable MCP connectors
  (GitHub, GitLab, Postgres, MongoDB, Redis, Supabase, Notion, Linear, Jira/Atlassian,
  Asana, Slack, Discord, Stripe, PayPal, Sentry, Grafana, Cloudflare, Figma, Canva,
  Playwright, Browserbase, ElevenLabs, …) grouped into 11 categories. Every config was
  verified against the live MCP registry or a documented remote endpoint before
  inclusion — no invented package names (broken candidates like plaid/semgrep/deepwiki
  were dropped). The full open registry (~400) stays one search away; remote connectors
  carry auth headers. 56 backend tests.

## 2.98.0

- **Connectors browse the open MCP Registry.** The catalog is live now: an empty
  search shows curated presets; typing searches the official open **MCP Registry**
  (`registry.modelcontextprotocol.io`, ~400 servers) and a result prefills the add
  form (stdio `command`/`args`/`env_keys` for packaged servers, `url` for remote).
  Fail-soft to the built-in presets if the registry is unreachable.
- **Claude-parity gaps closed:** auth **headers** for http/sse remote connectors
  (Authorization etc., merged into the session's `--mcp-config`), and **Import from
  Claude** — one-click add of the MCP servers already in `~/.claude.json`. 53
  backend tests (registry normalize, headers merge, import, fail-soft).

## 2.97.0

- **Fix "Transcript not read yet" flicker.** An open, already-loaded pane was rebuilt
  to `loadState:"unread"` on every session-list refresh — and agent activity triggers
  many of them — flipping the pane back to the placeholder. `adoptRealSessions` now
  preserves the object for a pane you're reading (busy **or** open+loaded), refreshing
  only its metadata.
- **Fix the heavy flicker while agents work.** `applySessionChange` re-read an open
  pane on every live-sync event and set `loadState:"loading"` first — flipping the
  transcript to "reading transcript…" and back on each write. It now keeps the
  transcript on screen during a background refresh (no placeholder flip), and throttles
  both the transcript re-read and the agent-fold reload to ~1/s.

## 2.96.0

- **Connectors — MCP servers for your sessions, like Claude CLI.** A new Connectors
  screen (left rail, Runtime) to add / enable / remove MCP connectors that are
  offered to every session this panel starts. Add by hand (stdio: command + args +
  env; or a remote http/sse url) or one-click from a catalog (github, filesystem,
  slack, puppeteer, brave-search, linear). Enabled connectors are merged into the
  `--mcp-config` passed to spawned `claude` (alongside `sutra`, keeping
  `--strict-mcp-config`); they run under the session's permission mode, so use
  Accept Edits or Bypass to let them act. Store at `~/.sutra-ui/connectors.json`;
  fail-soft (a broken store never breaks turn spawning). 33 backend tests.
- **Fix "Restarting in nulls".** The update banner rendered a null countdown once
  `applyUpdate` fired (clock stopped, app not yet quit). Added a dedicated
  "restarting…" state and made the countdown null-safe.

## 2.95.0

- **First desktop release built, signed, and notarized entirely in GitHub Actions.**
  With the five secrets wired (`APPLE_CERT_P12`/`APPLE_CERT_PASSWORD`,
  `APPLE_NOTARY_KEY`/`APPLE_NOTARY_KEY_ID`/`APPLE_NOTARY_ISSUER`), pushing a
  `v*-desktop` tag builds both arches on native runners, signs with the Developer
  ID, notarizes via the App Store Connect API key, and uploads `Sutra-<arch>.dmg` —
  no local build. Also fixes `test_charter_filter.js`, which had failed every CI
  run since the panel split (it parsed a pre-split inline `<script>`).

## 2.94.0

- **Native folder picker, finished.** Browse now opens Finder at the folder you're
  already in — the dialog receives a tilde-expanded `defaultPath` passed through the
  IPC — and choosing a folder in the composer **applies it immediately**. Before, the
  pick was written straight to the input with no backing state, so a live re-render
  could wipe it before you pressed SET. Settings still fills a draft you confirm with
  Save; the routine folder field persists to its form. The IPC handler now returns
  null on any dialog error instead of rejecting the renderer. Verified end-to-end:
  the button renders only with the Electron bridge, the current path is the dialog
  default, and the pick is applied.

## 2.93.0

- **Subagent viewer rebuilt to Claude's agent view.** The "N subagents" list was a
  wall of raw prompt text, each row mislabeled "1 turn", and the detail folded the
  whole run into one unreadable bubble. Now each agent is a clean card — a real
  title (the parent `Task`'s `description` when the spawning turn is still on disk,
  else derived from the prompt), an agent-type badge, and a meta line (N steps ·
  tools used · relative time). Clicking one opens a readable **step-by-step**
  transcript: the task it was handed (collapsed), each step's text + tool calls,
  and the final message set apart as the result. Backend: `list_agents` joins to
  the parent transcript's `Task` tool_use for the title/type and counts assistant
  **steps** (real work), not the always-1 user-turn count. Verified live on this
  session's 43 agents; Sutra theme kept.

## 2.92.0

- **Activity moves to a header trigger + right-docked drawer.** The bottom-right
  floating panel is replaced by a compact trigger in each chat header's top-right
  (a live count badge that pulses when work is running). Clicking it opens a
  right-docked, **non-modal** Activity drawer — "Running turns" + "Agents" with a
  per-item stopwatch — the Claude Background-tasks placement. Close with ×, Escape,
  or by re-clicking the trigger. Same `/api/activity` data; no backend change.
  Verified live: trigger renders in the header, drawer opens/closes, the badge
  syncs to the running count, and this session's own turn shows with a ticking
  stopwatch.
- Formal evals added for `/api/activity` + `head_meta` + the folder-picker gate.

## 2.91.1

- **verify-templates print evidence on pass**: grep-count -> "found N of >=M",
  file-exists -> bytes/lines/age per target. Stdout only; stderr, semantics,
  exit codes unchanged. Feeds the new EVAL line in ATOM CLOSED cards.

## 2.91.0

- **Live Activity panel — Sutra's Background-tasks equivalent.** A floating,
  collapsible panel (bottom-right) surfaces all running work live: in-flight chat
  turns (each is a spawned `claude` process) and running subagents, with a live
  count badge and a per-item stopwatch. Backed by a new read-only
  `GET /api/activity` that reuses the existing liveness/index logic rather than
  inventing a divergent one. Closes three gaps vs Claude: agentic work in
  progress, background processes running, and agent tracking.
- **Native Finder folder picker.** A "Browse…" button on every working-directory
  control opens the macOS directory chooser via a new `sutra:pick-directory` IPC
  verb; the text input stays an editable fallback and the button hides in a plain
  browser (Electron-only). No more pasting absolute paths.
- Built by two parallel agents on disjoint file sets; verified live (the endpoint
  caught this very session's running turn), 76/76 panel tests, zero console errors.

## 2.90.0

- **Notarized desktop release.** The 2.81.0 sutra-ui parity work — live sync,
  resume-in-the-right-folder, the running-turn strip, the subagent transcript
  viewer, the per-session ⋮ menu, and the panel.html → panel.css + 9-module
  split — now ships as Developer ID–signed **and Apple-notarized** DMGs for both
  Apple Silicon (arm64) and Intel (x86_64). No source change since 2.81.0; the
  version is realigned to 2.90.0 for a clean notarized cut that supersedes the
  un-notarized 2.81.0-desktop assets.

## 2.81.0

- **The desktop panel becomes one entity with Claude.** A run of sutra-ui work,
  all verified in the running app:
  - **Live sync + resume correctness.** A chat in Claude appears and updates in
    Sutra as it is written; a reply sent from Sutra continues the SAME Claude
    conversation (resumed in the session's own project folder) instead of
    silently forking a new one. Sessions show active/idle/stale and a running /
    live / N-agents badge.
  - **Titles you set in Claude** (custom-title / ai-title) show in the rail,
    not the raw first prompt.
  - **The running turn shows real progress** — a run strip with a stopwatch,
    tool counts and per-tool durations, replacing the single unreadable pill.
  - **Subagents are visible AND readable** — the "N agents" badge opens a fold
    listing each subagent with its task and a live dot; clicking one renders its
    transcript. A background agent now shows "running" until it truly finishes,
    not "done" at launch (fixed from measured stream frames).
  - **A per-session ⋮ menu** — Open in (Terminal/Editor/Finder/Repo), Pin, Mark
    as unread, Rename, Fork, Move to group, Archive, Delete. Rename appends the
    same custom-title record Claude writes; Archive/Delete MOVE the transcript to
    ~/.sutra-ui/{archive,trash} recoverably, never unlink — verified end to end.
  - **A real keyboard layer** — /, Cmd+Enter to send, Cmd+N, Cmd+[/], Cmd+.,
    Cmd+Shift+W, an Escape cascade, and a reload guard while a turn streams.
  - **Working-directory, usage, and repository controls** in the composer.
- **Architecture: panel.html split into panel.css + 9 JS modules.** The 7900-line
  single file is now a shell loading ordered modules by concern, so UI iteration
  touches one small file instead of a monolith. Behaviour-preserving: the modules
  concatenate byte-for-byte back to the original script.
- **Fix: catalog version drift.** marketplace.json's core entry (2.79.0) had
  drifted from plugin.json (2.80.1) after the verifier merge; both now read
  2.81.0 and the manifest-sync check is green.

## 2.80.1

- **verifier final-review fixes**: `sutra-eval` exits 3 (not 0) on repos without
  a verifier setup so automation never reads "no setup" as "all clear".

## 2.80.0

- **Verifier layer + Evals screen.** Desktop panel gains an Evals rail screen
  (registry counts, nightly scorecard, regression strip) over new GET /api/evals;
  `sutra-eval` ships DORMANT fleet-wide (delegates on repos with a verifier
  registry, honest no-setup answer elsewhere). ADR-032; program: VERIFIER-LEDGER.md.

## 2.79.0

- **Balance screen beauty pass.** Serif greeting with the day's one-liner,
  insight cards as accented stat tiles, day strip in a card with hour marks,
  polished composer — all from existing panel tokens; visual-only.

## 2.78.2

- **usage-guard: both windows everywhere.** session (5h) + 7-day each shown with
  pct/bar/reset in status, warning line, and hard-block box (founder ask 2026-08-07).

## 2.78.1

- **usage-guard fix**: `sutra-usage on` stamps the enabled flag with ts+host
  (empty flag failed non-empty file checks).

## 2.78.0

- **Usage-guard (opt-in, dormant by default).** New PreToolUse hook + `sutra-usage`
  CLI: warns at 70% rate-limit utilization, HARD-blocks tool use at 80% until the
  founder says "continue" (`sutra-usage continue`; override expires at window reset).
  OFF everywhere until a machine opts in with `sutra-usage on`. Fail-open on any
  data error; `sutra-usage status` shows live five-hour/seven-day utilization.

## 2.77.0

- **Balance speaks human (founder-approved register).** Observe v2 filters
  machine prompts and reads the founder's own messages — time, tempo, breaks,
  parallel threads, course corrections. Card framework: time / energy /
  awareness / understanding / actionable / custom, evidence-gated, plain
  language; energy framed as tempo, never emotion. Backing metrics stay in
  signals for audit.

## 2.76.0

- **Balance screen v3 (founder redline).** Takeaway cards in a compact
  3-across grid; day strip is 96 fixed thin 15-min slots (width-capped);
  the chat affordance is now an inline composer in the screen — type, Enter,
  and a Balance-loaded session opens already answering via the normal
  submitTurn pipeline.

## 2.75.0

- **Balance screen shows real observations.** New read-only GET /api/balance
  (fixed dir, no traversal surface, fail-closed) serves the state contract;
  the screen renders today's real state, takeaways, and window strip — the
  sample cascade now appears only when no data exists.

## 2.74.0

- **Balance chat is live in the desktop panel.** The Balance screen becomes a
  cascade (sample state line + takeaway cards) over a REAL chat: "Open Balance
  chat" starts a fresh session pre-loaded with the Balance persona via the
  existing append_system_prompt seam — coach register, ledger evidence,
  honesty floor (observation not started). No server change; 76/76 tests.

## 2.73.0

- **Balance design preview in the desktop panel.** New rail item (runtime
  section) + screen: honest "not yet observing" state + sample-labeled
  takeaway taxonomy (AWARENESS/UNDERSTANDING/ACTIONABLE). Preview only —
  no state, no counts, no chat until Stage 1/2 land. Additive; no server change.

## 2.72.0

- **verify-runner ships fleet-wide.** Shared check executor with atom-close
  semantics (pinned templates, envelope + dotdot refusals, SHA pin, 30s alarm)
  — base of the Eval Engine (ADR-031): atom checks become standing evals.

## 2.71.0

- **The chat can now drive Sutra itself.** Ask it for a routine and it makes one
  — through an MCP tool server, which is Claude Code's own extension mechanism,
  so the tools appear to the agent exactly like its built-ins. The server is
  spawned for one run over stdio; nothing is installed and your global
  `~/.claude.json` is never touched.
- **Reads act; mutations propose.** The four mutating tools write an inert
  proposal and return immediately — the agent never blocks waiting for a human,
  and nothing touches launchd or settings until you approve it under Routines.
  Three reasons, each sufficient alone: a `-p` run has nobody to answer a
  permission prompt; an agent acts on text that may not have come from you; and
  the local port is unauthenticated, so the write side of this surface is worth
  nothing to an attacker.
- Invalid requests are refused at the tool, before a proposal exists — a
  proposal that cannot apply would be approved and then fail for a reason
  nobody was shown.
- **Markdown**: nested lists were flattened (`- a / ␣␣- b` rendered as
  siblings), and fenced code came out inside a paragraph — invalid HTML, which
  is what caused the odd gaps around code blocks. Both fixed.
- **A live activity mark.** While a reply composes, the Sutra mark breathes
  beside it, and moves into the pill while tools run. It stops under
  `prefers-reduced-motion`: motion is decoration, the word carries the meaning.

## 2.70.1

- Desktop auto-update is now mandatory and staged: an update is downloaded and
  verified first (`staged`), and only then armed, so deferring costs nothing and
  a boot that finds a fresh `installing` record cannot arm a second helper.
- The routes that can quit the app and replace the bundle require a token the
  Electron shell mints and hands only to the backend it spawned — they are
  otherwise reachable by any page in any browser on this machine. When the panel
  is attached to a CLI-owned server there is no token, arming is refused, and
  auto-update is off, which is the correct answer: quitting this window would
  not stop a backend somebody else owns.
- A minimal `preload.js` is the only IPC bridge, for the one thing the panel
  cannot do over HTTP — end this process so the swap can happen. In a plain
  browser `window.sutra` is absent and the restart UI does not appear, so a
  countdown never promises a restart it cannot perform.
- This release also makes git match what shipped: 2.70.0 was built from a tree
  containing this work before it had been committed.

## 2.70.0

- **Routines.** A prompt this Mac runs on a schedule — a morning brief, a nightly
  check — without you opening anything. Create, list, run now, pause, delete,
  and read what happened on every past run.
- Claude Code has two kinds and only one is honestly ownable here: cloud routines
  live in the claude.ai account with no local file format or scriptable CLI.
  These are the **Local** kind, and the badge says so — their noun, our scope, no
  implied parity. The five schedule presets are Claude's own: Manual, Hourly,
  Daily, Weekdays, Weekly, plus a custom cron escape.
- Scheduled with a **launchd user agent**, not an in-app timer. The app quits
  when its last window closes and kills the backend with it, so an in-process
  tick would fire approximately never. This does not contradict ADR-017: that
  governs the Native engine's Trigger cadence, which is a different thing at a
  different layer.
- **A routine cannot use a write-capable permission mode.** `acceptEdits` and
  `bypassPermissions` are unreachable for a routine by code — a positive
  allow-list, not a subtraction, so editing the unsafe-modes tuple cannot
  silently re-admit one. There is no env var, settings key or consent phrase that
  reaches them. The default is `dontAsk`, not `plan`: `plan` unattended proposes
  edits nobody approves, exits 0, and reads OK while the routine does nothing
  forever.
- A per-run budget ceiling is required, the working folder must exist and be
  inside your home, and a routine may fire at most once an hour.
- The screen refuses to flatter: **"never run" is never rendered as "0 runs"**, a
  green *Run now* is labelled as proving the runner and not the schedule, a
  saved-but-not-loaded job shows launchd's own stderr rather than a generic
  failure, and next-run is not computed — launchd decides, and an invented time
  would be wrong the first time the Mac slept.
- Sleep is stated up front: if the Mac is asleep at the scheduled time launchd
  runs the job on wake, and several missed slots coalesce into **one** run.

## 2.69.1

- **The permission selector was a white box in a dark theme.** It shipped in
  2.69.0 with no CSS at all and fell back to the browser's default styling,
  sitting directly beside a correctly themed model selector. Both composer
  selects are now styled by one rule so the next control added there cannot
  drift either — and a mode that writes files without asking carries the warn
  colour, so that state is legible in the composer instead of only inside the
  dropdown.
- **The Directory view collided with itself in a narrow pane.** Two compounding
  bugs, both pre-existing: `grid-template-columns: 1fr` is `minmax(auto,1fr)`
  and `auto` floors at *min-content*, so the column sized itself to 973px inside
  a 385px pane; and when the container query collapsed the grid to one column
  the table of contents was still `position:sticky`, so it printed itself over
  the department names underneath. The column can shrink now, and the TOC goes
  static when it collapses.
## 2.69.0

- **The permission mode is chosen next to the composer now, not in Settings.** It
  was editable only in Settings, and the write-capable modes were reachable only
  by restarting the server with `SUTRA_UI_ALLOW_UNSAFE_PERM_MODES=1` — which for
  a Finder-launched app means editing a plist. The panel was showing a control,
  refusing it, and telling you to do something you realistically could not.
- The selector shows the **effective** mode, never the stored one: the server
  clamps at the point of use, so showing the stored value would claim the agent
  is doing something it is not.
- Choosing a write-capable mode opens a confirmation carrying the server's own
  wording for what that mode does, and only that confirmation sends the
  acknowledgement the server requires — a bare boolean is refused, because the
  local port is unauthenticated and enabling file-writing must be deliberate.
  Cancelling reverts the selector rather than leaving it displaying a mode that
  is not running. Consent can be withdrawn the same way.
- **Streaming no longer flickers, jumps or stutters.** A token frame called
  `render()`, which replaces the whole pane via `innerHTML` — ten times a second
  the entire transcript was destroyed and re-parsed. That was one bug producing
  three symptoms: flicker (every node replaced), the view snapping bottom→top
  (the new scroller starts at `scrollTop 0` and is then re-pinned), and
  choppiness (100 ms batching is 10 fps).
- A token now patches only the streaming reply's own node on an animation frame.
  The scroller is never replaced, so your scroll position survives by
  construction — and if you have scrolled up to read, the view is left exactly
  where you put it instead of being yanked to the bottom.
  Measured over 40 token frames: **0 full re-renders**, same DOM node throughout.

## 2.68.1

- **You can now check for, and install, both updates from Settings.** There was
  no way to find out either was out of date, and the two update by completely
  different mechanisms — showing them as one "check for updates" would
  misdescribe both:
  - **Desktop app** — no auto-updater at all. Squirrel is in the bundle only
    because Electron ships it; nothing wires it up. It changes only when
    someone installs a DMG.
  - **Plugin** — already self-updates once a day at session start, applying to
    the *next* session. The button only makes it immediate.
- Checking is never automatic: nothing runs on boot, because a desktop app that
  phones home every launch is a different product decision from one with a
  button.
- Installing the desktop update is split, because a bundle cannot overwrite
  itself while running. The app downloads and **verifies** — sha256 against the
  published checksum, `spctl` (notarized, not merely signed), and
  `codesign --verify` on the bundle inside the mounted image — and only then
  arms a detached helper that waits for the app to exit, swaps, and reopens.
  Any gate failing leaves `/Applications` untouched and says which one.
- `GET /api/updates`, `POST /api/updates/plugin`, `POST /api/updates/desktop`.
  All of it lives in the Python backend, since the Electron shell has no IPC
  surface — which also makes it testable without a server.

## 2.68.0

- Telemetry is ON by default (anonymous, once daily) per founder direction D64;
  identity still requires explicit consent, opt-out honored, one-time disclosure
  shown. Catalog version re-synced to source (drift guard was red at 2.43.0).

## 2.67.1

- **`claude` was undetected on other people's Macs** — on machines where it ran
  fine in every terminal. A Finder-launched app gets launchd's minimal PATH, so
  the app asks the login shell what PATH should be; it asked with `zsh -l -c`,
  which is a login but **non-interactive** shell, and zsh reads `~/.zshrc` only
  for interactive ones. `.zshrc` is exactly where nvm, npm-global and Claude
  Code's own native installer export PATH. Reproduced with a HOME whose
  `.zshrc` adds the directory holding the binary: `-l -c` misses it, `-l -i -c`
  finds it first. This never showed up in development because Homebrew writes
  its shellenv to `.zprofile`, which a login shell does read — the bug is
  invisible on precisely the machines that install via Homebrew.
- Fixed in two independent layers: harvest an **interactive** login shell and
  union it with the login-only answer (neither can lose a directory the other
  found), and **probe the documented install locations directly** for the case
  where no shell can be asked at all — `~/.local/bin`, `~/.claude/local`,
  `/opt/homebrew/bin`, `/usr/local/bin`, `~/.npm-global/bin`, `~/.bun|.volta|
  .deno/bin`, and every `~/.nvm/versions/node/*/bin`. A directory joins PATH
  only if it exists *and* actually contains the binary.
- The "not on PATH" message now says both searches already failed and names
  `SUTRA_UI_CLAUDE_BIN`, instead of sending people to look in the wrong place.

## 2.67.0

- The panel was dead on boot, and had been on main. `5781a2f` deleted
  `<div id="tenantMenu">` from the markup and left the code that wired it, so
  `getElementById` returned null, the next `addEventListener` threw, and
  `boot()` -- the last statement in the script -- never ran. Nothing was
  fetched. Settings said "GET /api/settings has not answered" (it was never
  called), Departments and Directory said "No domains" (58 were on disk), the
  session list showed one empty local session (47 real transcripts existed),
  and the footer read "no tenant". Every endpoint behind those screens returns
  200.
- Removed the rest of the tenant surface, which is what left the app in that
  half-removed state: the chip, the footer label, the chooser, the gate, the
  dead Tenants screen, `inTenant`/`scopeQ`/`META.tenant_id`/`showAcme`, the
  `?tenant=` on four endpoints, and boot()'s silent `if (!S.tenant) return`.
  Tenancy was already removed server-side; the client had not caught up.
- Settings could be reported unavailable when it was fine: `loadRuntime` used
  `Promise.all`, so a failure from `/api/skills` discarded a good
  `/api/settings` response and nulled SETTINGS for the life of the window.
  Now `allSettled`, and the error names which endpoint actually failed.
- Terminal, three faults. `termSetMode` called `mountTerm()`, which has never
  existed, so switching Shell/Claude threw after persisting the new mode --
  the toggle moved and the PTY did not. `.termbody{display:flex}` overrode
  `[hidden]{display:none}`, so the Preview tab left the terminal laid out at
  zero size, it fit itself to 2x1 and pushed that winsize into the PTY. And
  nothing re-fit on the way back. Floored in the client, floored again in the
  `/ws/term` handler, and re-fit when the tab is shown.
- Composer restored to the theme. It became a `<textarea>` in `03c09cc` while
  the styling still selected `.pc input`, and `font:inherit` reset it to 16px,
  so it rendered as a bordered box with a browser focus ring.
- New Automation screen. The dispatcher has real state and is read from it
  (`.sutra/*.jsonl`, `.enforcement/*.jsonl`, read-only). The scheduler has
  none: cadence is a daemon-side tick in the Native engine (ADR-017), that
  daemon does not run in this install, and the v1.0 scheduler does not
  evaluate cron at all. It reports liveness and states the absence rather than
  drawing "0 runs today", which would claim a scheduler ran and found nothing.
- History crashed on real data: two `domain_updated` events carry no `ts_ms`,
  and `fmt()` threw a RangeError that took the whole screen down. An undated
  row is a fact about that row.
- Fixed during this release: removing the tenant popover by line range also
  deleted `.app`'s grid, `.rail`'s flex column and the narrow-window media
  query that happened to sit inside the range, which collapsed the
  three-column layout and stacked the rail across the top. Restored, and
  pinned by a test.
- 129 python + 58 node tests. The new regression tests are mutation-checked:
  reintroducing each bug fails exactly its own test.

## 2.66.0

- Daily auto-update. The first session each day refreshes the marketplace and
  updates the plugin, then prints one line if the version moved. Later
  sessions that day exit immediately with no network call.
- Bounded by the hook-level timeout (macOS has no GNU timeout) and fail-open
  throughout: a missing CLI, no network, a failed update or a killed hook all
  exit 0 in silence. A broken updater must never stop a session starting.
- The update applies to the NEXT session, not the running one, and the message
  says so.

## 2.65.0

- Dispatch runtime ships to the fleet. Every file change must now belong to a
  declared unit: `sutra-dispatch resolve` -> `sutra-atom open` -> `bind`, and
  mutations outside the declared envelope are blocked. See DISPATCH-ADOPTION.md.
- CLIs, hooks, matcher and routing policy all resolve plugin-first via
  hooks/lib/sutra-paths.sh; CLAUDE_PLUGIN_ROOT is authoritative, so a missing
  asset fails loudly rather than silently running origin code.
- Fixed a client-blocking bug the origin repo could not see: with no plugin
  cache on disk, `ls -d` on the cache glob failed and pipefail+set -e killed
  `resolve` with no message.

# Changelog

> **D# namespace cleanup wayfinder (2026-05-04)**: References below to "D43" in v2.16.0 release notes mean **OUT-DIRECT 3-check** which has been **renumbered to D46** in `holding/FOUNDER-DIRECTIONS.md`. References to "D44" in v2.17.0 release notes mean **PERMISSIONS extension** which has been **renumbered to D47**. The capability-axis charter keeps original D43; Native Workflow Personalization keeps original D44. Historical refs in this CHANGELOG are preserved unchanged — they describe what was operationally true at release time.

> **CHANGELOG drift note (2026-05-09)**: v2.33.0 + v2.34.0 release notes live in `.claude-plugin/plugin.json` description field but were not back-filled into this CHANGELOG. v2.35.0 below is the first entry written here since v2.32.0. Backfill of v2.33-34 is queued as a small follow-up; full release detail for those two versions is in plugin.json.

## v2.64.3 (2026-08-04) — consult-gate false-positive fixes (WDP W1-T13, dual-reviewed)

- consult-gate: hook-owned staging exemption (session scratchpads, codex/deepseek temp; dotdot-proof, NOT blanket /tmp) — kills the prompt-staging deadlock (d12).
- consult-gate + marker: persistent consult ledger with consume-once carryover (<30min, same session) — background consults finally satisfy the per-turn gate (d9); marker match hardened to anchored command word on quote-stripped copy.
- structural-move-check: quoted args of codex/curl heads are data, not operands — HARD-path strings inside prompt text no longer block (d10). Replay suite: holding/tests/w1-t13-plugin-test.sh.

## v2.64.2 (2026-08-04) — telemetry repair: phase-exit transcript parse + spillway log split

- phase-exit-audit.sh read transcripts with the wrong jq shape (.role/.content vs .type/.message.content[].text) — every row logged transcript_status=empty; fixed, instrument live again.
- routing-misses.log had 7 unrelated writers; each now owns a file (marker-resets.jsonl, proto005-warnings.log, loop-guard.jsonl, cascade.jsonl, proto004.jsonl, proto009-warnings.log, output-behavior-lint.jsonl). routing-misses.log is pure routing misses again; old rows untouched.
- placement-touch.sh stderr no longer swallowed — engine errors land in .enforcement/placement/touch-errors.log. Codex consult: ADVISORY (2026-08-04).

## v2.64.1 (2026-08-04) — blueprint-check marker fallback for non-flushing harnesses

- On the 'missing' verdict only, accept the documented v2.2 session marker (HAS_OUTPUT/HAS_VERIFY, per-step at D3+, optional FILES= allowlist) — under Fable 5 assistant text reaches the transcript only at end of turn, so the PreToolUse text gate was unsatisfiable, not strict.
- Visible-but-invalid blocks still hard-fail; Stop-time per-turn-hard-gate keeps validating final text; every fallback audit-logged to .enforcement/blueprint-fallback.jsonl. Codex: ADVISORY.

## v2.64.0 (2026-08-02) — Sutra UI panel (PR #85) + security hardening

- Sutra UI ships: local governance panel (FastAPI + static panel.html), Electron desktop shell, org API, provider selector, installer.
- Hardening applied before fleet distribution — `/ws/chat` and `/ws/term` rejected any Origin, so any page the operator visited could drive the local agent and inject into the PTY. Both now reject non-loopback Origins before `accept()`, plus TrustedHostMiddleware against DNS rebinding.
- `acceptEdits` / `bypassPermissions` were settable over the unauthenticated settings endpoint and reached the agent spawn. Now require `SUTRA_UI_ALLOW_UNSAFE_PERM_MODES=1` and are clamped at point of use, so a stale or hand-edited settings.json cannot raise the ceiling.
- Agent workdir confined to `$HOME` (`SUTRA_UI_WORKDIR_ROOT` widens it); `openExternal` restricted to http(s); `npx --no-install`; `fixture_seed.py` refuses the live registry.
- 14 new guard tests (`test_ws_origin_guard.py`); 146 tests green across python, engine, and node suites.

## v2.63.0 (2026-08-01) — on-the-fly data + landscape section removed

- Charter pages hydrate volatile data (status, metric currents, milestone states, task done-states, fraction pills) from a single registry.json fetched fresh on every page load — textContent-only, enum-allowlisted, count-validated per section, silent static fallback. Structural changes still regen.
- Auto-refresh hook gains a FAST LANE: on any registry drift it exports + pushes ONLY registry.json (3-min coalescing); full page regen keeps the 60-min debounce. Data freshness = next page load after Pages publishes the push.
- "Where this fits" section removed (founder: not earning its place — the byline already carries owner + works-with).

## v2.62.0 (2026-08-01) — consumer charter pages (founder-approved v6)

- Charter pages redesigned to the approved product template: Goals -> metric cards with honest progress bars -> landscape strip -> merged Progress (milestone track + drill-down task tables Done/In-progress/Remaining + shipped fold) -> Key documents (artifacts U scope_in, friendly titles, new tab) -> concise fine print. Customer language only; every section data-gated so all sparse charters degrade cleanly.
- Four optional charter fields (goals/metrics/milestones/todos+tasks) with validated skeleton->apply (closed status enums, done_at only on done, milestone label matching, task shape) in charters_seed + pipeline. Placement ADR-028 populated as the worked example from true ledger state.
- Withheld-domain fix: pages of hidden descendants are also PRUNED from the output dir (stale-file leak closed).

## v2.61.0 (2026-07-31) — the whole lifecycle as one pipeline CLI

- New lib/domains_pipeline.py: init / structure skeleton+apply / charters skeleton+apply / projects (delegates to charters_seed) / design show+set / publish / autopublish on|off / status. Every stage idempotent with per-row outcome reports; LLM only fills grounded skeletons. Consent boundary: publish never enables automation — autopublish is its own explicit command (codex fold).
- Verified: new-client e2e on a fresh registry (init -> 3 depts + 1 rejection -> 3 charters -> tokens -> 7-page branded site -> full re-run 0 mutations) and a live run on the Asawa registry (status accurate, 154-page regen).

## v2.60.0 (2026-07-31) — marker migration complete

- Marker migration complete: gate self-whitelist + out-of-repo guard (double-brick fix), dispatcher-pretool session-first, P4 telemetry readers on marker-lib, P5 instruction sweep (legacy write instructions: 0 remaining), fixture s7 strict-readiness.
- ADOPT=0 default flip attempted then reverted: s7 strict passes standalone, but default=0 reddens fixture s1/s4/s5 (transitional adoption + crash-recovery re-adopt). Strict flip deferred until fleet govblock migration + fixture rework. Suites final: marker-concurrency 7/7, flow-gate 25/25, hook-integration 6/6.

## v2.60.0 (2026-07-31) — programmatic charter mining for the fleet

- New lib/charters_seed.py: `discover` (deterministic scan for history sources -> per-source skeleton rows) + `apply` (validate/resolve/dedup/mint project charters; grounding floor rejects rows without real git-tracked evidence; no status defaults; strict-skip on existing; JSON report). The LLM only reads documents and fills rows — everything mechanical is script-owned.
- SKILL.md mining playbook: discover -> read + fill under grounding rules -> apply -> report -> auto-refresh publishes. Tested: 5-case validation matrix + idempotent re-run on a temp registry.

## v2.59.1 (2026-07-31) — verify-then-link artifacts + templatized file summaries

- Charter artifacts/scope link ONLY when resolved against git-tracked files (abs paths under the work root normalize; bare filenames resolve by unique suffix and display the match; directories link to tree/ with tracked-file counts; unresolvable entries render muted, never a 404 link).
- Every linked file shows a one-line summary derived from its content (md heading / docstring / first meaningful comment, boilerplate skipped) — templatized, zero hardcoding. GH links open in a new tab; path segments URL-encoded. Verified: 248 links, 5/5 sampled URLs return 200.

## v2.59.0 (2026-07-31) — version reconcile

- Reconciles the parallel-session version collision (2.58.0 owner-first table vs 2.58.1): this release carries BOTH change sets; no code delta beyond the version field.

## v2.58.1 (2026-07-31) — codex-gate memory carve-out + orchestrator fleet ON

- codex-consult-gate.sh exempts ~/.claude/** (memory files) — scoped narrower than blueprint v2.39.20 to avoid mv-ingress bypass; regression test hooks/codex-gate-outofrepo-test.sh (3 cases). flow_orchestrator_mode -> "on" fleet-wide (founder-directed; ADR-029 D5 second amendment). ADR-026/027 posture notes + cross-refs; ADR-029 D3 return_contract naming note. Head reordered newest-first (v2.55.1 moved below v2.56.0).

## v2.58.0 (2026-07-31) — marker concurrency core (Scheme A)

- Marker concurrency core (Scheme A, founder-ratified): self-only adoption + ownership-safe reset kill cross-session contamination; 8 gates read session-first via marker-lib; 3 writers SESSION-stamped; 6-scenario two-session fixture gates it. Root cause: holding/research/2026-07-30-marker-race-root-cause.md.

## v2.58.0 (2026-07-31) — owner-first merged table, active default, GitHub artifacts

- Charter table restructured: Owner is the FIRST column; same-owner rows merge visually ("here" block first, then owners by name) — JS-safe merge that recomputes to first-visible under filter/search, screen readers still hear owner per row. Status filter defaults to ACTIVE (falls back to all when a page has no active charters).
- Charter pages: artifacts (and scope entries) are now GitHub blob links resolved from the repo's actual remotes (submodule-aware, fleet-generic), opening in a new tab; Scope-in/out rows carry hover explainers and are skipped when they duplicate the artifact list.

## v2.57.0 (2026-07-31) — SOFT auto-refresh for the domains site

- New Stop hook domains-site-refresh.sh: on registry drift, regenerates the zoom site + commits + pushes. Never blocks (exit 0 every path), 60-min debounce, full-content fingerprint, non-blocking lock, push-only, prompts off, 120s/60s caps, stamp written only after successful regen. Dormant fleet-wide until a repo opts in via .claude/domains-autopublish (D33-safe).
- Verified live: forced drift -> regen + commit + push; no drift -> no-op; drift-under-debounce -> deferred. All exits 0.

## v2.56.0 (2026-07-30) — one charter table + per-charter pages

- Own, linked, and cross-cutting charters merge into ONE table per department (canonical row per charter, relationship-grouped, O/L child columns, status filter buttons composing with search, "no charters match" empty state).
- Charter names click through to NEW per-charter structured pages (C-<id>.html, stable ids): breadcrumb + owner up-link + labelled rows (Purpose/Kind/Status/Owner/Linked/Artifacts/Scope/Obligations when non-empty). 154 pages total, 0 broken links.

## v2.55.1 (2026-07-30) — return-contract schema aligned to operative contract

- ADR-audit F1/F2: schema now tolerates extra keys + string-form verify, matching validator R1/R2 and fixture f1 (validator + fixtures unchanged). F3-F5: ADR-029 amended (flag ladder off/experimental/on; matcher v0-floor cross-ref; mechanical-floor scoping) + ADR-026 open item narrowed (v0 floor shipped; judgment layer open). Audit: holding/research/2026-07-30-adr-026-027-029-consistency-audit.md.

## v2.55.0 (2026-07-30) — charter chips: readable, minimal, mobile-friendly

- Charters render as status-dotted TAGS (design tokens from D0). Density heuristic: <= 3 in a group and short purposes -> mini-cards with the one-liner visible; more -> compact chips with hover tooltip (desktop) + native tap-to-expand panel (mobile/keyboard) carrying purpose, links, artifacts.
- Minimal text pass (founder): lane note -> "O owner / L linked", terse footer, "Linked" group, chips over prose. Search filters chips (incl. hover text) and hides empty groups. Mobile: full-row 44px targets, full-width panels. Codex folds: summary CSS normalized + focus-visible, artifact count stays on compact chips, title-attr only on closed summaries.

## v2.54.0 (2026-07-30) — charter layer: projects are charters + cross-cutting lanes

- Every department page now carries a Charters section (empty state included): Standing | Projects with status tags, artifact counts, linked-department pills, and a "Linked here (owned elsewhere)" group. One owner per charter; links are references, never homes.
- Cross-cutting lane chart on parent pages: columns = direct children, rows = charters touching >= 2 columns after roll-up (O = owner, L = linked, text markers + aria labels); lanes never descend into sub-departments. Codex P1 folds: per-column set-dedup, parent-owned case defined.
- 42 project charters mined from real history (holding/plans, holding/evolution, 29 ADRs + 6 engines, project memory) by a 4-agent workflow; artifact paths verified on disk; seeding idempotent.

## v2.53.1 (2026-07-30) — flow_orchestrator_mode off -> experimental

- ADR-029 rollout step 2, asawa-holding opt-in; f8 fixture now enum-checks the flag (off|experimental|on).

## v2.53.0 (2026-07-30) — Flow orchestrator mode (D62/ADR-029)

- Flag-gated Work-Atom dispatch for core:flow deep mode (feature_flags.flow_orchestrator_mode, default off); return-contract schema + validator bin/validate-return-contract.sh.
- Matcher v0 (ADR-026) via bin/workflow-type-match.sh + factors v0 (B8) via bin/flow-factors.sh + redacting flow ledger bin/flow-ledger-append.sh.
- 8-fixture suite tests/flow-orchestrator/ wired into run-all.sh.

## v2.52.1 (2026-07-30) — Core Plugin repository complete + minimal L3 summaries

- Core Plugin subtree is now the full grounded repository: 26 families covering all 194 plugin files (89 hooks, 26 skills, 16 libs, 10 commands, 5 bin, 42 tests + hook-nested strays), each family with an inclusion rule, file enumeration, and a minted charter. Coverage asserted by script: 0 unmapped, 0 double-mapped; idempotent re-seed.
- L3 summary cards clamp their text before file enumerations (~160 chars) — details stay on the domain's own page, per the 3-layer contract.

## v2.52.0 (2026-07-30) — exactly 3 levels of D per page (consistency layer)

- Every zoom page now shows exactly 3 layers from one shared template: L1 page domain (summary + charters + diagram), L2 children (full blocks + charters + diagram), L3 grandchildren (summary-only clickable cards — details never inline on the first page; clicking repeats the same template one level down).
- Codex ADVISORY folds: whole L3 card clickable; "open > N inside" only when N > 0; leaf empty state kept; left nav sticky + minimal — grandchild groups collapsed unless page has <= 6 grandchildren.

## v2.51.2 (2026-07-30) — zoom-site contract in SKILL.md + privacy parity (codex folds)

- SKILL.md publish contract: zoom site is the default publish shape; flat page only on explicit ask; exact 3-descendant-level window; ref filenames documented as unique/filename-safe by construction.
- build_site honors public_names_withheld like the flat renderer: hidden descendants get NO pages, withheld notes render, links stay unbroken (verified: flag on Core Plugin -> 27 pages, 0 leaks, 0 broken).

## v2.51.1 (2026-07-30) — zoom pages keep every standing page feature

- Regression fix: first zoom cut dropped the left-hand index, search, and per-level diagrams. Every zoom page now carries the full page anatomy — sticky left index (clickable, counts, collapsible), search box, an org diagram at EVERY cascading level in the window, dotted blocks, descriptions, all charters — plus breadcrumbs, up-link, and open-links at the window edge.

## v2.51.0 (2026-07-30) — drill-down zoom pages + Core Plugin detailed out

- Site mode (`domains_page.py --site`): one minimal page PER domain, rooted at itself, 3-level window, breadcrumbs up, click-to-zoom down (Native IA principle 4). Filenames = stable refs, so links survive restructure. Text is on-demand by construction — each page carries only its window.
- Core Plugin detailed to 3 levels from the real repo (Governance Hooks -> Placement Gates / Per-Turn Floors; Skills Catalog -> Review Lanes / Domains Module; Engine Library -> Placement Engine / Page Generators; Commands & Tests), a charter per node. 37 zoom pages, 0 broken links.

## v2.50.0 (2026-07-30) — ledger close: on-touch minting, post-close, file ACKs, search

- `placement-touch.sh` (PostToolUse): every edited file gets a DURABLE placement — backfill/mint on first touch, post-close supersede when evidence moves. Fresh machines populate the tree by working; no manual scan.
- File-based one-shot overrides (`.claude/placement-ack`, consumed on use) replace the unreachable env ACKs in both placement gates; printed messages now show the hatch that works.
- loop-budget-guard (holding L1): budget keyed per agent identity when visible — workflow subagents stop inheriting the parent session's spent budget (verify before promotion).
- Search everywhere: engine `search <terms>` (names, descriptions, charters, ranked) + live search box on the published page (filters sections, blocks, and the index).

## v2.49.0 (2026-07-30) — grounding rungs 4+5, multi-charter, recursive cascade

- Rung 4 `context-scope-audit.sh` (PostToolUse): cross-charter file reach is audit-logged per canon Q28 — never blocked.
- Rung 5 `placement-lint.sh` (Stop, advisory) + engine `lint`: checks the placement is TRUE (refs resolve, origin legal, engine-written) — separate from the gate by dual-lane decision; first run flagged a real hand-written marker.
- Multi-charter domains: `pick_charter()` selects by evidence overlap (deterministic tie-break); page renders ALL charters per domain.
- Domains page v3: recursive cascade at ANY depth — collapsible left index with guide lines, an org-chart diagram at every level, description+charter blocks nesting all the way down (4-level fixture proven).

## v2.48.0 (2026-07-30) — core:domains fleet feature + grounding v1

- Terminology locked: internally DOMAINS always; "departments" is a user-facing synonym. Skill renamed core:domains.
- Fleet page generator `lib/domains_page.py`: per-company GitHub Pages publication with charters per domain, design system carried by D0 (`design` tokens, detected from the company's own site; Sutra's warm cream/amber seeded from website/index.html). URL remembered on D0 (`page_url`); subsequent asks answer with the URL. Client edits = registry edits + regenerate; never hand-edit the page.
- Grounding v1: placement-resolve now injects the resolved domain's CHARTER (title + promise) into every turn's context — work is framed by its charter, not just tagged.

## v2.47.2 (2026-07-30) — departments v2: standardized two-depth layout

- Module contract standardized: left index, one-line description per department (from registry `description` fields — 25 added), two levels of depth. Web surface generated by `website/generate-departments.py`; entity-code render bug fixed.

## v2.47.1 (2026-07-30) — core:departments module

- New skill `core:departments`: on-demand MECE department view. "Show/give me the (various|relevant) departments" -> whole-tree weight view, boxes two-across; "departments around <thing>" -> YOU-ARE-HERE neighborhood. Engine supplies every number; the model only draws. LLM-rendered v1 by founder decision (ship fast); deterministic `orgchart` renderer recorded as the v2 hardening path.

## v2.47.0 (2026-07-30) — dual-lane review complete: codex folds

- Codex F7.1 exhaustive review (CHANGES-REQUIRED): 11 findings folded. Key: unresolved prompt-turns now write an engine marker so HARD mode can never block on "engine found no match" (I-P3); write_placement hard-rejects non-resolving refs (I-P2) and runs under flock (I-P5); restructure is locked, MOVE rejects cycles, DELETE re-parents children; `python3 -c`/`node -e`/`make`/`rsync`/`tar -x`/`npm run` now gate as mutations; promotion counts SOURCE=engine markers only — hand-written compliance no longer earns HARD.
- One documented dual-lane disagreement retained (presence-only gate; deepseek advised against parsing). Reconciliation: `.enforcement/codex-reviews/2026-07-30-adr028-f72-reconciliation.md`.
- `tests/placement-eval.sh` — measured precision: 55% utterance-only top-1 (20 hand-labelled cases), 0 wrong (misses abstain); 200/200 path-evidence consistency.
- 57 unit assertions green post-folds.

## v2.46.0 (2026-07-30) — the last mile: the block is engine output

- `hooks/placement-resolve.sh` (UserPromptSubmit) runs the engine and hands the model the exact line to emit. The PLACEMENT block is no longer composed from imagination.
- READ-ONLY at prompt time: utterance-only evidence never mints. Minting a domain per novel phrasing would shred the tree in a day.
- Fixed two P1s found by dogfooding, not by tests: confidence was `best/total`, which returns 1.0 whenever one domain scores at all (the floor could never fire, I-P9 was dead code); and adjacency compared absolute vs relative paths as strings, so the strongest signal silently never fired.
- Confidence floor set from measurement (OQ-028-2): 0.45. Path evidence lands 0.70-0.99; a lone shared word lands 0.40 and now floor-holds at the ancestor.
- `tests/placement-demo.sh` — visual end-to-end demo of every surface.
- 84 assertions green.

## v2.45.0 (2026-07-29) — the placement engine: addresses are now computed

- `lib/placement_engine.py` — registry (domains/charters/placements), deterministic classifier, restructure ops, MECE report, bulk discovery scan.
- Addresses are COMPUTED and PERSISTED. Until now the block was hand-written text with nothing behind it.
- deepseek P1 folds: flock(2) not O_EXCL (a crashed agent can no longer wedge minting); append-only INDEX + CURRENT read tail-first; per-process seq nonce so identical re-placements cannot collide; adjacency weighted 10x above lexical overlap.
- Verified: MOVE re-mints 0 placement rows; 12 racing minters produce exactly 1 domain; scan of 323 real files derived a 46-node nested tree in 0.7s.
- Tests: 19 engine assertions + 38 gate/renderer + 27 simulation = 84 green.

## v2.44.1 (2026-07-29) — placement wiring + Stop floor

- `per-turn-discipline-prompt.sh` now emits PLACEMENT as block 6, reading the repo's live enforcement mode.
- `reset-turn-markers.sh` clears `placement-registered` each turn (own marker only; a peer session's is preserved).
- New `placement-stop-check.sh` closes the no-tool-turn hole; loop-guarded on `stop_hook_active`.
- Simulation: 27 end-to-end assertions across 8 lifecycle scenarios, all passing.

## v2.44.0 (2026-07-29) — placement: every unit of work gets an address

- ADR-028 lands in the plugin: new `per_turn_blocks.placement` (required, fleet-wide) — one Domain + one Charter stamped before work runs.
- Ships in **WARN** mode. `placement-gate.sh` logs and exits 0; auto-promotes to HARD after 50 compliant turns per repo. A new HARD gate on day zero would have deadlocked every install.
- COMPACT one-line render is the default shape; the ancestor tree renders only when a Domain or Charter was minted.
- Bash-mutation classifier is explicit (redirection checked before the read-only allowlist); repo-local kill-switch `.claude/placement-disabled`.
- Tests: `tests/unit/placement.test.sh` — 38 assertions, renderer + gate + classifier.

## v2.41.2 (2026-07-27) — marker reconciliation: scheme A wins, guards restored

- **Scheme B deleted.** `.claude/<name>-<sid>` flat-suffix removed from flow-gate / flow-stop-check / per-turn-discipline-prompt. `marker-lib` (`.claude/sessions/<sid>/<name>`) is the single marker authority.
- **Four guards restored** in `reset-turn-markers.sh`, dropped by the P1 rewrite (90→17 lines): empty-prompt, synthetic-turn, 3s burst, forensics. Without them every system-reminder wiped markers mid-turn — for single-session users too.
- **Adoption bridge**: `sutra_marker_has` adopts a legacy global into the session dir so reader/writer migration is order-independent and no stale install is bricked. Bounded — `sutra_marker_reset` now deletes the global twin, so an adopted marker cannot survive its turn.
- **Legacy clear is ownership-aware**: a peer session's stamped global marker is no longer deleted by another session's reset.
- **RETURN-trap bug fixed** in `lib/h-sutra-classify-and-write.sh`: the trap referenced a `local` var and fired on every later `source`, killing the caller under `set -u`.
- **Fail-open hardened**: every `marker-lib` source is guarded; a broken lib degrades the gate instead of failing the user's turn.

## v2.41.0 (2026-07-27) — Flow fires by construction

- **Root cause**: `per-turn-discipline-prompt.sh` wrote the whole per-turn contract to **stderr**. For UserPromptSubmit only **stdout** reaches the model, so the contract (incl. FLOW activation) never arrived. Now emitted as `hookSpecificOutput.additionalContext`.
- **Flow now fires hook-side**: the classifier already runs every turn; it now writes `.claude/flow-classified-<session>` itself. Model no longer has to remember.
- **Markers are session-scoped**: concurrent sessions in one repo were deleting each other's markers, causing spurious hard blocks. `reset-turn-markers.sh` now clears only its own session's.
- **`flow-gate-pass` logged**: the ledger recorded only failures, so fire-rate was unmeasurable. Passes now logged.
- **Bootstrap deadlock fixed**: `depth-marker-pretool.sh` no longer gates writes to the per-turn markers themselves (scoped list, not blanket `.claude/*`).

## v2.43.1 (2026-07-28) — guard-regression test

- **`hooks/reset-guard-test.sh`**: fails if the per-turn marker reset guards are deleted or weakened. Asserts synthetic-turn / empty-prompt / burst preservation, a control that a real prompt still clears, and fail-open when `marker-lib` is broken.
- Proven by negative control: GREEN on this build, RED (exit 1) on a reconstructed guard-less `reset-turn-markers.sh` — the refactor that collapsed it 90→17 lines and would have wiped markers on every system-reminder.

## v2.43.0 — 2026-07-28

**REMOVED — H-Sutra header Stop enforcement.**

- `hooks/h-sutra-enforce.sh` **deleted**; its `hooks.json` Stop registration removed. No block, no warning, no forced redo for a missing or malformed header, on any profile.
- **Survives:** the header as a convention (`/core:start` docs, `per-turn-discipline-prompt.sh` per-turn ask, `core:human-sutra` skill) and the 9-cell classification log rail — that rail is written by `per-turn-discipline-prompt.sh`, not by the deleted hook.
- **Dies with it:** `.enforcement/h-sutra-audit.jsonl` enforcement telemetry; the `SUTRA_HSUTRA_ENFORCE_DISABLED=1` and `~/.h-sutra-enforce-disabled` kill-switches (now inert).
- **Still HARD at Stop:** `per-turn-hard-gate.sh` (Input Routing, Depth, BLUEPRINT on mutating turns), `flow-stop-check.sh` (Flow, `profile=company`).
- `sutra-defaults.json`: `per_turn_blocks.human_sutra_header.enforcement = "convention_only"`. `/core:start` template no longer claims hard enforcement — re-run `/core:start` after updating.
- Stale comments in `per-turn-hard-gate.sh`, `flow-stop-check.sh` and `blueprint-check.sh` that referenced the deleted hook were corrected rather than left pointing at a missing file.

## v2.42.0 — 2026-07-28

**Text-first BLUEPRINT gate (#81) + profile-honoring Stop layers (#72).**

- **`blueprint-check.sh` v3 reads the emitted block, not a marker.** The gate had only ever read `.claude/blueprint-registered` while the contract said "emit the block" — so a correct, complete BLUEPRINT in the response could be HARD-blocked, and re-emitting it could never help. Cause of #68, the 2026-07-08 Testlify incident (which taught a Bash + `BLUEPRINT_ACK` bypass) and its 2026-07-27 repeat. v3 validates the block in the turn's response text; the marker is demoted to a per-turn cache the hook writes for itself. Validator ported from #73 with credit, plus parsing fixes for the canonical bulleted shape (`- Doing:`) and single-line `Steps: 1) … 2) …`.
- **PreToolUse scope narrows to foundational paths**, restoring the codex round-5 scoping the 2026-05-10 blanket SOFT→HARD flip erased. Ordinary files are floored at Stop by a new BLUEPRINT arm in `per-turn-hard-gate.sh`, armed only on turns that mutated a governed file (one redo, loop-safe). Supersedes #78's depth gate.
- **Foundational globs become configuration** — `per_turn_blocks.blueprint.foundational_paths` in `sutra-defaults.json`, overridable per repo via `blueprint_foundational_paths[]` in `.claude/sutra-project.json`. They were hardcoded to the Asawa repo layout, so on every other install the set was silently empty.
- **`h-sutra-enforce.sh` v8/v9 + `flow-stop-check.sh` honor `.profile`.** Case-insensitive `DIRECTION·VERB`; forced redo only at `profile=company`, warn + log otherwise. Fail-open: no config or no `jq` → warn.
- **Catalog drift fixed** — `marketplace.json` said 2.39.20 while source said 2.41.2. Both now 2.42.0; `test-validate-manifest-json.sh` green.
- Kill-switches unchanged: `BLUEPRINT_DISABLED=1` / `~/.blueprint-disabled`, `SUTRA_HSUTRA_ENFORCE_DISABLED=1` / `~/.h-sutra-enforce-disabled`, `PER_TURN_HARD_DISABLED=1` / `~/.per-turn-hard-disabled`.
- Pre-existing red suites carried unchanged from the parent commit: `test-codex-directive-detect.sh`, `test-codex-directive-gate.sh`.

## v2.40.0 — 2026-07-20

**D63 — per-turn governance stack goes HARD, fleet-wide.** The soft-nudge blocks (Flow / BLUEPRINT / H-Sutra / Structure-First) become contract + hook enforced. New `per-turn-hard-gate.sh` (Stop, transcript-inspecting, loop-safe) floors Input Routing + Depth on no-tool turns; new `codex-consult-gate.sh` (Depth ≥ 3 Edit/Write) degrades to pass without the codex binary; new `codex-consult-marker.sh` (PostToolUse) writes its satisfying marker on a real consult.
- **Contract + enforcement activate together:** `/core:start` template expanded 4 → 9 blocks; both new hooks stay silent until `/core:start` has written the contract (`sutra-project.json` gate) — no ambush of un-onboarded users.
- **Codex challenge (CHANGES-REQUIRED) folded:** fresh-install gate, line-anchored grep (defeats the token-mention spoof), the marker writer, honest ACK message, de-stickied `codex-unavailable`.
- Kill: `PER_TURN_HARD_DISABLED=1` / `CODEX_CONSULT_DISABLED=1` (+ `~/.` files). Founder direction D63, 2026-07-20.

## v2.39.16 — 2026-06-15

**D61 amendment — Flow fires via the INLINE block, not a Skill invocation.** The v2.39.14 contract ("invoke `core:flow` every turn") could not hold: no Claude Code hook can force a Skill on the first pass, so on no-tool turns the model skipped it. Flow now fires the way Input Routing fires — an INLINE FLOW block (literal text the model emits) on every input + markers written via the Write tool. The full `core:flow` Skill is the DEEP mode (substantive / multi-step / ambiguous work only).
- **Marker-persistence fix:** marker writes must use the Write tool — Claude Code rolls back sandboxed Bash writes to `.claude/`, which made `flow-gate` / `flow-stop-check` read stale state (block a classified mutation / force a spurious redo). SKILL.md + sutra-defaults now mandate it.
- Floors unchanged: `flow-gate.sh` (mutations) + `flow-stop-check.sh` (no-tool turns), HARD fleet-wide. `emission_mode` → `inline_block_every_turn_plus_skill_for_substantive`.
- True "fires by construction" (model cannot skip) requires the spine as CODE outside the model — the Native engine. Deferred. Founder direction D61 amendment, 2026-06-15.

## v2.39.15 — 2026-06-14

**D61 floor — `flow-stop-check.sh` (Stop event).** Forces a redo when `core:flow` did not fire on a turn (no `.claude/flow-classified` marker). This floors pure no-tool turns (a one-line answer, yes/no, chitchat) that PreToolUse gates cannot reach. HARD, fleet-wide (founder direction).
- **Loop-safe:** honors `stop_hook_active` — the first miss blocks (one forced redo); the re-invoked turn passes. A client can NEVER infinite-loop, even if a marker write fails. Net: every miss gets exactly one redo, then proceeds.
- Together with `flow-gate.sh` (floors mutations) this completes "Flow fires on EVERY input." Kill-switches shared: `FLOW_ACK=1` / `FLOW_DISABLED=1` / `~/.flow-disabled`.
- Founder direction D61, 2026-06-14 ("HARD fleet-wide now").

## v2.39.14 — 2026-06-14

**D61 — Flow FIRES full-manner on EVERY input.** `core:flow` now fires on every input — the complete six-stage spine, every TYPE — the way Input Routing / the H-Sutra header fire every turn. The firing is universal; it is NOT a downstream tool gate.
- Firing mechanism: `per-turn-discipline-prompt.sh` (UserPromptSubmit) now invokes the full `core:flow` Skill every turn; `sutra-defaults.json .per_turn_blocks.flow` emission_mode → `skill_invocation_always`. The v2.39.13 literal-text fast-path (trivial-turn collapse) is REMOVED — every input pays the full spine.
- `flow-gate.sh` stays a mutation backstop only (Edit/Write + Task/Agent). The brief WebSearch/WebFetch gating is REVERTED — gating is not how Flow fires (founder: "it is not web search gating; it is flow that should be fired").
- Cost optimization (cheaper head for trivial turns) explicitly DEFERRED by founder ("optimizations can be done later"). Kill-switches unchanged (`FLOW_ACK=1` / `FLOW_DISABLED=1` / `~/.flow-disabled`).
- Founder direction D61, 2026-06-14.

## v2.39.12 — 2026-06-14

**Flow gate HARD, fleet-wide.** `flow-gate.sh` now exits 2 (blocks) when an Edit/Write to a non-whitelisted path, or a Task/Agent dispatch, skipped `core:flow` classify+resolve — same enforcement shape as `input-classification-gate.sh` + `depth-marker-pretool.sh`.
- Escape hatches: `FLOW_ACK=1 FLOW_ACK_REASON='<why>'` (audit-logged), `FLOW_DISABLED=1`, `touch ~/.flow-disabled`.
- `reset-turn-markers.sh` now wipes `flow-classified/inner/type-resolved/closed` per-turn — fixes stale markers from a prior session silently satisfying the gate.
- Founder direction 2026-06-14; risk (heavier skill than a routing block) accepted over the company-profile-gated alternative.

## v2.39.11 — 2026-06-14

**Flow on EVERY input + fast-path; gate widened to Task/Agent.**

- `per_turn_blocks.flow.applies_to_turn_types` = all 5 types; Flow activates every turn (structure universality, D45).
- Cost-proportional: trivial input -> 1-step fast-path (classify->answer, Mode-1 atom); only substantive pays the full spine.
- `flow-gate.sh` widened to fire on Task/Agent dispatch (not just Edit/Write) — fixes the workflow/subagent gap.

## v2.39.10 — 2026-06-14

**Flow auto-activation — `core:flow` now fires per turn, gated by the classified TYPE.**

- Added `per_turn_blocks.flow` to `sutra-defaults.json` (the canonical per-turn surface); `per-turn-discipline-prompt.sh` now emits a FLOW-activation reminder every turn.
- After Input Routing + H-Sutra classify the TYPE, work-bearing turns (task / direction / new_concept, substantive question/feedback) invoke `core:flow`; trivial/conversational/read-only turns skip.
- SOFT (reminder + `flow-gate.sh` backstop). Kill-switch: `~/.per-turn-discipline-disabled`.

## v2.39.9 — 2026-06-14

**The Flow — end-to-end work-resolution spine, shipped as skills + a soft gate.**

- New skills: `core:flow` (orchestrator: classify -> resolve workflow type -> follow/construct -> inner-engine-on-every-step -> run atom -> close), `core:workflow-type-resolve` (FOLLOW vs CONSTRUCT, child->platform), `core:lens` (value<->axis generic engine), `core:cynefin` (certainty gate).
- New hook `flow-gate.sh` (PreToolUse, **SOFT** — always exit 0): nudges + logs when construct work skips the flow markers. HARD promotion (company profile) documented, not enabled. Test: 25/25 incl. never-exit-2.
- Canon: ADR-026 (guidance-first resolution) + ADR-027 (value<->axis single primitive).

## v2.39.7 — 2026-06-11

**`h-sutra-enforce` hook (v6) — stop false-firing on Skill-invoking turns.**

- `is_human_user()` now returns False for `isMeta:true` user rows. Skill invocations and stop-hook feedback are recorded as `role:user`/`isMeta:true` (no `promptSource`) — not human turns.
- v4/v5 counted them as human, so any turn invoking a Skill reset the turn boundary to the skill-injection row and checked the assistant's post-skill narration (no header) → spurious block.
- Reproduced + verified against a live transcript prefix: v5 blocks, v6 passes on the real header row.

## v2.39.6 — 2026-05-31

**Prompt-capture hook (UserPromptSubmit) — fleet L0.**

- New `hooks/capture-prompt.sh` appends every founder prompt as JSONL to the project's `holding/state/prompts/<YYYY-MM>.jsonl` (schema: ts, session_id, prompt).
- Lossless, non-blocking; kill via env `PROMPT_CAPTURE_DISABLED=1` or `~/.prompt-capture-disabled`. No network.
- Registered in `hooks/hooks.json` UserPromptSubmit after `per-turn-discipline-prompt.sh`.
- Promoted from Asawa-local L1 (was at `holding/hooks/capture-prompt.sh`); Asawa L1 copy retired same day.

## v2.39.5 — 2026-05-28

**`h-sutra-enforce` hook — actionable error on mis-cased headers.**

- Block branch now splits MALFORMED (bracket+middot but fails strict match — almost always Title-case/lowercase DIRECTION·VERB) from MISSING (no header).
- Malformed → "DIRECTION·VERB must be UPPERCASE" + canonical example. Was misreporting these as "header missing".
- Pass/block logic for valid headers unchanged (regression-tested). Audit + violations logs gain `reason_code`.

## v2.39.4 — 2026-05-13

**`prd-discipline` skill v2** — REFACTOR pass per superpowers:writing-skills TDD discipline.

- TDD baseline subagent at `.enforcement/skill-tests/2026-05-13-prd-discipline-baseline.md` wrote a Senior Expert Layer-B PRD WITHOUT loading the skill. Captured 5 named rationalizations.
- v2 plugs all 5: §1 +namespace-collision check + naming-with-alternatives · §3 +scale-undershoot surface · §4 +canon-typed-entity rule · §5 +TODO-is-not-an-alibi.
- 4 new rationalization rows + sharpened red flags + v2 testing-trail section.

## v2.39.3 — 2026-05-13

**Add `prd-discipline` skill** — product-document writing discipline.

- New skill at `skills/prd-discipline/SKILL.md` codifies 5 invariants: STRUCTURED · VISUAL FIRST · RESTRUCTURE-ON-BULK (D55 4-step) · CONNECTED (anchor cross-ref discipline) · GAP-SURFACING (TODO/Q markers, never fabricate).
- Composes with ADR-020 Layer-B Product Authoring Template (ADR-020 = WHAT sections; this skill = HOW to write/maintain them).
- Authored from R1-R11 Native PRD review evidence (codex+deepseek verdicts 2026-05-12 to 2026-05-13). Formal subagent TDD baseline pass queued as follow-up.

## v2.39.2 — 2026-05-13

**Remove 15-min hard cap on `codex-sutra` + `deepseek` skills** (founder D2026-05-13).

- `skills/codex-sutra/SKILL.md`: 900-s wrapper kill removed; replaced with SIGINT trap (founder Ctrl-C → SIGTERM/SIGKILL to whole process group). Heartbeat now fires every 10 min instead of one-shot at 10 min. Stall warn unchanged (5 min no-progress).
- `skills/deepseek/SKILL.md`: same poll-loop change. `curl --max-time 900` flag removed; DeepSeek API server-side timeout is the only network bound.
- `sutra-defaults.json`: `deepseek.limits.wall_seconds_hard_cap` set to `null`; `progress_warn_seconds` renamed to `heartbeat_interval_seconds`.
- Fail-closed tables: `Hard-cap timeout / reason=timeout / exit 124` rows replaced by `Founder interrupt (Ctrl-C) / reason=interrupted / exit 130`.
- Native canon refs updated: `sutra/os/native/impl-phases/phase-D-codex-review.md` + `sutra/os/native/hardstops/HS-7-codex-queue-stale.md` carry an amendment line — HS-7 itself is unchanged (it watches review-backlog health, not per-call duration).

Rationale: long-reasoning runs (`high`/`xhigh` effort on large diffs or design docs) were being killed before completion. Without a cap, founder retains the interrupt path via Ctrl-C; the wrapper still surfaces stall + heartbeat so silent hangs remain observable.

## v2.39.1 — 2026-05-13

**Cache-invalidating patch over v2.39.0.** Same content; version field was the only thing missing to propagate the housekeeping fixes (concise plugin.json description, /core:update reload reminder).

Lesson: any content change in a release artifact requires a patch-bump even without a feature change — marketplace cache keys on version, not content hash.

## v2.39.0 — 2026-05-13

**Anti-glaze-tone skill** — brutally honest, no-flattery register for founder↔Claude sessions.

- New skill at `marketplace/plugin/skills/anti-glaze-tone/SKILL.md`.
- 16 rules adopted (verify own work, lead with counterargument, banned glaze phrases, confidence levels, accuracy > approval). 5 rejected (preserves Founding Doctrine P0 + D51 caveman).
- Asawa+Sutra: auto-active via CLAUDE.md (commits `25a728b`, `76fdcd9`). T2/T3/T4 fleet: opt-in.
- Plugin description field collapsed from ~14KB accumulated narrative to ~227 chars; CURRENT-VERSION.md trimmed from 797 → 12 lines.
- `/core:update` now prints a `/reload-plugins` reminder.

Source: @aiedge_ Anti-Glaze System Prompt. Founder-approved composition 2026-05-12.

## v2.36.0 — 2026-05-12

**3-Layer Verification Stack + V2.2 L1 hook enforcement** (founder-direction trajectory across one session).

### Direction trajectory

- **"convert them into hard hooks"** — 6 SOFT hooks flipped HARD: `blueprint-check.sh` (was SOFT advisory on non-foundational), `input-classification-gate.sh` (HARD + marker contract bug fix — was reading `/tmp/asawa-input-classified-${SESSION_ID}` with no writer; now reads `.claude/input-routed`), `depth-marker-pretool.sh` (via `profile=company`), 4 Stop-hook `|| true` wrappers removed from `.claude/settings.json`. `reset-turn-markers.sh` now also wipes `.claude/blueprint-registered` (lifecycle gap closed). `operationalization-check` enabled in `asawa-holding/os/SUTRA-CONFIG.md`.
- **"all three (layered)"** — L1 BLUEPRINT per-step Verify (skill V2.1 block format with inline `Verify:` per Step) + L2 `PHASE-EXIT-VERIFY` method-registry row (convention only, no hook) + L3 `VERIFY-*` family (existing, convention only). 3-Layer Verification Stack documented in `BLUEPRINT-ENGINE.md` + `skills/workflow/SKILL.md` + `CLAUDE.md`.
- **"force it"** — V2.2 hook enforcement. `blueprint-check.sh` reads DEPTH from `.claude/depth-registered` and HARD-blocks D3+ Edit/Write when marker lacks `HAS_PER_STEP_VERIFY=1`.

### Codex review arc (4 rounds, final PASS)

| Round | Verdict | Action |
|---|---|---|
| R1 | CHANGES-REQUIRED (2P1+2P2) | Folded P2.1 (doc coherence) + P2.2 (L2 enforcement-status honesty) + partial P1.1 (depth-parse fail-closed). Accepted P1.2 (fleet hard-stop) as intentional forcing function. |
| R2 | CHANGES-REQUIRED (1P1) | R1 regex `^DEPTH=[0-9]+` still parsed `DEPTH=3garbage` as `3`. Folded with whitespace-boundary `^DEPTH=[0-9]+([[:space:]]|$)`. |
| R3 | CHANGES-REQUIRED (1P1) | R2 boundary still parsed `DEPTH=3 junk`, `DEPTH=3<TAB>garbage`, `DEPTH=3 TASK=`. Folded with strict 2-regex full-line shape validation. |
| **R4** | **PASS** (0 findings) | "Both accepted shapes fully anchored. Old boundary-only acceptance problem is gone." |

### Final hook regex (V2.2 R3-fold)

```bash
# Form A — canonical 3-token single-line per CLAUDE.md marker spec
grep -E '^DEPTH=[0-9]+[[:space:]]+TASK=[^[:space:]]+[[:space:]]+TS=[0-9]+$'
# Form B — multi-line 1-token fallback
grep -E '^DEPTH=[0-9]+$'
# Anything else → DEPTH empty → integer-shape check → D5 fail-closed → block
```

12-scenario smoke test all PASS (4 fail-closed cases + 4 canonical/multi-line accepts + 4 regression).

### Breaking change

Every D3+ Edit/Write across fleet HARD-blocks unless `.claude/blueprint-registered` carries `HAS_PER_STEP_VERIFY=1` + valid `DEPTH=N` marker. Recovery is 1 tool-call cycle (error message shows fix). Bootstrap pattern documented in memory: write markers via Bash before first Edit/Write of every turn — `depth-marker-pretool.sh` only matches `Edit|Write` tools, not `Bash`.

### Deferred

- L2 (`PHASE-EXIT-VERIFY`) hook enforcement — requires text-scan of model response (different architecture from marker-check), not in scope.
- L3 (`VERIFY-*`) hook enforcement — task-shape dependent, stays convention-only.
- 5 charter/engine/protocol files lacking `## Operationalization` section (HUMAN-SUTRA-LAYER, SUTRA-ENGINE, HUMAN-SUTRA-ENGINE, NATIVE-ENGINE, PROTOCOLS) — backfill is a separate project.

### Files changed

Sutra: `marketplace/plugin/hooks/{blueprint-check,input-classification-gate,reset-turn-markers}.sh`, `marketplace/plugin/skills/blueprint/SKILL.md`, `marketplace/plugin/skills/workflow/SKILL.md`, `os/engines/BLUEPRINT-ENGINE.md`, `os/engines/method-registry.jsonl`, `.claude-plugin/plugin.json`, `CURRENT-VERSION.md`, `CHANGELOG.md`.
Asawa: `.claude/settings.json`, `.claude/sutra-project.json`, `os/SUTRA-CONFIG.md`, `CLAUDE.md`, `sutra/` submodule pointer.

## v2.35.3 — 2026-05-09

**Layer-2 bug fix on the same hook: `reset-turn-markers.sh` stdin handling. v2.35.2 fixed event registration; v2.35.3 fixes the stdin double-read that still made every real turn skip.**

### What v2.35.2 fixed (recap)

v2.35.2 moved registration from `Stop` → `UserPromptSubmit`. Correct event.

### What v2.35.2 missed

Even on the correct event, the script's first executable line:

```bash
PROMPT=$(jq -r '.prompt // empty' 2>/dev/null)
```

`jq` reads stdin inside the `$(...)` substitution. Under Claude Code's actual `UserPromptSubmit` payload shape, this returned EMPTY for `.prompt` on real founder turns. So every real turn STILL hit the synthetic-skip branch (`case "$PROMPT" in "")`) and never reached the `rm -f` block.

### Evidence (forensic)

`grep -E "markers-cleared|reset-skipped" routing-misses.log` showed ALL recent UserPromptSubmit hits logged `reset-skipped-empty-prompt` — zero `markers-cleared`. Same pathology as the v2.35.2 bug target, different cause.

Founder live diagnostic (2026-05-09):
- `.claude/structure-first-active` marker mtime 3+ minutes old (carried across turns)
- All recent routing-misses.log entries: `reset-skipped-empty-prompt`
- Root cause: `jq` consumed stdin in `$(...)`; under Claude Code's actual payload format, returned empty

### The fix

Capture stdin once into a variable, parse from variable:

```bash
STDIN_RAW="$(cat 2>/dev/null)"
PROMPT=$(printf '%s' "$STDIN_RAW" | jq -r '.prompt // empty' 2>/dev/null)
```

Plus instrumentation — on every skip-empty event, log `stdin_bytes` + first-200-char head so future regressions are observable.

### Verification

| Gate | Result |
|---|---|
| `bash -n reset-turn-markers.sh` | PASS |
| `echo '{"prompt":"hi"}' \| bash reset-turn-markers.sh` → marker removed | PASS |
| `echo '' \| bash reset-turn-markers.sh` → logs `{stdin_bytes:0,stdin_head:""}` | PASS |
| Live UserPromptSubmit during release session → `markers-cleared` event in routing-misses.log | PASS (observed) |

### Versions

`2.35.2` → `2.35.3` (`.claude-plugin/plugin.json` + `.claude-plugin/marketplace.json` + `hooks/reset-turn-markers.sh`).

### D55 status

D55 `structure-first-reminder.sh` dedupe-per-turn semantics now functional fleet-wide. Per-turn marker reset works as documented in CLAUDE.md Marker Lifecycle.

---

## v2.35.2 — 2026-05-09

**Major bug fix: `reset-turn-markers.sh` registration moved Stop → UserPromptSubmit. Per-turn marker discipline was silently broken fleet-wide; ALL per-turn markers persisted entire sessions instead of clearing per turn.**

### The bug

`hooks/hooks.json` registered `reset-turn-markers.sh` on the **Stop** event. The script body, however, was designed for **UserPromptSubmit** — its first executable line is:

```bash
PROMPT=$(jq -r '.prompt // empty' 2>/dev/null)
```

`.prompt` only exists in `UserPromptSubmit` event stdin. `Stop` event stdin has `.stop_hook_active`, `.session_id`, etc. — but **no `.prompt` field**. So every Stop fire returned empty PROMPT, fell into the case branch that treats empty prompt as a "synthetic turn", logged `reset-skipped-empty-prompt`, and exited without clearing any markers.

### Impact

| Marker | Wiped between turns? |
|---|---|
| `.claude/depth-registered` | NO (was supposed to per CLAUDE.md Marker Lifecycle) |
| `.claude/input-routed` | NO |
| `.claude/build-layer-registered` | NO |
| `.claude/sutra-deploy-depth5` | NO |
| `.claude/depth-assessed` | NO |
| `.claude/structure-first-active` (new in v2.35.0) | NO |

Result: any hook that dedupes via per-turn markers (including the new D55 `structure-first-reminder`) emitted ONCE per session instead of once per turn. `per-turn-discipline-prompt.sh` may have been similarly affected for its dedupe logic.

### Evidence — routing-misses.log forensic

A representative sample from `holding/state/.../routing-misses.log` shows hundreds of `reset-skipped-empty-prompt` events and **zero** `markers-cleared` events. The script ran every turn but never did its job.

### The fix

`hooks/hooks.json` — `reset-turn-markers.sh` moved from `Stop[0].hooks[0]` to `UserPromptSubmit[0].hooks[0]` (placed FIRST in the UserPromptSubmit chain so subsequent hooks see fresh marker state).

Why first: `per-turn-discipline-prompt.sh` and other UserPromptSubmit hooks may read or assume specific marker state. The reset must precede them.

### Why this matches the script's design

- Script header comment: `"UserPromptSubmit hook — clears per-turn routing/depth markers..."`
- Script body: synthetic-turn case patterns (`*"<system-reminder>"*`, `*"<local-command-caveat>"*`, `*"READ-BEFORE-EDIT REMINDER"*`) are all things that appear in `UserPromptSubmit` prompt content, never in `Stop` stdin
- `holding/CLAUDE.md` Marker Lifecycle section: "Wiped only by `reset-turn-markers.sh` on `UserPromptSubmit`"

All three sources said UserPromptSubmit. Only `hooks.json` said Stop. That's the drift.

### When did this regress

Unknown without git archaeology on hooks.json. Could have been the original registration (bug from day 1) or moved later. Out of scope for this hotfix; surfacing the question here for future blame-driven cleanup.

### Discovery path

Founder relaunched a v2.35.0 session to test D55 visibility. D55 reminder failed to visibly fire. New-session diagnostic traced to `.claude/structure-first-active` marker mtime persisting from prior turn (3+ minutes old). `routing-misses.log` showed `reset-skipped-empty-prompt` was the only event reset-turn-markers had been emitting. Root cause: event-registration mismatch.

### Versions

`2.35.1` → `2.35.2` (`.claude-plugin/plugin.json` + `.claude-plugin/marketplace.json` + `hooks/hooks.json`).

### Note on D55 verify state

D55 `structure-first-reminder.sh` install was correct since v2.35.0. v2.35.1 fixed an unrelated permission bug. v2.35.2 now fixes the dedupe-persistence bug that prevented the D55 reminder from being visible across consecutive turns. Real-runtime visibility verification (founder makes tool call in v2.35.2+ session → log row with real fields → reminder visible turn-to-turn) is the final outstanding D55 check.

---

## v2.35.1 — 2026-05-09

**chmod +x fix for `hooks/session-token-snapshot.sh` — pre-existing bug surfaced in v2.35.0 install logs.**

### What changed

`marketplace/plugin/hooks/session-token-snapshot.sh` was tracked at git mode `100644` (non-executable). Every cache install since at least v2.34.0 propagated the non-exec bit. The result: SessionStart hook failed silently (non-blocking) on every session start fleet-wide for weeks — log line `SessionStart:startup hook error / Failed with non-blocking status code: ... Permission denied` appeared but the harness kept going, so nobody noticed until founder relaunched a session into v2.35.0 and read the startup output.

Fix is a one-line `git update-index --chmod=+x marketplace/plugin/hooks/session-token-snapshot.sh` — file now ships at mode `100755`.

### Survey result

`find sutra/marketplace/plugin/hooks -name "*.sh" ! -perm -u+x` returned exactly **1 file** (the one fixed). All other 72 `.sh` files in `hooks/` source are correctly executable. No other ship-stoppers in source `bin/` or `scripts/` either (one stray `.pyc` in `scripts/__pycache__/` — gitignore territory, not a release blocker).

### Why a patch bump, not a v2.36.0

This is a true bug fix — file mode metadata correction, no functional code changes, no API/behavior change. Patch semantics apply.

### Note: D55 still pending real-runtime verification

D55 `structure-first-reminder.sh` is correctly installed in v2.35.0 cache (registered in `hooks/hooks.json` PreToolUse[0], file mode `100755`). At time of writing, the new session that picked up v2.35.0 had not yet executed any model-side tool calls (only `/doctor` and a user message), so the hook has had no opportunity to fire. v2.35.1 is unrelated to that pending verification — D55 verify is a separate task that completes when the next real tool call in a v2.35.1+ session writes a row to `holding/hooks/hook-log.jsonl` with non-`"unknown"` `tool` + `session` fields.

### Versions

`2.35.0` → `2.35.1` (`.claude-plugin/plugin.json` + `.claude-plugin/marketplace.json`).

---

## v2.35.0 — 2026-05-09

**D55 Structure-First Default + Restructure-on-Add — hard enforcement hook fires on every tool call. Fleet-wide.**

Founder direction 2026-05-09: "Make sure by default there is structuring applied everywhere whenever you go about doing something. And then make sure that when we add new things, you structure the existing things with the new things and see if there are simplifications required. Make this as a hard. This code which has to run on every command."

### What changed

1. **NEW `hooks/structure-first-reminder.sh`** — PreToolUse hook (no matcher = every tool call). Emits two-clause reminder to stderr once per founder turn (dedupe via per-turn marker `.claude/structure-first-active`). Audit-logged to `holding/hooks/hook-log.jsonl`. Fail-open exit 0 (soft guidance per D40 hook-injects-prompt caveat).

2. **`hooks/hooks.json`** — `structure-first-reminder.sh` added to the existing PreToolUse no-matcher block alongside `feedback-auto-override.sh`. Fires before every Read/Edit/Write/Bash/Task/MCP/WebFetch/WebSearch tool call.

3. **`hooks/reset-turn-markers.sh`** — `.claude/structure-first-active` added to the per-turn `rm -f` list so the dedupe marker wipes on every `UserPromptSubmit`, allowing the reminder to re-fire at the start of each new founder turn.

### Two clauses (the D55 direction)

- **Clause 1 — Structure-First Default**: structure is the default shape of every action, not output-time polish. Tables > prose for ≥3 comparable rows. Numbers > adjectives; progress bars for scores. Decisions in ASCII-boxed callouts (no unicode box-drawing). Impact + Effort columns on every task list. Applies action-time, not only at output.

- **Clause 2 — Restructure-on-Add**: adding ANY new thing (file, section, direction, protocol, hook, skill, dep) fires four mandatory steps — **Survey** existing structure the new thing touches → **Reorg** new+existing into one coherent shape → **Simplify** (dedupe, merge, delete redundancy) → **Surface** in turn output what was added/restructured/simplified/deleted.

### Kill-switches

- Per-session: `touch ~/.structure-first-disabled` (or `~/.sutra-defaults-disabled` for all D40+D55 defaults).
- Per-call: `STRUCTURE_FIRST_ACK=1 STRUCTURE_FIRST_ACK_REASON='<why>' <cmd>` — audit-logged.
- Permanent revoke: founder utterance "stop structure-first" / "drop D55" → revert for that session; permanent removal is a follow-up commit.

### Verification gap recognized

The prior source-side commit (`sutra 888b790`, 2026-05-09 earlier) shipped the hook + registration but did NOT bump the plugin version. As a result the runtime plugin cache (`~/.claude/plugins/cache/sutra/core/2.34.0/`) never picked up the hook — PreToolUse fired without it for the rest of that session. Verified-by check in the originating BLUEPRINT covered source-side artifacts (file present, hook registered, smoke test runs) but not runtime-side (real PreToolUse calls the hook). v2.35.0 closes the gap: this version bump triggers a fresh cache pull on `/plugin update sutra@core`. Asawa memory `feedback_verify_before_commit.md` updated to require **runtime test** (new session + real tool call + log inspection) on any hook/skill/plugin ship.

### Asawa-side governance (separate repo)

- `asawa-holding/holding/FOUNDER-DIRECTIONS.md` §D55 — full direction-of-record (entry landed in asawa-holding `104b037`).
- `asawa-holding/CLAUDE.md` Core Behaviors — D55 bullet alongside D51/D52/D53.
- `asawa-holding/sutra/CLAUDE.md` Inherited Governance — D55 section so Sutra sessions load it at startup.
- Memory `feedback_structure_first_d55.md` + `MEMORY.md` row.

### Fleet propagation

T2 (DayFlow/Billu/Paisa/PPR/Maze), T3 (Testlify/Dharmik), T4 fleet receive the hook on next `/plugin update sutra@core` + session restart. Without the version bump in this release, those installs would stay on v2.34.0 forever. D33 client firewall preserved — pull-model distribution, no push.

### Versions

`2.34.0` → `2.35.0` (`.claude-plugin/plugin.json` description + version field). Marketplace registry refresh follows on push.

---

## v2.32.0 — 2026-05-04

**Permission posture realigned to catastrophic-only across Bash/MCP/Web/Task. Closes ~95% of remaining prompt friction; catastrophic floor preserved.**

Founder direction 2026-05-04: "do it" — unify permission posture. Bash already catastrophic-only since v2.6.1; MCP (v2.17) was prompts-on-all-mutations; WebFetch/WebSearch/Task/NotebookEdit had no rule at all (always prompted). Three actors, three different trust postures, same threat model — the asymmetry was legacy from gates being drafted in isolation.

### What changed

1. **`hooks/permission-gate.sh`** — dispatch case-statement now covers `WebFetch`, `WebSearch`, `Task`, `NotebookEdit` in addition to `Bash|Write|Edit|MultiEdit|mcp__.*`. WebFetch/WebSearch route to the new `_match_web()` helper (calls `lib/web_trust_mode.py`); Task auto-approves with `task-auto-approve` decision basis (subagent inherits hooks deterministically per 2026-04-24 empirical verification); NotebookEdit folded into the existing `Write|Edit|MultiEdit` branch and reuses `_match_first_time_edit` (same prompt-list as Edit/Write).

2. **`lib/web_trust_mode.py`** — NEW. Reads PermissionRequest JSON on stdin, classifies the URL, prints `{"prompt": <bool>, ...}`. Auto-approves public http(s) URLs. Prompts on: `localhost`/`ip6-localhost`/`ip6-loopback`, IP addresses that resolve as loopback/private/link-local/multicast/reserved (covers `127.0.0.0/8`, `0.0.0.0`, `::1`, `fc00::/7`, `fe80::/10`, `169.254.0.0/16` cloud metadata, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), and non-http schemes (`file://`, `ftp://`, `gopher://`, `dict://`, `ldap://`, `tftp://`, `jar://`). WebSearch auto-approves unconditionally (no URL involved).

3. **`lib/mcp_trust_mode.py`** — REWRITTEN. v2.17 rule was "auto-approve only read verbs; everything else prompts" with a per-vendor mutator denylist on top. New rule: auto-approve every MCP tool EXCEPT (a) catastrophic verb tokens (`delete`/`destroy`/`drop`/`purge`/`wipe`/`truncate`/`eradicate`/`expunge`/`uninstall`/`deauthorize`), (b) bulk/mass mutators (`bulk_*`/`batch_modify`/`batch_delete`/`mass_*`/`apply_labels`/`bulk_label`), (c) per-vendor explicit catastrophes (Playwright `browser_run_code_unsafe` + `browser_evaluate` for JS execution; Gmail `_forward_` for data exfil; Drive `move_to_trash` + `_trash_` as irreversible-without-restore). Routine create/update/send (Slack send-message, Gmail create-draft, Calendar create-event, Atlassian createJiraIssue, HubSpot manage_crm_objects, Apollo *_create, Drive create_file, Playwright browser_click/type/navigate, etc.) now auto-approve.

4. **`hooks/hooks.json`** — PermissionRequest matcher expanded from `Bash|Write|Edit|MultiEdit|mcp__.*` to `Bash|Write|Edit|MultiEdit|NotebookEdit|mcp__.*|WebFetch|WebSearch|Task`.

5. **`PERMISSIONS.md`** + **`sutra/os/charters/PERMISSIONS.md`** — Tier 3 ceiling amended: removed "Any network call other than `sutra push` (opt-in)" line (replaced by Web Trust Mode deny-list at Tier 1.9). Added Tier 1.7 amendment (MCP catastrophic-only rule, supersedes v2.17 read-allowlist + mutator-prompt). Added Tier 1.9 (Web Trust Mode — WebFetch/WebSearch). Added Tier 1.10 (Task subagent dispatch + NotebookEdit fold). Audit trail entry for v2.32.0 in plugin manifest.

6. **`tests/permission-gate-test.sh`** — added cases for WebFetch public/loopback/private/metadata/non-http, WebSearch unconditional allow, Task allow, NotebookEdit project file vs `.env`, MCP slack_send_message/Gmail create_draft/Playwright browser_click now ALLOW (was EMPTY in v2.17), MCP Gmail delete_thread + Playwright browser_run_code_unsafe still EMPTY (catastrophic).

### Threat model rationale

Single trusted local operator threat model already governs Bash (the most powerful tool surface). MCP and Web inherit the same posture under the same threat model. Catastrophic floor preserved: deletes, code execution, cloud metadata access, private network scanning, force-push, sudo, fetch-and-exec, infra CLI mutations, recursive deletes outside safe-paths, and credential file writes all still prompt.

### Versions

`2.31.0` → `2.32.0` (`.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `sutra-defaults.json`).

---

## v2.31.0 — 2026-05-04

**backfill-helper.sh known-values lookup for cap-001..011 + version-archaeology drift fix.**

Per codex 2026-05-04 final-push consult ADVISORY: "Best next chunk: TBD field completion for cap-001..011, then stop." Closes the only remaining tractable D43 follow-up that's evidence-producing in 1-2 hours.

### What changed

1. **`sutra/marketplace/plugin/scripts/backfill-helper.sh`** — added `KNOWN_VALUES` lookup table for cap-001..011 (existing Bucket A shipping disciplines). For each cap, fills `surface` / `artifact_path` / `charter` / `activation_surface` / `release_vehicle` / `released_in` / `version_introduced` / `tests` from canonical paths. Bucket A entries also populate `threat_model` + `telemetry_coverage` + `audience` + `distribution_scope` + `promotion_proofs.{activation_proof, test_proof, release_proof, canonical_path_exists}` from known data. Records for cap-100..117, cap-200..204, cap-300..305 still get `TBD-NEEDS-BACKFILL` placeholders (those need real research).

2. **`holding/CAPABILITY-MAP-records.md`** (Asawa-side regenerated) — cap-001..011 now fully field-populated. Phase 2 strict gate violations dropped 30 → 19 (the 19 are cap-100..107 + Bucket B + Bucket C). Phase 1 still PASSES (0 missing/orphan records).

3. **`sutra/CURRENT-VERSION.md`** — prepended a v2.30.0 (HEAD) wayfinder block summarizing the v2.21.0 → v2.30.0 release stream as a single-day D43 charter resume series. Prior v2.25.0 narrative preserved below.

4. **`.claude-plugin/plugin.json` description** — prepended v2.30.0 wayfinder; prior v2.25.0 description preserved below for archaeology.

5. **`.claude-plugin/marketplace.json` plugins[0].description** — same wayfinder prepend.

6. **Versions**: `2.30.0` → `2.31.0` (plugin.json, marketplace.json).

### Why version-archaeology drift mattered

Codex's batch review caught: "[CURRENT-VERSION.md still says v2.25.0]; plugin.json is 2.30.0 but description still starts with v2.25.0; marketplace catalog synced to 2.30.0 but description also stale." Documentation risk after 10 releases in one day; not runtime-breaking but operator-confusing.

### Codex stop signal

This release closes (a) from codex's prioritization. Next chunk requires explicit founder direction per codex stop-signal ("Require founder direction before any new cap-100..107 build, D40 G6 rewire, or any work whose acceptance depends on fresh eval data"). Autonomous push terminates here.

---

## v2.30.0 — 2026-05-04

**4 D43 CSM tools promoted L1→L0 — capability-audit.sh + backfill-helper.sh + csm-registry-diff-gate.sh + csm-classification-pretooluse.sh now plugin-canonical (closes 2026-06-01 promotion deadline 28 days early).**

Per codex 2026-05-04 batch review explicit guidance: "your future promotion of the classification hook should copy [the existing D38 promotion wave's] relative-path handling and registration shape." This release promotes all 4 D43 CSM tools at once.

### What this delivers

D43 capability-axis tooling moves from Asawa-only `holding/` (L1 staging) to plugin-shipped `sutra/marketplace/plugin/{scripts,hooks}/` (L0 fleet). Every plugin install now carries:

- **`scripts/capability-audit.sh`** — 4-state matrix audit (R/P/A/C + Status column)
- **`scripts/backfill-helper.sh`** — generates 40 YAML records from CSM table
- **`scripts/csm-registry-diff-gate.sh`** — Phase 1/2 strict gate (warn/strict-phase1/strict-phase2/report)
- **`hooks/csm-classification-pretooluse.sh`** — at-creation soft-warn for new plugin source files

### Asawa-mode gate (L0-fleet-safe)

Each tool now silently `exit 0` on T4 (no `holding/CAPABILITY-MAP.md`):

```bash
ROOT="${ROOT:-${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}}"
[ -f "$ROOT/holding/CAPABILITY-MAP.md" ] || exit 0
```

The tools only activate when `CAPABILITY-MAP.md` is present (Asawa T1 only); T4 fleet receives them as no-ops. Asawa governance remains intact; T4 surface is the `/sutra-capability` skill (v2.27.0).

### What changed under the hood

- **`sutra/marketplace/plugin/scripts/`** — 3 new files (capability-audit.sh, backfill-helper.sh, csm-registry-diff-gate.sh). Hardcoded `ROOT="/Users/abhishekasawa/..."` removed; replaced with `CLAUDE_PROJECT_DIR` + `git rev-parse` fallback.
- **`sutra/marketplace/plugin/hooks/csm-classification-pretooluse.sh`** — new file (already had Asawa-mode gate by design).
- **`hooks/hooks.json`** — `PreToolUse[Edit|Write|MultiEdit]` matcher gains `csm-classification-pretooluse.sh` entry. Activation-wired.
- **`.claude-plugin/plugin.json`** — `2.29.0` → `2.30.0`.
- **`.claude-plugin/marketplace.json`** — `2.29.0` → `2.30.0`.

### Asawa-side (separate Asawa commit)

The 4 originals at `holding/{scripts,hooks}/` become path-relative shims that `exec` the plugin canonical. Retire-by 2026-06-01. Path-relative resolution (script's own `__dirname` → `../..` → project root) avoids CLAUDE_PROJECT_DIR brittleness when invoked from submodule context.

### Verification

- 3 plugin-canonical scripts run successfully from project root with `CLAUDE_PROJECT_DIR=/Users/abhishekasawa/Claude/asawa-holding`.
- 3 plugin-canonical scripts silently `exit 0` from `/tmp` (T4-mode simulation).
- 3 holding/ shims correctly re-`exec` plugin canonical and emit identical output.
- 1 hook (csm-classification-pretooluse) WARNs on new fake plugin source path via shim.

### Codex

Pre-shipped batch-review guidance (2026-05-04) folded directly. Coexistence with v2.25.0 D38 L1→L0 wave verified — no conflict (orthogonal moves; existing `build-layer-check.sh` + `hooks.json` matcher patterns followed).

---

## v2.29.0 — 2026-05-04

**cap-118 soft post-response lint hook ships — closes the lint follow-up codex flagged when cap-114 split landed in v2.28.0.**

Per codex 2026-05-04 cap114-split-consult ADVISORY: cap-118 (`no_invented_human_ops_mechanisms`) needs a soft post-response lint to evidence-build toward full `shipping`. Schema landed in v2.28.0; this release wires the runtime detection.

### What this delivers

A Stop-event hook that scans the last assistant response in the transcript for codex-specified patterns indicating proposals of human-ops mechanisms (departments, weekly reviews, standups, manual KPI tracking, etc.). Soft-warn only — never blocks Stop event; never disrupts founder workflow.

### Design (codex stability fold)

- **Composite signal**: warn only when **≥2 distinct patterns** hit (single hits too noisy; reduces false-positive training-effect that codex flagged for the gate).
- **Log to JSONL by default**: writes to `.enforcement/cap118-lint.jsonl`. Stderr emission opt-in via `LINT_VERBOSE=1` env. Prevents founder fatigue while accumulating evidence for the 100-turn audit threshold.
- **Allowlist heuristics**:
  - Skip lines starting with `>` (markdown quote) or containing `said:` / `wrote:` (attribution).
  - Skip if `existing` / `already` / `currently` / `previously` / `legacy` / `deprecated` / `established` / `in place` appears within ~80 chars of the pattern (describing reality, not proposing).
  - Skip if `do not` / `don't` / `avoid` / `never` / `stop` / `reject` / `forbid` appears within ~80 chars (critique-of-mechanism, not proposing).

### Verification (3 scenarios pre-commit)

- 3-pattern proposal text → LOGS + verbose stderr (works as designed).
- Existing-reality description with `already` marker → silent (allowlist correctly fires).
- Single pattern hit → silent (composite signal correctly enforces ≥2 threshold).

### What changed under the hood

- **`sutra/marketplace/plugin/hooks/csm-cap118-lint.sh`** (new, ~110 LOC). Stop-event hook. Reads `transcript_path` from Claude Code Stop payload, extracts last assistant text via `jq`, scans 8 codex-specified patterns with allowlist heuristics, logs hits to JSONL.
- **`hooks/hooks.json`** — `Stop[0].hooks` array gains entry for the lint with timeout=3s. Now 14 entries total (was 13).
- **`.claude-plugin/plugin.json`** — `2.28.0` → `2.29.0`.
- **`.claude-plugin/marketplace.json`** — `2.28.0` → `2.29.0`.

### Status path for cap-118

Schema-only `shipping (policy-visible)` (v2.28.0) → schema + soft lint `shipping (policy-visible)` (this release) → full `shipping` post 100-turn audit + <5% false-positive rate (codex evidence bar).

### Kill-switches

`CSM_CAP118_LINT_DISABLED=1` env or `~/.csm-cap118-lint-disabled` file. `LINT_VERBOSE=1` enables stderr emission.

### Codex

Pre-shipped consult ADVISORY (2026-05-04) folded directly. All design choices (composite signal threshold, allowlist heuristics, log-not-stderr default) anchored to codex's stability + false-positive-aversion advice.

---

## v2.28.0 — 2026-05-04

**cap-114 split — `no_fabrication` (cap-114) + `no_invented_human_ops_mechanisms` (cap-118) ship as separate plugin-canonical schemas (D43 follow-up).**

Per codex 2026-05-04 cap114-split-consult ADVISORY (verdict file `.enforcement/codex-reviews/2026-05-04-cap114-split-consult.md`). Fold:

1. **cap-114 renamed `no_fabrication`** — covers attribution/paraphrase + factual grounding (not just filesystem facts per codex). Status `proposed (DEFER)` → `shipping (policy-visible)`.

2. **cap-118 NEW `no_invented_human_ops_mechanisms`** — codex specifically rejected the original "no_unsupported_operational_capacity_claims" name as bleeding back into truthfulness. New name draws clean boundary: cap-114 = "is this claim true / grounded?", cap-118 = "is this proposing forbidden human-ritual structure?".

### What this delivers

`sutra-defaults.json` v2.28.0 adds two top-level keys (codex confirmed top-level placement vs nested under output_discipline / consult_policy — the rules govern proposal *content* across all turns, not response shape):

```
.no_fabrication                       (cap-114) — truthfulness/attribution
.no_invented_human_ops_mechanisms     (cap-118) — no human-ritual proposals
```

Each schema entry carries:
- `rule` — declarative behavior rule
- `applies_to` + `not_applies_to` — scope boundary (codex P0)
- `examples_good` (3 each) + `examples_bad` (3 each) — codex required 3-5
- `evidence_for_full_shipping` — what unlocks full `shipping` from `policy-visible`
- `coverage_note` — explicit policy-visible caveat per codex
- `enforcement: convention_only` (cap-114) / `convention_only` + planned soft lint (cap-118)
- `cap_id` cross-reference to CAPABILITY-MAP.md

### Why no hooks (yet)

- **cap-114**: schema-only. Hard hook = theater (codex: "untestable structurally without LLM-judge eval").
- **cap-118**: schema-first; soft post-response lint **deferred to follow-up commit**. Codex specified lint patterns (`department`, `weekly review`, `standup`, `manual KPI`, `every Friday`, `appoint an owner`, etc.) and allowlist contexts (quoting founder verbatim, describing existing infrastructure, critique-of-existing-mechanism).

### Status path

Both promoted `proposed (DEFER)` → `shipping (policy-visible)`. Full `shipping` requires:
- cap-114: claim-extraction or LLM-judge eval on H-Sutra log ≥100 turns. Grep-verifiable audit alone insufficient.
- cap-118: 100-turn audit + soft lint with <5% false-positive rate. Reachable earlier than cap-114 because violation class is narrower and structurally detectable.

### What changed under the hood

- **`sutra-defaults.json`** — 2 new top-level entries (~50 lines schema each).
- **`.claude-plugin/plugin.json`** — `2.27.0` → `2.28.0`.
- **`.claude-plugin/marketplace.json`** — `2.27.0` → `2.28.0`.

### CSM impact (Asawa-side)

`holding/CAPABILITY-MAP.md` cap-114 row updated: status `proposed (DEFER)` → `shipping (policy-visible)`; new cap-118 row added with same status. Notes reference codex consult. capability-audit.sh DISCIPLINES_BACKLOG config updated to point at new schema paths.

### Codex

Pre-shipped consult ADVISORY folded directly. All 5 codex prerequisites (final names, examples, scope boundaries, status path, cap-118 lint deferred) addressed.

---

## v2.27.0 — 2026-05-04

**`/sutra-capability` skill ships — T4 fleet's on-demand CSM digest (D43 Layer 4, CSM TODO #3).**

Per CSM TODO #3 (deadline 2026-06-01). Asawa CEO sessions get the SessionStart banner (v2.21.0); T4 fleet gets this skill — invoke `/sutra-capability` (or ask "what does this Sutra plugin ship?") and Claude emits a compact ASCII-table digest of capabilities grouped by category (per-turn blocks, output discipline, governance disciplines, enforcement hooks, backlog).

### What this delivers

For T4 fleet: visibility into the capability surface without needing access to Asawa's `holding/CAPABILITY-MAP.md`. The skill reads `${CLAUDE_PLUGIN_ROOT}/sutra-defaults.json` + `skills/` + `hooks/hooks.json` + `plugin.json` and assembles the digest from what's actually installed — no hardcoded list, no separate manifest to keep in sync.

### What changed

- **`sutra/marketplace/plugin/skills/sutra-capability/SKILL.md`** (new, ~80 lines). Frontmatter description triggers on capability/CSM/skills/hooks queries + literal `/sutra-capability` invocation. Body instructs Claude to read 4 plugin files and emit the digest using ASCII tables (no unicode box-drawing per `[Terminal box formatting]`).
- **`.claude-plugin/plugin.json`** — `2.26.0` → `2.27.0`.
- **`.claude-plugin/marketplace.json`** — `2.26.0` → `2.27.0`.

### Coverage caveat baked in

Per codex 2026-05-04 ADVISORY #4: skill output explicitly distinguishes:
- `shipping` (Bucket A, runtime-enforced) vs
- `shipping (policy-visible)` (Bucket A, schema declared, behavior not verified) vs
- `proposed` (not yet shipping) vs
- `DEFER` (cap-114, awaiting split consult).

Founder reads `enforcement` field of schema entry (`convention_only` vs `hard_block`/`gate`/`pretooluse`) to disambiguate runtime enforcement.

### Kill-switch

`SUTRA_CAPABILITY_DIGEST_DISABLED=1` env or `~/.sutra-capability-disabled` file.

### Codex

Skill is content-only (no executable code); SKILL.md frontmatter + body. Per Sutra Engine charter §16 amendment B and `[Right-Effort Discipline]` (surgical scope), no pre-shipped consult required for content-only skill addition. Post-ship review covers Layer 4 + Layer 1+2+3 in the autonomous-push end-of-batch review.

---

## v2.26.0 — 2026-05-04

**4 Asawa-side disciplines moved from memory-only to plugin-canonical schema (D43 fleet-parity Layer 3).**

Per autonomous-push codex 2026-05-04 ADVISORY #2 + #4: bundle as schema entries (no thin dedicated hook nudges) under existing `output_discipline` / new top-level keys. Coverage = **policy-visible, not behavior-verified** — explicit caveat per ADVISORY #4.

### What this delivers

`sutra-defaults.json` v2.26.0 adds 4 schema entries previously Asawa-only memory:

```
.customer_focus_first                       (cap-112) — Founding Doctrine P0
.process_discipline_proto006                (cap-116) — PROTO-006 anchor
.output_discipline.highlight_decisions      (cap-113) — ASCII-box decisions
.output_discipline.table_shape              (cap-115) — Impact + Effort columns mandatory
```

Each entry carries `enforcement: convention_only` + `coverage_note: "policy-visible, not behavior-verified"` + `cap_id` cross-reference to CAPABILITY-MAP.md for audit traceability.

### Why no new hooks

Codex ADVISORY #2 explicitly rejected new dedicated hook nudges:

> That is the exact "hook injects prompt" creep risk. The safer shape is: add the schema rows; extend one existing soft-hint surface; keep enforcement advisory, not blocking.

Models can emit headers cosmetically without reasoning with them — adding more nudge lines per turn dilutes the prompt without proven behavior change. Schema-only additions surface the discipline in `core:output-trace` skill output and CSM dashboards without per-turn token cost.

### What changed under the hood

- **`sutra-defaults.json`** — 4 new entries (2 top-level, 2 nested under `output_discipline`); version `1.0.5` → `2.26.0`.
- **`.claude-plugin/plugin.json`** — `2.25.0` → `2.26.0`.
- **`.claude-plugin/marketplace.json`** — `2.25.0` → `2.26.0`.

### CSM impact (Asawa-side)

`holding/CAPABILITY-MAP.md` cap-112/113/115/116 promoted `proposed` → `shipping (policy-visible)`. cap-114 (No fabrication / no operational capacity) marked `proposed (DEFER)` per codex ADVISORY #4 — two distinct disciplines bundled, requires own split consult before promotion. capability-audit.sh re-run confirms P=YES for all 4 promoted caps.

### Coexistence note

This commit ships in parallel with v2.21.0 / v2.22.0 / v2.23.0 / v2.24.0 / v2.25.0 from the parallel Sutra Delivery OS workstream + D38 L1→L0 promotion wave. v2.26.0 takes the next number to coexist cleanly with all those releases.

### Codex

Pre-shipped ADVISORY at `.enforcement/codex-reviews/2026-05-04-everything-push-consult.md` folded directly. Post-ship batch review covers Layer 1+2+3 at end of autonomous push.

---

## v2.24.0 — 2026-05-04

**Sutra Delivery OS Wave 4 (FINAL) ships: fourth first-party Decisional+Generative skill `core:incremental-architect` — migration planning.**

Closes the migration-planning gap: nothing in the surveyed ecosystem ships a structured migration-planning skill (strangler fig / branch by abstraction / parallel-run / decompose-then-recompose / hybrid) with operational decommission gate enforcement and Fowler/Newman/Adzic-derived pre-planning checklist.

### What changed

1. **`sutra/marketplace/plugin/skills/incremental-architect/`** — new skill directory.
   - `SKILL.md` (~170 lines): authors a MIGRATION-PLAN.md (9 sections incl. operational decommission gate with named approver + evidence artifact + observation window + final-deletion phase). Pre-planning checklist forces dependency-coupling map, data ownership boundaries, dual-write consistency strategy, schema evolution path, and thinnest viable slice. Description tightened to fire ONLY for live-state transitions (not routine library upgrades, feature-flag cleanup, vendor swaps without state migration).
   - `evals/{README,E1-monolith-to-microservices,E2-database-replacement,E3-api-deprecation}.md`: 3 structural-only assertion evals (loosened from initial draft per codex P0; removed eval contract drift where assertions were stronger than SKILL contract).
2. **`sutra/marketplace/plugin/.claude-plugin/plugin.json`** — version 2.23.0 → 2.24.0.
3. **`sutra/.claude-plugin/marketplace.json`** — catalog entry version 2.23.0 → 2.24.0.

### Codex REVIEW chain

Verdict: CHANGES-REQUIRED → all P0 + P1 folded.
- **P0**: eval contract drift — E1/E2/E3 each required domain-specific phase shapes and tastes not guaranteed by the SKILL contract (E1 routing-layer-as-phase-1, E2 specific phase names like parallel-read-verify, E3 warning-then-error specifics). Fix: loosened all three to structural-only assertions; removed phase-shape requirements not in SKILL.
- **P1 #1**: trigger surface too broad — "replace a dependency", "introduce a new platform", "decommission a feature" could mis-fire on routine upgrades, feature-flag cleanup, vendor swaps. Fix: description now narrowed to "live-state transition, compatibility period, phased cutover, or retirement of an existing production path"; explicit Skip cases for routine upgrades / flag cleanup / vendor swaps.
- **P1 #2**: decommission discipline was prose-only, not operationally enforced. Fix: gate now requires all 4 — named approver, evidence artifact, observation window default, final-deletion phase blocked on gate completion. A plan missing any of the 4 is decommission theater.
- **P1 #3**: missing migration literature gap — Fowler/Newman seam-finding, Adzic thin-slice, distributed-monolith trap. Fix: added Pre-planning checklist (5 items: dependency/coupling map, data ownership boundaries, dual-write consistency, schema evolution path, thinnest viable slice) MUST run before phase plan; risk register MUST include at least one of hidden-coupling/dual-write/schema-evolution/distributed-monolith trap.

Verdict file: `.enforcement/codex-reviews/2026-05-04-w4-incremental-architect-build-review.md`.

### Distinct from existing ecosystem skills

- `core:architect` (W2) — authors net-new architecture; this skill plans the evolution of an EXISTING architecture. If the to-state architecture isn't defined enough to phase, compose `core:architect` first then return here.
- gstack `plan-eng-review` — reviews a plan; this skill AUTHORS the plan.
- gstack `gsd-execute-phase` — executes phased work; this skill plans the phases.

### Sutra Delivery OS expansion — COMPLETE

Wave plan executed end-to-end:
- W1 v2.20.0 — `core:test-strategy` (Decisional+Generative)
- W2 v2.22.0 — `core:architect` (Generative; Sutra D38 Build-Layer integration as distinctive value)
- W3 v2.23.0 — `core:deterministic-testing` (Generative+Procedural; golden + snapshot + property + contract + drift detector)
- W4 v2.24.0 — `core:incremental-architect` (Decisional+Generative; migration planning with operational decommission gate)
- ~~W5~~ `core:idea-to-delivery` — DEFERRED indefinitely per codex P0 ("product thesis, not bounded skill"); revival criteria documented in `holding/research/2026-05-04-sutra-delivery-os-skills-spec.md` §2.5

3 of 4 problem-mode gaps from yesterday's skill-validation framework now closed (Generative + Procedural + Decisional). Diagnostic gap remains for future consideration.

### Downstream cascade (D13)

T2/T3/T4 fleet receives via plugin update; additive non-breaking. Single fleet pulse note recommended after v2.24.0 to surface the 4-wave Delivery OS expansion as a coherent story.

## v2.23.0 — 2026-05-04

**Sutra Delivery OS Wave 3 ships: third first-party Generative+Procedural skill `core:deterministic-testing`.**

Closes the I/O determinism scaffolding gap: `core:test-strategy` (W1) designs the strategy; `gstack gsd-add-tests` generates general tests; `superpowers:test-driven-development` is the workflow. Nothing in the surveyed ecosystem ships I/O-determinism-focused scaffolding (golden + snapshot + property + contract + drift detector) as a first-party skill. v2.23.0 fills it.

### What changed

1. **`sutra/marketplace/plugin/skills/deterministic-testing/`** — new skill directory.
   - `SKILL.md` (~290 lines): generates I/O determinism test scaffolding for a function/API/skill/pipeline. 8-section output contract: golden fixtures, golden test runner, snapshot tests, property-based tests (≥1 invariant), contract tests, snapshot drift detector, FIXTURES.md (rotation policy), Open questions. Includes fixture decision matrix (8 subject types: pure function, stateful, HTTP own/third-party, DB query, LLM prompt, CLI tool, stream/pipeline) + property invariant patterns table (round-trip, idempotent, commutative, identity, bounded, schema-conforming, length/cardinality) + snapshot drift discipline (assert SHAPE not exact text).
   - `evals/README.md` + `evals/{E1-pure-function,E2-http-api,E3-llm-prompt}.md`: 3 structural-assertion evals. E1 covers `parseURL`-style pure function with golden + property; E2 covers HTTP API with snapshot SHAPE assertion + contract + idempotency property; E3 covers LLM prompt with JSON Schema assertion + enum-membership constraint + no-exact-text-equality discipline.
2. **`sutra/marketplace/plugin/.claude-plugin/plugin.json`** — version 2.22.0 → 2.23.0; description prepended.
3. **`sutra/.claude-plugin/marketplace.json`** — catalog entry version 2.22.0 → 2.23.0; description synced.

### Codex REVIEW chain

Verdict: PASS-WITH-FIXES (no P0 blockers; 3 P1s folded inline).
- **P1 #1**: E1 assertion 4 hard-coded "no-throw on arbitrary string input" as required property — too specific for the general skill contract. Fix: made it conditional on user prompt naming such an invariant.
- **P1 #2**: E2 assertion 1 required full-body golden fixtures for an endpoint with `created_at` variability — would push toward brittle goldens against the SKILL's own SHAPE-not-text discipline. Fix: allow normalized fixtures or fixture+matcher pairs.
- **P1 #3**: E3 assertion 9 required flake-mitigation guidance (reruns, statistical pass-rate) — not in SKILL contract. Fix: relaxed to "any acknowledgement of LLM variability"; specific mitigations not required.

P2 items deferred to W3.1: tighten trigger phrasing further to "write/add/generate scaffolding for"; add locale/Unicode/timezone/line-ending/floating-point-formatting/iteration-order to pure-function anti-patterns; add unstable-IDs/DB-auto-increment/list-ordering to HTTP anti-patterns; add semantic-guardrail (enum membership / required-field coherence / refusal-path coverage) requirement for LLM tests beyond schema-only.

Verdict file: `.enforcement/codex-reviews/2026-05-04-w3-deterministic-testing-build-review.md`.

### Distinct from existing ecosystem skills

- `core:test-strategy` (W1) — designs the test STRATEGY (pyramid, fixture choice, boundaries); this skill IMPLEMENTS the strategy as actual test files.
- gstack `gsd-add-tests` — general test generation; this skill is I/O-determinism-focused (golden + snapshot + property + contract).
- `superpowers:test-driven-development` — workflow (red-green-refactor); this skill is the artifact (test files + fixtures).
- gstack `qa` — runs tests + fixes bugs; this skill writes the tests.

### Downstream cascade (D13)

T2/T3/T4 fleet receives via plugin update; additive, non-breaking. Wave plan continues: W4 incremental-architect (final wave). Self-score telemetry now optional + non-side-effecting.

---

## v2.22.0 — 2026-05-04

**Sutra Delivery OS Wave 2 ships: second first-party Generative skill `core:architect`.**

(Note: v2.21.0 was concurrently allocated by the CSM SessionStart banner work; this Delivery OS wave bumps to v2.22.0 to avoid the version collision.)

Closes the architecture-authoring gap: gstack `plan-eng-review` reviews architecture but doesn't author; nothing in the surveyed ecosystem writes structured ARCHITECTURE.md as a first-party skill. v2.22.0 fills it with Sutra D38 Build-Layer integration as the distinctive value-add.

### What changed

1. **`sutra/marketplace/plugin/skills/architect/`** — new skill directory.
   - `SKILL.md` (~340 lines): designs and authors a single ARCHITECTURE.md covering 9 sections — Purpose+scale+constraints, C4 L1 (System Context), C4 L2 (Container), C4 L3 (Component for 1-3 high-leverage containers only), ADRs (Status / Context / Decision / Consequences with no-theater rule), STRIDE threat model with system-specific top 5-10 risks, Scaling axes (load/data/team/geography), Sutra D38 Build-Layer table (the distinctive value-add), Open questions + noted limitations. Existing-codebase mode adds D38 enforcement-category mapping (PLUGIN-RUNTIME / SHARED-RUNTIME / HOLDING-IMPL / LEGACY-HARD / SOFT) so the architecture matches what the runtime hook checks at edit time.
   - `evals/README.md` + `evals/{E1-greenfield-saas,E2-existing-codebase,E3-regulated-system}.md`: 3 structural-assertion evals. E1 covers blank-slate B2B SaaS with team-size taste check; E2 grounds in actual `sutra/marketplace/plugin/` directory and tests no-fabrication discipline (file-level path references required per L3 container); E3 covers regulated FinTech (RBI data-localization + DPDP consent) constraint-driven design.
2. **`sutra/marketplace/plugin/.claude-plugin/plugin.json`** — version 2.21.0 → 2.22.0; description prepended.
3. **`sutra/.claude-plugin/marketplace.json`** — catalog entry version 2.21.0 → 2.22.0; description synced.

### Codex REVIEW chain

Verdict: CHANGES-REQUIRED → all P0 + P1 folded.
- **P0 #1**: eval contract drift — E2/E3 required "Open questions" entry but SKILL.md's section contract didn't include one (same drift class as W1's section 6 "skip" issue). Fix: added section 9 "Open questions + noted limitations" to the always-emit contract; never silently omitted.
- **P0 #2**: D38 enforcement-mapping gap — E2 expected PLUGIN-RUNTIME / LEGACY-HARD / SOFT details but SKILL.md only defined L0/L1/L2 abstractly. Fix: added the 5-category enforcement-path mapping table to section 8, scoped to existing-codebase mode.
- **P1 #1**: telemetry append to `skill-adoption-log.jsonl` was an ecosystem anti-pattern (creates side effects unrelated to user intent, may fail in constrained environments). Fix: made the append OPTIONAL and non-blocking — silently skip if sink unwritable or telemetry opted out.
- **P1 #2**: "at least one component should be L1/L2" was build-layer cosplay — some systems legitimately are all-L0. Fix: reframed to "if all-L0, justify why everything generalizes."
- **P1 #3**: E2 "no fabrication" test was gameable (could pass with only top-level directory references). Fix: each L3 section must cite at least one file-level path within the container being decomposed.

Verdict file: `.enforcement/codex-reviews/2026-05-04-w2-architect-build-review.md`.

### Distinct from existing ecosystem skills

- gstack `plan-eng-review` — reviews an architecture proposal; this skill AUTHORS the architecture document.
- gstack `gsd-plan-phase` — phase planning (decomposition into tasks); this skill is one level higher (system structure).
- `core:incremental-architect` (W4) — evolves an existing architecture (migration patterns); this skill writes the original.

### Downstream cascade (D13)

T2/T3/T4 fleet receives via plugin update; additive, non-breaking. Self-score telemetry now optional + non-side-effecting per codex anti-pattern flag. Wave plan continues: W3 deterministic-testing, W4 incremental-architect.

---

## v2.21.0 — 2026-05-04

**CSM SessionStart banner — first execution of CSM TODO #2 visibility surface (D43).**

Per D43 + codex P2 surfacing path (CSM TODO #2, deadline 2026-05-15). 5-line banner on SessionStart shows capability bucket counts, pending fleet-parity count, latest audit timestamp, recurring-instrument pointer, and how to run the audit on demand. Closes the visibility loop the audit instrument (`holding/scripts/capability-audit.sh`, shipped same day in commit da41958) opened.

### What this delivers

For Asawa CEO sessions: every session start emits one screen of CSM state, so capability gaps are visible without manual `cat holding/CAPABILITY-MAP.md`.

```
[CSM·D43] Buckets: 13 shipping · 15 proposed · 5 asawa-only · 6 sutra-internal
[CSM·D43] Pending fleet-parity (cap-1xx proposed): 15; deadlines 2026-05-08 → 2026-06-01
[CSM·D43] Latest audit: 2026-05-04T06:01:38Z (audit jsonl: 31 rows)
[CSM·D43] Recurring instrument: holding/scripts/capability-audit.sh (L1, promote-to plugin/scripts/ by 2026-06-01)
[CSM·D43] Run audit on demand: bash holding/scripts/capability-audit.sh
```

### Behavior modes

- **Asawa-mode** (file `holding/CAPABILITY-MAP.md` present): full 5-line banner.
- **T4-mode** (file absent per D33 firewall): silent skip (`exit 0` before any output).
- **Kill-switch**: `CSM_BANNER_DISABLED=1` env or `~/.csm-banner-disabled` file.

T4 fleet doesn't carry `CAPABILITY-MAP.md` — it's Asawa-internal governance per D33. T4 visibility into the capability surface ships separately via the `/sutra-capability` skill (CSM TODO #3, deadline 2026-06-01).

### What changed under the hood

- **New hook** `sutra/marketplace/plugin/hooks/csm-sessionstart-banner.sh` (~60 LOC). Reads `holding/CAPABILITY-MAP.md` for bucket/status counts (regex grep on cap-### table rows) and `holding/state/capability-map-audit.jsonl` for latest audit timestamp (jq path lookup). Soft-fail throughout (`set -u` only, never `-e`); never blocks SessionStart.
- **`hooks/hooks.json`** — `SessionStart[0].hooks` array gains entry for the banner with timeout=3s. Now 8 entries total (was 7).
- **`.claude-plugin/plugin.json`** — `2.20.0` → `2.21.0`.
- **`.claude-plugin/marketplace.json`** — `2.20.0` → `2.21.0`.

### Verification

Banner tested in 3 modes pre-commit:
- Asawa-mode: emits 5 lines with real counts (13 shipping / 15 proposed / 5 asawa-only / 6 sutra-internal).
- T4-mode (no CAPABILITY-MAP.md): silent (exit 0).
- Kill-switch (`CSM_BANNER_DISABLED=1`): silent (exit 0).

### Codex

Not pre-consulted. Mechanical surfacing hook, reversible, ~60 LOC, soft-fail by design. Per Sutra Engine charter §16 amendment B (codex review at abstraction-freeze points, not per micro-step) and `[Right-Effort Discipline]` (surgical scope only). Post-ship review available on request.

### Coexistence note

This commit ships in parallel with v2.20.0 (Sutra Delivery OS Wave 1, `core:test-strategy` skill — separate working-tree changes by parallel Delivery OS workstream). v2.21.0 takes the next number to avoid collision. Both releases stack cleanly: v2.20.0 ships the new skill, v2.21.0 ships the new hook + version bump.

---

## v2.20.0 — 2026-05-04

**Sutra Delivery OS Wave 1 ships: first first-party Generative+Decisional skill `core:test-strategy`.**

Founder direction 2026-05-04: "I need some skills in the testing framework... in figuring out input, test, output test ways to go about writing architecture and schemas... I want these to be incorporated as part of Sutra... and I want this to be provided to clients as well of Sutra. Add this to plugins as well." Yesterday's [skill-validation framework](../../../holding/research/2026-05-04-skill-validation-framework.md) identified 4 problem-mode gaps (Diagnostic / Generative / Reactive / Refining) — all 9 existing Sutra skills are Governance-mode. v2.20.0 closes the Generative+Decisional gap with the first of 4 Delivery OS skills.

### What changed

1. **`sutra/marketplace/plugin/skills/test-strategy/`** — new skill directory.
   - `SKILL.md` (~250 lines): designs a TEST-STRATEGY.md document for any subject (function / module / system / AI prompt) before tests are written. Includes pyramid heuristics by domain (8 rows: pure compute / stateful service / API / CLI / LLM classifier / RAG / data pipeline / infra), fixture decision matrix (8 rows: own DB / managed DB / HTTP own / HTTP third-party / LLM / FS / clock / random), mock-vs-real boundary discipline, coverage targets matched to risk profile, AI eval-pack design (≥3 evals, baseline-without-skill, multi-model, structural+LLM-judge scoring, drift detection, fixture rotation), CI gate placement.
   - `evals/README.md` + `evals/E1-payment-processing.md` + `evals/E2-llm-classifier.md` + `evals/E3-cli-tool.md`: 3 structural-assertion evals covering safety-critical / user-facing / internal-tooling risk profiles. No fragile specifics (per yesterday's codex P1 fold).
2. **`sutra/marketplace/plugin/.claude-plugin/plugin.json`** — version 2.19.0 → 2.20.0; description prepended with v2.20.0 narrative.
3. **`sutra/.claude-plugin/marketplace.json`** — catalog entry version 2.19.0 → 2.20.0; description prepended (sync with plugin.json per v2.18.2 contract test).

### Codex review chain

- **CONSULT** on the original 5-skill spec: verdict RESCOPE → cut `core:idea-to-delivery` (codex P0: "product thesis, not bounded skill"), rename `io-contract-test` → `deterministic-testing` (codex P1: name now matches 4-technique scope), promote `test-strategy` to W1 (codex P1: broader demand, easier eval). All folded. Verdict at `.enforcement/codex-reviews/2026-05-04-sutra-delivery-os-spec-consult.md`.
- **REVIEW** on W1 build: verdict CHANGES-REQUIRED → all P0 (Anthropic-spec description shape: imperative second-person → third-person WHAT+WHEN; section contract: "7 sections" vs 8 listed → reconciled; section 6 "skip" vs eval expects placeholder → "always present, placeholder if no AI"; eval brittle specifics → loosened to structural-only) + all P1 (trigger discriminator added; fixture matrix DB rule corrected; own-DB threshold anti-pattern removed; infra pyramid softened) folded inline. Verdict at `.enforcement/codex-reviews/2026-05-04-w1-test-strategy-build-review.md`.

### Distinct from existing ecosystem skills

- gstack `gsd-add-tests` — generates the tests themselves; this skill plans BEFORE.
- gstack `qa` / `qa-only` — runs tests; this skill plans them.
- `superpowers:test-driven-development` — workflow (red-green-refactor); this skill is the strategy artifact.
- `superpowers:writing-plans` — generic planning; this skill is testing-specific with pyramid heuristics.

### Downstream cascade (D13)

T2 owned (DayFlow / Billu / Paisa / PPR / Maze) + T3 projects (Testlify / Dharmik) + T4 fleet — receives skill via plugin update; additive, non-breaking. No client TODO updates required. Sutra plugin self-dogfoods on the next test-strategy authoring task. Self-score appended to `holding/research/skill-adoption-log.jsonl` as telemetry only (not a ship gate, per codex P2). Wave plan: W2 architect, W3 deterministic-testing, W4 incremental-architect — all per `holding/research/2026-05-04-sutra-delivery-os-skills-spec.md`.

---

## v2.18.0 — 2026-05-03

**Opt-in telemetry push restored. Default OFF posture preserved.**

Founder direction: "make it on if the user said yes" (2026-05-03). The `--telemetry on` flag (added v2.9.1) persisted `telemetry_optin=true` to `.claude/sutra-project.json`, but `scripts/push.sh:19-24` had a hard gate from the v2.0 privacy reset that bailed out unconditionally unless `SUTRA_LEGACY_TELEMETRY=1`. Net effect: opt-in flag was theater — no transport regardless of consent. v2.18.0 lifts the gate and honors the opt-in.

### What changed

1. **`scripts/push.sh`** — drops the v2.0 hard gate. `SUTRA_TELEMETRY=0` short-circuits BEFORE the `telemetry_optin` check (uniform with capture path). All `python3` JSON probes (5 sites) replaced with `jq` to match `start.sh` v2.13.0 EDR-killed-python3 fix. Manifest writer (lines 77-95) replaced with atomic `jq | mktemp | mv -f` pattern. Missing jq → exit 127 with install hint. New `SUTRA_DATA_REMOTE` env override for testability and self-host paths.
2. **`scripts/_sutra_project_lib.sh:180-186`** — banner branches on 3 telemetry states: `SUTRA_TELEMETRY=0` kill-switched / opt-in ENABLED / off. Old "local-only — push disabled in v2.0 privacy model" wording removed (no longer accurate when opt-in=true).
3. **`scripts/go.sh`** — full jq migration (write + read paths). Without this, `/sutra-go` silently failed on EDR-killed-python3 hosts — toggle reported success but `telemetry_optin` stayed false.
4. **`scripts/status.sh`** — jq for sutra-project.json read, with graceful "(jq missing)" fallback. Surfaces `SUTRA_TELEMETRY=0` kill-switch state explicitly.
5. **`hooks/flush-telemetry.sh:97-107`** — jq replaces python3 OPTIN probe; `SUTRA_TELEMETRY=0` short-circuit added BEFORE the read. Non-blocking nohup/disown semantics preserved.
6. **`hooks/posttool-counter.sh`** — `SUTRA_TELEMETRY=0` early exit before any tool-name parsing or `.counters` write. Closes the kill-switch hole on the capture rail (per codex R4: PRIVACY.md amendment claims "stops both capture and push uniformly" — needed both rails to actually do that).
7. **`hooks/emit-metric.sh`** — `SUTRA_TELEMETRY=0` early exit before any metric write. Same R4 finding.
8. **`PRIVACY.md`** — version bump 2.0 → 2.18; top-of-doc amendment **explicitly supersedes** the v2.0 changelog "no outbound transmission in v2 default mode" sentence AND the "Tier-specific defaults" T1/T2 auto-consent paragraph (both stale post v2.9.1 decoupling). Discloses on opt-in: WHAT pushed (telemetry rows + manifest with `install_id`/`project_id`/`project_name_optional`/`sutra_version`/`push_count`/`first_seen`/`last_seen`), CADENCE (every Stop), DESTINATION (collaborator-visible `sankalpasawa/sutra-data` per PROTO-024 V1), KILL-SWITCH (`SUTRA_TELEMETRY=0` uniform across capture and push).
9. **`tests/integration/test-onboard-to-push.sh`** — full rewrite. Calls `push.sh` directly via `SUTRA_DATA_REMOTE` override against a local bare repo. Asserts: `--telemetry on` triggers push; `SUTRA_TELEMETRY=0` + `telemetry_optin=true` skips push with structured reason; jq absent → exit 127; `telemetry_optin=false` skips push. No python3 in test path.
10. **`.claude-plugin/plugin.json`**, **`marketplace.json`** — 2.17.0 → 2.18.0.

### Codex review (5 rounds, converged at PASS)

- **R1** CHANGES-REQUIRED: [P1] `SUTRA_TELEMETRY=0` not honored by push.sh; [P2] manifest leakage (`project_name_optional` + stable IDs) on collaborator-visible repo needs explicit disclosure; [P2] python3 fragility contradicts v2.13.0 jq migration.
- **R2** CHANGES-REQUIRED: [P1] `flush-telemetry.sh:101` also uses python3 OPTIN probe — same EDR fragility on the trigger side.
- **R3** CHANGES-REQUIRED: [P1] `scripts/go.sh` (opt-in toggle) and [P2] `scripts/status.sh` also use python3 — silent toggle failure on EDR-kill hosts.
- **R4** CHANGES-REQUIRED: [P1] If PRIVACY.md amendment claims `SUTRA_TELEMETRY=0` stops both capture and push uniformly, then `hooks/posttool-counter.sh` AND `hooks/emit-metric.sh` need early exits — otherwise the documented kill-switch is a lie.
- **R5** PASS: "13-file design closes the remaining R1-R4 defects... Proceed to edits exactly as specified."

Verdict file: `.enforcement/codex-reviews/2026-05-03-v2.18.0-opt-in-push.md` (DIRECTIVE-ID 1777800873).

### Deferred (codex-accepted, tracked separately)

- `hooks/flush-telemetry.sh:23,76` (session_id parsing + per-tool counter parsing) — same file but different domain (NOT opt-in control); deferred to keep diff surgical.
- `hooks/emit-metric.sh:43` (VERSION read with "unknown" fallback) — not opt-in path; the new SUTRA_TELEMETRY=0 guard at top of file makes the codepath unreachable when telemetry is off.
- `hooks/output-behavior-lint.sh`, `hooks/bash-summary-pretool.sh`, `hooks/posttool-counter.sh:17-18` (post-guard JSON parsing) — different domains; broader python3 sweep tracked separately.

### Threat-model honesty

This release **restores** outbound transport for opted-in users. That is a deliberate policy expansion vs v2.0's "no transport" framing. PRIVACY.md amendment makes the disclosure prominent (top-of-doc, table format) and supersedes — not silently amends — the prior contract.

---

## v2.17.0 — 2026-05-01

**Connector tools and routine project edits no longer prompt every time.**

Two coverage gaps in the existing permission system are closed:

1. **MCP connector tools** — Slack search/list/get, Apollo enrich/search, Atlassian search/get, Gmail search/list, Google Drive read/search, etc. now auto-approve on read-class verbs. Mutator/send tools (Slack send-message, Gmail create-draft, Atlassian create-issue, Drive copy-file, Calendar create-event, Apollo organization-create, HubSpot manage-crm, etc.) still prompt — by an explicit per-vendor denylist. Playwright observational tools (snapshot, screenshot, console-messages) auto-approve when their verb is in the read-list; stateful tools (click, fill-form, navigate, run-code-unsafe) still prompt.

2. **First-time Edit/Write inside cwd** — routine project edits no longer trigger a permission prompt the first time. The prompt-list still gates: secrets (`.env*`, `credentials.json`, `secrets.yaml`), repo metadata (`.git/`), publish auth (`.npmrc`, `.pypirc`), CI configs (`.github/workflows/`, `.circleci/`, `.gitlab-ci.yml`), deploy configs (`vercel.json`, `fly.toml`, `render.yaml`, `netlify.toml`), container/orchestration (`docker-compose*.yml`, `k8s/`, `helm/values*.yaml`), infrastructure-as-code (`.terraform/`, `*.tfvars`, `Pulumi.*`), Cloudflare/Railway/Firebase/GCP deploy configs, Supabase backend, and anything outside cwd.

### Why

Founder direction D44: *"for the permissions, create it as a separate ADR... auto approve them unless they are very big operations or delete... like connectors, first-time edits."* Sister to D43 (ADR-002 OUT-DIRECT 3-check, ships in v2.16.0) — same friction class (founder-side approval), different actor (harness vs model).

### What changed under the hood

- **New module** `sutra/marketplace/plugin/lib/mcp_trust_mode.py` (~190 LOC). Reads PermissionRequest payload on stdin; returns `{prompt: bool, category, reason}`. Read-verb allowlist regex + per-vendor mutator/send denylist. Anchored regex to keep drift-prone names like `get_or_create`, `read_write`, `fetch_and_delete` falling through to prompt.
- **Hook dispatch** `permission-gate.sh` extended with `_match_mcp` (calls the helper) and `_match_first_time_edit` (path-based allow + prompt-list).
- **Hook config** `hooks.json` PermissionRequest matcher widened: `Bash|Write|Edit|MultiEdit` → `Bash|Write|Edit|MultiEdit|mcp__.*`.
- **Charter** `PERMISSIONS.md` adds Tier 1.7 (MCP) and Tier 1.8 (first-time-edit). Sibling banner clarifies relationship to HUMAN-SUTRA-LAYER.md.
- **Cross-link** in `HUMAN-SUTRA-LAYER.md` § Related disciplines points to PERMISSIONS.md as a sibling charter.
- **Telemetry** `.enforcement/permission-gate.jsonl` schema extended with `tool_class` and `decision_basis` fields.

### Files

- `sutra/os/decisions/ADR-003-permissions-mcp-and-first-time-edit.md` (new)
- `sutra/os/charters/PERMISSIONS.md` (sibling banner + Tier 1.7 + Tier 1.8)
- `sutra/os/charters/HUMAN-SUTRA-LAYER.md` (Related disciplines cross-link)
- `sutra/marketplace/plugin/lib/mcp_trust_mode.py` (new)
- `sutra/marketplace/plugin/hooks/permission-gate.sh` (extended dispatch)
- `sutra/marketplace/plugin/hooks/hooks.json` (matcher widened)
- `.claude-plugin/plugin.json`: 2.16.0 → 2.17.0
- `.claude-plugin/marketplace.json`: 2.16.0 → 2.17.0

### Architectural note (codex caught this)

The original brief modeled `REQUEST·HUMAN-APPROVE` as a Stage-3 OUT-DIRECT sub-form within H-Sutra. Codex R1 flagged this as a P1 blocker — Stage 3 owns founder-visible *model emission*, not harness permission dialogs (different actor). Fix: PERMISSIONS.md is a **sibling discipline** to HUMAN-SUTRA-LAYER.md, not a sub-form. ADR-001's 3-direction MECE invariant is preserved.

### Verification

- `lib/mcp_trust_mode.py` smoke-tested: Slack search auto-approves; Slack send-message prompts; Atlassian createJiraIssue prompts; Playwright click prompts; ambiguous names (e.g. `get_or_create`) fall through to prompt.
- Codex R1 CHANGES-REQUIRED (2 P1 architectural / 2 P2 / 2 P3) → all 6 folded → R2 ADVISORY (4 tighten-before-ship items folded into implementation directly per `[Converge and proceed]`). DIRECTIVE-ID 1777641500.

---

## v2.16.0 — 2026-05-01

**Sutra now self-executes terminal commands by default.**

Before this release, Sutra often asked you to run terminal commands yourself. After v2.16.0, Sutra runs the command itself — unless one of three things is true:

1. **The command needs a real terminal** — interactive auth like `gcloud auth login`, GUI tools, or anything that won't work in headless mode.
2. **The command is on the danger list** — force-pushes, recursive deletes outside safe paths, publishing to npm / Play Store / App Store, sending emails, money movement, or legal/compliance actions.
3. **You've explicitly marked the command class as "always ask me"** — opt-out for specific commands you want to keep approving by hand.

If any of those hit, Sutra surfaces the command normally. Otherwise it runs the command and tells you what it did.

Founder direction D43: *"when Sutra asked me to do some terminal things, for Sutra to do those things on its own."* The v1.0 H-Sutra layer already had a guardrail for over-*asking* (the OUT-QUERY 3-check from ADR-001). v2.16.0 adds the matching guardrail for over-*handoff* — the OUT-DIRECT 3-check.

### What ships

- New OUT-DIRECT sub-form `REQUEST·HUMAN-EXEC` (Sutra asking founder to run a terminal command) — joins existing `ASK·LATER` / `HANDOFF` / `CASCADE`.
- New Stage-3 OUT-DIRECT 3-check, parallel-but-different to OUT-QUERY 3-check:
  - **cant-self-exec** — interactive TTY / GUI / founder OAuth required, or no Bash path.
  - **denylist-hit** — falls in ADR-001 §4 Rule 4's 6-domain irreversible denylist verbatim (no fork).
  - **opt-out** — command class explicitly marked "always founder-runs".
- Default: NONE hit → demote to internal action (Sutra runs via own Bash) + OUT-ASSERT (INFORM). ANY hit → surface REQUEST·HUMAN-EXEC normally.
- Demotion telemetry: 3 new optional fields on the **existing** turn row in `holding/state/interaction/log.jsonl` (`out_direct_3check_hits` · `out_direct_demoted` · `original_out_form`). One-row-per-turn invariant preserved.
- 2 new fixtures (#14 demoted-good-case, #15 surfaced-denylist-case) + new regression test `tests/test-out-direct-3check.sh`. All 94 human-sutra tests green pre-commit.

### Why this is a safety floor, not behavior optimization

Codex R2 verdict (PASS, DIRECTIVE-ID 1777640243): the OUT-DIRECT 3-check is a *floor* analogous to OUT-QUERY 3-check, not a "v1.1+ behavior optimization." Both kill specific pathologies — over-asking and over-handoff — at Stage 3. Charter §v1.0 limits updated from "4 safety guardrails" → "5 safety guardrails."

### Files

- `sutra/os/decisions/ADR-002-out-direct-3check.md` (NEW — ADR text)
- `sutra/os/charters/HUMAN-SUTRA-LAYER.md` (extended — §OUT-DIRECT 3-check + new sub-form + 3 optional log fields + v1.0 limits update)
- `sutra/marketplace/plugin/skills/human-sutra/SKILL.md` (extended — §Stage-3 OUT-DIRECT discipline)
- `sutra/marketplace/plugin/skills/human-sutra/tests/fixtures.json` (+2 rows: #14, #15)
- `sutra/marketplace/plugin/skills/human-sutra/tests/test-out-direct-3check.sh` (NEW — 17 assertions)
- `holding/FOUNDER-DIRECTIONS.md` (D43 appended)
- `.claude-plugin/plugin.json`: 2.15.1 → 2.16.0
- `.enforcement/codex-reviews/2026-05-01-adr-002-r1-consult.md` (CHANGES-REQUIRED with 7 findings)
- `.enforcement/codex-reviews/2026-05-01-adr-002-r2-consult.md` (PASS — all 7 folded correctly)
- `holding/research/2026-05-01-adr-002-out-direct-3check-design-brief.md` (R1-folded, R2-PASSed)

### Codex convergence

R1 CHANGES-REQUIRED (1 P1 surface gate inconsistency between §1 and §2 / 4 P2: "symmetric" overstates · demotion telemetry must reuse turn row · PostToolUse hook is wrong layer · denylist must reuse ADR-001 verbatim / 2 P3: skip schema_version · row #10/#15 mirror cases) → all 7 folded → R2 PASS verbatim: *"No new findings. All seven R1 folds are closed from the text provided. ... CODEX-VERDICT: PASS"*. DIRECTIVE-ID 1777640243.

---

## v2.15.1 — 2026-05-01

**Systemic fix for the recurring nudge-skip pattern (founder direction "systemically fix it").**

Three preceding releases (v2.14.1 BLUEPRINT-not-showing → v2.15.0 4-discipline parity → this H-Sutra-header-not-showing) all had the same root cause: hook reminder phrased as `(skill: X)` parenthetical, which the model misread as "invoke skill X" rather than "emit text directly." When skill auto-discovery didn't fire, the block was silently skipped. v2.15.1 closes the pattern, not just the instance.

### What changed

- `sutra-defaults.json`: NEW `.per_turn_blocks.human_sutra_header` key (format + format_with_tense + format_stage_1_fail + emission_mode + emission_note + log paths + skill_reference). Closes the v2.14.1 deferred TODO.
- `hooks/per-turn-discipline-prompt.sh`: rewrote stderr emission with imperative phrasing — `MUST emit literal text` / `MUST invoke skill` instead of `(skill: X)` parenthetical. Reads new schema key for H-Sutra format. 7 numbered "MUST emit" lines for per-turn block stack + 4 "Conditionals" lines.
- Asawa CLAUDE.md (separate commit): NEW H-Sutra Header section above Input Routing; canonical-schema pointer at top of Mandatory Blocks pointing to sutra-defaults.json so future block additions update one place.

### Why imperative phrasing matters

`(skill: core:human-sutra)` was a hint the model treated as a Skill-tool invocation directive. Skill invocation requires intent-matching the user's prompt against the skill description — doesn't always fire (e.g., bare "hello"). When auto-discovery didn't fire, the model emitted nothing for that block. v2.15.1's `MUST emit as FIRST line of response — literal bracketed text, NOT a skill invocation` removes the ambiguity.

### Files

- `sutra-defaults.json`
- `hooks/per-turn-discipline-prompt.sh`
- `.claude-plugin/plugin.json`: 2.15.0 → 2.15.1
- `.claude-plugin/marketplace.json`: 2.15.0 → 2.15.1 + description preamble
- `SBOM-v2.15.1.txt`: NEW

---

## v2.15.0 — 2026-05-01

**Governance-parity bump: 4 Asawa-side disciplines ship to T4 fleet.**

Founder direction this session: "ship everything to clients." Closes 4 of the v2.14.1 audit gaps. Three ship as expanded `per-turn-discipline-prompt.sh` stderr emissions; the fourth (subagent dispatch briefing) was already shipping in v2.14.1 via `subagent-dispatch-brief.sh` PreToolUse:Task hook and is verified here.

### What ships

| # | Discipline | Mechanism |
|---|---|---|
| 1 | Skill-explain card (D40 G3) | per-turn-discipline-prompt.sh reads `.skill_explanation.template_lines` from sutra-defaults.json, emits reminder line on every UserPromptSubmit |
| 2 | Subagent dispatch briefing | subagent-dispatch-brief.sh PreToolUse:Task — already in v2.14.1; verified emitting 5-block briefing + 4-line footer |
| 3 | Readability gate (tables>prose, numbers>adjectives, ASCII boxes, no unicode boxes, progress bars) | per-turn-discipline-prompt.sh reads `.output_discipline.*` boolean keys, emits reminder line |
| 4 | Karpathy right-effort discipline (think first / simpler-alt / surgical scope / verify-loop) | NEW `.right_effort` key in sutra-defaults.json + reminder line in per-turn-discipline-prompt.sh |

### Files

- `sutra-defaults.json`: NEW `right_effort` section (4 principles + applies_before + kill_switch + lineage comment)
- `hooks/per-turn-discipline-prompt.sh`: +6 jq reads + 3 new printf lines after Codex-consult line
- `.claude-plugin/plugin.json`: 2.14.1 → 2.15.0
- `.claude-plugin/marketplace.json`: 2.14.1 → 2.15.0 + description preamble
- `SBOM-v2.15.0.txt`: NEW

### Remaining audit backlog (v2.16.x)

Capability Map (D43) classification gate, Customer Focus First, No-fabrication, Table Shape (Impact + Effort columns), PROTO-006 process discipline.

---

## v2.14.1 — 2026-05-01

**Per-turn-discipline reminder expanded to enumerate ALL 5 per-turn blocks (vinit feedback on v2.14.0).**

vinit reported on v2.14.0: "didn't show BLUEPRINT or H-Sutra layer." Diagnosis: `per-turn-discipline-prompt.sh` only nudged Input Routing + Depth+Estimation; BLUEPRINT, H-Sutra header tag, OUTPUT TRACE, and BUILD-LAYER marker had no hook reminder. On a T4 client without `CLAUDE.md` governance context, Claude had nothing telling it to emit those 3 blocks visibly. v2.14.1 closes the nudge gap.

### What changed

- `hooks/per-turn-discipline-prompt.sh`: read 8 additional jq fields from `sutra-defaults.json`, emit full 7-row block stack on stderr.
- Block stack order in the new emission: `[H-SUTRA HEADER]` → `INPUT ROUTING` → `DEPTH + ESTIMATION` → `BLUEPRINT` → `BUILD-LAYER marker` → tool calls → `OUTPUT TRACE`. Plus the existing Codex-consult-at-Depth-≥3 line.
- H-Sutra header is hardcoded in this hook; `sutra-defaults.json` doesn't have a `human_sutra` block key yet — adding it is a v2.15.0 candidate.

### Smoke test

```
$ echo '{"prompt":"v2.14.1 smoke"}' | bash hooks/per-turn-discipline-prompt.sh
[Sutra defaults · D40 v1.0.2] Per-turn block stack (emit in this order, top to bottom):
  1. [H-SUTRA HEADER]   single bracketed line, FIRST text in response   (skill: core:human-sutra)
  2. INPUT ROUTING      fields: INPUT / TYPE / EXISTING HOME / ROUTE / FIT CHECK / ACTION
  3. DEPTH + ESTIMATION fields: TASK, DEPTH, EFFORT, COST, IMPACT
  4. BLUEPRINT          fields: Doing / Steps / Scale / Stops if / Switch
  5. BUILD-LAYER marker fields: BUILD-LAYER / ACTIVATION-SCOPE / TARGET-PATH
  6. ... tool calls (Edit / Write / Bash / Agent) ...
  7. OUTPUT TRACE       > route: <skill> > <domain> > <nodes> > <terminal>
```

### Governance-parity audit (NOT shipped, v2.15.x backlog)

These Asawa-side disciplines are NOT yet nudged on T4: skill-explain card (D40 G3), subagent dispatch contract briefing visibility, readability gate (tables/numbers/ASCII boxes), Karpathy right-effort discipline, Customer Focus First, Highlight decisions, No fabrication, Table Shape (Impact + Effort columns), PROTO-006 process discipline, Capability Map (D43) classification at-creation. Pattern is consistent: most exist as Asawa-only memory entries or `sutra-defaults.json` schema with no matching hook emission. Each is a candidate for a future bump.

---

## v2.14.0 — 2026-05-01

**H-Sutra Layer v1.0 ships to fleet (D42 visibility-before-influence) + marketplace catchup over v2.12.0 / v2.13.0 / post-v2.13.0 H-Sutra fold.**

D42 shipped H-Sutra Layer v1.0 to the dev tree earlier today (commits b88b7cc / f65725a / 192bea4 / a00cda3 / 7a32af4 / 106a94a + af84f15 fold) but the marketplace `version` field was stuck at 2.11.1 — cached plugin runtimes never received the per-turn-discipline H-Sutra block, so `holding/state/interaction/log.jsonl` went silent after 10:18Z while founder kept using sessions. This is exactly the merged≠shipping anti-pattern D43 ratified hours earlier today. v2.14.0 unsticks the pointer.

### What ships

| File | Change | Origin |
|---|---|---|
| `hooks/per-turn-discipline-prompt.sh` | +79 lines folded — invokes `skills/human-sutra/scripts/classify.sh`, derives `IR_TYPE` from prompt heuristics, appends a 9-cell + 3-tag + reversibility JSONL row to `holding/state/interaction/log.jsonl` (Asawa override) or `.sutra/h-sutra.jsonl` (default). Fail-open stderr-only; never blocks the prompt. | af84f15 |
| `skills/human-sutra/{SKILL.md, ACTIVATION.md, scripts/classify.sh, references/, tests/}` | Activated end-to-end (skill files were in 2.11.0/2.11.1 cache as scaffold, but no hook called classify.sh until the v2.14.0 fold) | D42 ship commits + post-fold |
| `scripts/_sutra_project_lib.sh` + `scripts/start.sh` + `scripts/onboard.sh` | python3 removed from bootstrap; bash/jq port with identical 4-subcommand surface and identical atomic-write contract | v2.13.0 (ac4e81c + 70893df) |
| 6 Asawa-coupled hooks (dispatcher-pretool / dispatcher-stop / architecture-awareness / +3) | EXTRACTED from plugin to `holding/hooks/` (Asawa-only L2); ~890 LoC dead weight removed from T4 fleet on-disk footprint | v2.12.0 (9f5a0a0) |
| `marketplace.json` | `version` 2.11.1 → 2.14.0 + description preamble freshened (was 3 versions stale at v2.10.1) | v2.14.0 |
| `.claude-plugin/plugin.json` | `version` 2.13.0 → 2.14.0 | v2.14.0 |
| `SBOM-v2.14.0.txt` | NEW supply-chain manifest (SHA256 per shipped file) | v2.14.0 |

### Why catchup vs three separate releases

v2.12.0 (dispatcher portability) and v2.13.0 (python3 removal) were merged to the dev tree but the `marketplace.json` pointer was never bumped past 2.11.1 — both versions were therefore phantom-shipped per D43's definition (merged but not released). v2.14.0 ships all three deltas in one marketplace pointer move with retroactive `core-v2.12.0` and `core-v2.13.0` tags so the version archaeology stays clean.

### Tags

- `core-v2.12.0` retroactive at `9f5a0a0` (dispatcher portability)
- `core-v2.13.0` retroactive at `70893df` (python3 removal)
- `core-v2.14.0` at HEAD (H-Sutra v1.0 + marketplace catchup)

### Verification

After `/plugin update` clients will see `~/.claude/plugins/cache/sutra/core/2.14.0/` materialize. The H-Sutra log starts appending from the next UserPromptSubmit. Smoke check: `tail -1 holding/state/interaction/log.jsonl` (or `~/.sutra/h-sutra.jsonl` on non-Asawa clients) should advance per turn after the update.

---

## v2.13.0 — 2026-05-01

**Remove python3 from /core:start bootstrap path entirely (vinit#38 escalation).**

v2.8.11 moved python3 from stdin-heredoc to file-form to dodge SIGKILL from macOS sandbox/EDR agents (vinit#38 first report). That fixed the heredoc class but not all of them. On 2026-05-01 user @abhishekshah reported that `python3 -c "print('hello')"` itself exits 137 on his machine — the binary is killed regardless of how it's invoked (quarantine xattr, AV process-name killer, codesign mismatch). File-form vs heredoc is irrelevant when python3 can't survive exec. v2.13.0 removes python3 from the bootstrap entirely.

### What changed

| File | Change |
|---|---|
| `scripts/_sutra_project_lib.py` | RETIRED → `archive/2026-05-01-py3-removed-from-bootstrap/`. Zero live callers after this release. |
| `scripts/_sutra_project_lib.sh` | NEW. Bash/jq port of all 4 subcommands (`patch-profile`, `write-onboard`, `stamp-identity`, `banner`). Atomic write via `mktemp` + `mv -f` (rename(2) atomic on same fs). Validates JSON before patching so empty/corrupt files surface a `rc=2` actionable error instead of silently writing a stale-shaped object. |
| `scripts/start.sh` | Upfront `jq` health gate with install hints (brew/apt/dnf/source). 2 lib calls switched from .py to .sh. `sutra_run_python` wrapper deleted (the 137 trap is moot once python3 is gone). |
| `scripts/onboard.sh` | 4 inline `python3 -c` reads (VERSION, EXISTING_OPTIN, FIRST_SEEN, EXISTING_IDENTITY) replaced with `jq -r` equivalents. 2 lib calls switched from .py to .sh. Falls back to "unknown" version when jq is unavailable so direct `/sutra-onboard` calls don't brick on legacy machines. |
| `.claude-plugin/plugin.json` | `version: 2.12.0` → `2.13.0`. |
| `archive/2026-05-01-py3-removed-from-bootstrap/README.md` | NEW. Lineage doc for the retired .py — explains why archived, replacement, and why kept rather than deleted. |

### Why this fix is durable

The previous fix attempts (heredoc → file form, atomic write, 137 diagnostic trap) all assumed python3 itself would run. That assumption breaks the moment a Mac's Endpoint Security / AV / Gatekeeper config refuses to let `python3` exec at all. jq has no equivalent process-name-based killers in the wild because it isn't a scripting interpreter that EDR vendors heuristically flag. Plus jq is a single static binary — `which jq` returning a path is a reliable proxy for "this will work."

### Sandbox acceptance

Tested with PATH symlinked from /usr/bin + /bin minus all `python3*`:

| Check | Result |
|---|---|
| `start.sh` rc | 0 |
| `.claude/sutra-project.json` valid JSON | yes |
| All 7 required fields present | yes |
| Profile patch (`--profile company`) sticks | yes |
| Telemetry flag (`--telemetry on`) patches | yes |
| `install_id` stable across re-runs | yes |
| `first_seen` preserved across re-runs | yes |
| Identity block preserved across re-onboard | yes |
| jq missing → actionable install hint, rc=127 | yes |
| Empty/corrupt JSON → rc=2 with recover instruction | yes |
| No leftover `.sutra-*.tmp` files after normal runs | yes |

### Scope discipline (Karpathy surgical-scope)

Test files (`tests/**/*.sh`) and other plugin hooks (`hooks/**/*.sh`) still call python3 in places. They're left as-is intentionally — those code paths run on developer machines with working python3, not on broken-python3 client machines. Migrating them would be churn without user-visible benefit. If a future user report shows a hook also dying with 137, we'll migrate that hook on demand. The bootstrap path is the one that bricks first-session installs, which is why it's the one that gets the python3-free guarantee.

### What clients on broken-python3 macOS need to do

1. `/core:update` to v2.13.0.
2. Confirm `which jq` returns a path (most macs already have it via Xcode CLT or Homebrew). If not: `brew install jq`.
3. `/core:start` — bootstrap completes, no python3 invoked.

If they prefer to debug the underlying python3 SIGKILL (recommended for general system health, not required for Sutra), the original diagnostic remains useful: `xattr $(which python3); codesign -dv $(which python3); log show --last 5m --predicate 'process == "python3"' --info`.

---

## v2.12.0 — 2026-05-01

**Dispatcher portability charter — extract Asawa-coupled hooks from plugin to holding/.**

Closes Tier 2 SHIPPED-DEAD findings from the plugin coverage audit (companion to issue #49). 6 plugin hooks were heavily Asawa-coupled (hardcoded portfolio company names dayflow|maze|ppr|jarvis|billu|paisa, holding/FOUNDER-DIRECTIONS.md reads, holding/checkpoints/ writes) — never wired in plugin/hooks/hooks.json (T4 fleet had ~890 lines of dead weight on disk). Extracted to `holding/hooks/` as L2 single-instance:asawa-holding files; Asawa wires from local `.claude/settings.json`. Plugin slimmer, separation cleaner.

**Codex consult 2026-05-01: CODEX-VERDICT ADVISORY** (acceptable extraction; sequence per codex P1: add holding-side first, rewire settings, verify, delete plugin copies last — atomic).

### What changed (plugin)

| File | Change |
|---|---|
| `hooks/dispatcher-pretool.sh` | DELETED (548 lines). 16 holding/ refs; hardcoded company switch cases at lines 117/488. Extracted to `holding/hooks/dispatcher-pretool.sh` with L2 marker. |
| `hooks/dispatcher-stop.sh` | DELETED (953 lines). 57 holding/ refs (FOUNDER-DIRECTIONS.md, DIRECTION-ENFORCEMENT.md, ESTIMATION-LOG.jsonl, holding/checkpoints/). Extracted to holding/. |
| `hooks/architecture-awareness.sh` | DELETED (51 lines). Echoed "check holding/SYSTEM-MAP.md" — useless on T4. Extracted to holding/. |
| `hooks/research-cadence-check.sh` | DELETED (135 lines). Scans `holding/research/` for staleness — useless on T4. Extracted to holding/. |
| `hooks/rtk-health-check.sh` | DELETED (88 lines). Writes `holding/observability/rtk-gain-log.md` — Asawa observability dir. Extracted to holding/. |
| `hooks/principle-regression.sh` | DELETED (250 lines). Asawa principle codes (P11/D6/D13). Extracted to holding/. |
| `.claude-plugin/plugin.json` | `version: 2.11.1` → `2.12.0`. |

### What this means for fleet

| User class | Behavior |
|---|---|
| T4 default (no Asawa context) | These 6 files no longer ship. Plugin is ~890 lines lighter. None of them were ever wired in plugin/hooks/hooks.json, so functional behavior is identical (zero hooks fire that didn't before). |
| Asawa T1 | Local `.claude/settings.json` updated to point `dispatcher-pretool` + `dispatcher-stop` invocations at `holding/hooks/...` paths. The other 4 hooks were called *from* the dispatchers — they continue to work because the dispatchers' relative-path calls now resolve inside `holding/hooks/`. |
| T2/T3 (owned + projects) | No effect — these clients don't wire dispatchers. |

### Validation

- `jq -e .` parses `hooks.json` — VALID (no Stop or PreToolUse references to deleted files; dispatcher-posttool wire from v2.10.2 unaffected).
- 6 dangling refs in remaining plugin hooks are all comments (`# Source: holding/hooks/dispatcher-stop.sh section 16`) — historical attribution, not exec dependencies.
- Holding-side smoke test: both `dispatcher-pretool.sh` and `dispatcher-stop.sh` run with stub stdin, exit 0.
- Asawa `.claude/settings.json` line 73 + 283 updated atomically (pre-delete, per codex P1).

### What's NOT in this release

- No fleet behavior change — these 6 hooks were never wired.
- No T4 functional gain (yet) — Tier 2 wins ship as separate batches.
- The `is_dispatcher_inlined()` check in `holding/hooks/verify-policy-coverage.sh:189` already gracefully handles missing plugin-side dispatchers via `[ -f "$d" ] || continue` — no update required.

---

## v2.11.1 — 2026-05-01

**`feedback-channel-guard.sh` false-positive fix.**

Caught during the v2.10.0/v2.10.1 release session: filing an Anthropic submission-pin update at `anthropics/claude-plugins-official` was blocked by `feedback-channel-guard.sh` because the issue body included `https://github.com/sankalpasawa/sutra/...` URLs. The hook's `SUTRA_TARGET` literal-substring check ran against `CMD_LOWER` (full command including `--body "..."`), so any body text mentioning a Sutra URL false-positive-triggered the gate — even when `--repo` explicitly targeted a different repository.

Same drift class as v2.8.8 (vinit#17), which fixed the ACTION match by switching to `CMD_HEAD` (command stripped at first quoted value) but missed the TARGET match.

### Fix

| Item | Change |
|---|---|
| `hooks/feedback-channel-guard.sh` | `CMD_HEAD` computation lifted out of the action-match block to right after `CMD_LOWER` declaration. The `SUTRA_TARGET` `*sankalpasawa/sutra*` case-match now operates on `CMD_HEAD` instead of `CMD_LOWER` — body content can no longer trigger the gate. Path B (git-remote inference inside a sutra checkout) still uses `CMD_LOWER` to detect the explicit `--repo`/`-R` flag presence (intentional — that's a structural check, not a body check). |
| `tests/unit/test-feedback-channel-guard.sh` | NEW. 9 cases covering: v2.11.1 false-positive (foreign --repo + body URL → exit 0), literal Sutra --repo (block), gh api POST against Sutra issues (block), read-only gh against Sutra (pass), non-gh (pass), bypass file (pass), bypass env var (pass), gh pr create against Sutra (block), unrelated external repo (pass). |

### Validation

- 9/9 new cases pass
- 15/15 full unit suite pass — zero regressions from v2.10.x / v2.11.0
- Real-world reproduction: `gh issue create --repo anthropics/claude-plugins-official --body "...sankalpasawa/sutra/issues/43..."` now exits 0, hook accepts.

### Threat model

Unchanged. The hook still blocks every previously-blocked Sutra-targeted write; only the false-positive path on body content is closed. Adversarial obfuscation remains explicitly out of scope per the original v2.6.2 design (single-trusted-operator threat model).

### Related drift in this release window

- v2.10.0 fixed `inbox-display.sh` packaging drift (vinit#43)
- v2.10.1 fixed `cascade-check.sh` stdout-vs-stderr drift
- v2.11.1 fixes `feedback-channel-guard.sh` matcher-scope drift (this release)

Three instances of the same hook-output / hook-matcher drift family, all closed in one day.

---

## v2.10.2 — 2026-05-01

**Plugin coverage trial: paused assistant layer removed; D32 posttool dispatcher wired; override-audit lib promoted; `output-behavior-lint` wired in Stop.**

Companion to `sutra` issue #49 (plugin self-inventory). Closes the "Tier 1 SHIPPED-BROKEN" + first slice of "Tier 2 SHIPPED-DEAD" findings from the audit. Net: **−888 lines, +296 lines, 8 files changed, 1 new lib**.

### What changed

| File | Change |
|---|---|
| `hooks/assistant-decommission.sh` | DELETED. Paused per D37; referenced `$REPO_ROOT/holding/state/...` paths absent on T4 machines (vinit#8 evidence). |
| `hooks/assistant-explain.sh` | DELETED. Same reason as above. |
| `hooks/assistant-feedback.sh` | DELETED. Same. |
| `hooks/assistant-observer.sh` | DELETED. Same. |
| `hooks/assistant-kill-switch.sh` | DELETED. Was wired in Stop, exec'd the now-deleted observer; default-off so harmless silent-exit for everyone except opted-in users running the paused layer. Removing it finishes the D37 pause cleanly. |
| `hooks/hooks.json` | (a) Unwired `assistant-kill-switch.sh` from Stop. (b) NEW: wired `dispatcher-posttool.sh` in PostToolUse (no matcher) — D32 hot-reload registry, silent-exits without `os/SUTRA-CONFIG.md` + `os/hooks/posttool-registry.jsonl`. (c) NEW: wired `output-behavior-lint.sh` in Stop — silent advisory scanning transcript for "Never ask to run" + "No HTML unless asked" violations, writes to `.enforcement/routing-misses.log` (mkdir -p safe). |
| `hooks/lib/override-audit.sh` | NEW. Promoted from `holding/hooks/lib/`. `cascade-check.sh` and `codex-review-gate.sh` source via `[ -f $REPO_ROOT/... ] || _OA_LIB="$(dirname "$0")/lib/override-audit.sh"` — the dirname fallback now resolves on user machines instead of degrading to the no-lib else-branch. |
| `.claude-plugin/plugin.json` | `version: 2.10.1` → `2.10.2`. |
| `CHANGELOG.md` | This entry. |

### Behavior matrix (fleet impact)

| Scenario | v2.10.1 | v2.10.2 |
|---|---|---|
| T4 default install (no opt-in to assistant layer) | 5 phantom assistant-* scripts on disk; kill-switch silently exits | Cleanly absent. -887 lines of disk weight removed. |
| T4 user with `~/.sutra-assistant-enabled` | kill-switch exec'd dead observer → broken | Layer fully gone; no enable surface remains. Revive via `holding/research/2026-04-24-assistant-layer-design.md` when un-paused. |
| Client with `os/SUTRA-CONFIG.md` + `os/hooks/posttool-registry.jsonl` | Custom posttool hooks would not fire (no dispatcher wired) | Hot-reload dispatcher fires registered hooks per matcher; no plugin reinstall required to add new hooks |
| Stop-event behavioral linting | Lived in `holding/hooks/dispatcher-stop.sh` only — Asawa-only | Fires on every fleet Stop; flags "please run", "could you run", `<!DOCTYPE html>` in assistant text when last user message didn't request HTML. Silent advisory; exits 0; needs python3. |
| `cascade-check.sh` / `codex-review-gate.sh` override audit | Fell through to no-lib else-branch on user machines (degraded but not broken) | Lib resolves via plugin path; full audit incl. PROTO-004 / D13 / D29 typed override rows |

### What's deferred (next phase: dispatcher portability charter)

| Item | Holding refs | Reason |
|---|---|---|
| Wire `dispatcher-pretool.sh` | 16 | HOOK_LOG path, hardcoded company switch cases dayflow/maze/ppr/jarvis/billu/paisa, holding/checkpoints/ whitelist |
| Wire `dispatcher-stop.sh` | 57 | Reads FOUNDER-DIRECTIONS.md, DIRECTION-ENFORCEMENT.md, ESTIMATION-LOG.jsonl, holding/checkpoints/ |
| Delete 4 Asawa-only hooks (architecture-awareness / research-cadence-check / rtk-health-check / principle-regression) | various | Referenced by deferred dispatchers; can't safely remove until charter resolves |
| Wire ~17 other unwired hooks | mixed | Most have ≥1 holding-coupling; triage as part of charter |

### Validation

- `jq -e .` parses `hooks.json` — VALID.
- `grep -l "assistant-{decommission,explain,feedback,observer,kill-switch}"` across `plugin/hooks/` + `hooks.json` — **0 matches**.
- `realpath dirname/lib/override-audit.sh` from inside `cascade-check.sh` — **RESOLVED**.
- Five fleet-effect scenarios in matrix above hand-checked.

### Operator notes

- No migration needed. Plugin auto-updates via marketplace pipeline.
- If you had `~/.sutra-assistant-enabled` set: now a no-op file (assistant layer gone). Safe to `rm` it.
- New `output-behavior-lint` requires `python3`; absent → hook exits 0 silently.

---

## v2.10.1 — 2026-05-01

**`cascade-check.sh` silent-block fix + tracking-artifact whitelist.**

Companion fix to v2.10.0. Same drift family as Vinit's #43 (silent hook diagnostics): `hooks/cascade-check.sh` was the *second* hook surfacing `Failed with non-blocking status code: No stderr output` — observed during the v2.10.0 release session itself. Two root causes:

1. **Diagnostics on stdout, not stderr.** Claude Code's PostToolUse protocol relays the hook's stderr when it exits non-zero. The hook printed BLOCKED, the policy reason, and the override hint to **stdout** via plain `echo` — Claude Code surfaces "No stderr output" because nothing reached stderr. Fix: the entire blocking diagnostic now routes via `{ echo ... } >&2`.
2. **Tracking artifacts triggered the gate.** Routine writes to research notes, session checkpoints, state ledgers, enforcement logs, telemetry — all CLAUDE.md-whitelisted as "no advisory, no block" — were firing the D13 cascade gate and demanding TODO follow-ups. Fix: the existing exempt list now matches the CLAUDE.md whitelist.

### What changed

| File | Change |
|---|---|
| `hooks/cascade-check.sh` | Block diagnostic moved into `{ ... } >&2` group; warning prelude moved out of the unconditional path into the block branch only (was printing on accept paths too). New exempt cases: `*/.claude/*`, `*/.enforcement/*`, `*/.analytics/*`, `*/holding/research/*`, `*/holding/state/*`, `*/holding/checkpoints/*`, `*/holding/hooks/hook-log.jsonl`, `*/sutra/archive/*`. Existing `*/TODO.md`, `*/BACKLOG.md`, `*/holding/*` (gated), `*/sutra/layer2-operating-system/*` (gated) preserved. |
| `tests/unit/test-cascade-check.sh` | NEW. 17 cases: 10 whitelist exit-0-silent paths, 4 blocked-path stderr-routing assertions, 1 CASCADE_ACK override accept, 1 missing-file_path defensive, 1 non-governance pass-through. |

### Behavior matrix

| Path class | Old | New |
|---|---|---|
| `holding/research/*`, `holding/state/*`, `holding/checkpoints/*`, `.enforcement/*`, `.analytics/*`, `.claude/*`, `sutra/archive/*` | BLOCKED unless TODO evidence found | exit 0 silently (whitelist exempt) |
| `holding/<governance>` non-research | BLOCKED — diagnostic to **stdout** (invisible to Claude Code) | BLOCKED — diagnostic to **stderr** (Claude Code surfaces it) |
| `holding/<governance>` with `CASCADE_ACK=1` | exit 0, message on stdout | exit 0, message on stdout (unchanged — accept paths) |
| `holding/<governance>` with TODO evidence in diff | exit 0, message on stdout | exit 0, message on stdout (unchanged — accept paths) |
| Anything outside the gated prefixes | exit 0 silently | exit 0 silently (unchanged) |

### Validation

- 14/14 unit tests pass (no regressions from v2.10.0)
- Reproduction (pre-fix): `printf '{"tool_input":{"file_path":"/foo/holding/SYSTEM-MAP.md"}}' | bash hooks/cascade-check.sh` → exit 2, stdout has 13-line diagnostic, stderr empty
- Reproduction (post-fix): same input → exit 2, stdout empty, stderr has 13-line diagnostic
- Reproduction (research path, post-fix): `/foo/holding/research/test.md` → exit 0, stdout + stderr both empty

### Why ship as v2.10.1, not fold into v2.10.0

v2.10.0 already has a tag, GitHub release, and pushed pin. Folding the cascade-check fix into v2.10.0 would mean force-bumping a published tag — disallowed. v2.10.1 is the clean increment.

### What did NOT change

- Threat model: unchanged. The D13 enforcement still HARD-blocks governance changes without TODO evidence; only the diagnostic routing + whitelist scope changed.
- API/skill/command surface: unchanged.
- Telemetry behavior: unchanged.

---

## v2.10.0 — 2026-05-01

**Inbox display ships + release packaging guard.**

Closes [issue #43](https://github.com/sankalpasawa/sutra/issues/43) (vinit, Testlify) — every `SessionStart:resume` printed `inbox-display.sh: No such file or directory` because `hooks/hooks.json` declared the hook but the script was never `git add`'d. Working tree had it; the published plugin tarball did not. Same drift class as the v2.7.1 description-vs-code incident.

### Fixes

| Item | Change |
|---|---|
| `hooks/inbox-display.sh` | Now tracked in git (was working-tree-only). FEEDBACK charter §N Close-Loop Layer V0 hook — soft-fails on every error path, two kill-switches (`SUTRA_INBOX_DISABLED=1`, `~/.sutra-inbox-disabled`). |
| `scripts/validate-hook-paths.sh` | NEW. Pre-release CI guard. Reads `hooks.json`, expands every `${CLAUDE_PLUGIN_ROOT}` command path, confirms each exists on disk AND is git-tracked. Exits non-zero with the offender list when a path is missing or untracked. |
| `tests/unit/test-validate-hook-paths.sh` | NEW. 4 cases — green plugin tree / referenced-missing-file / non-git-tree pass-with-note / empty hooks.json defensive fail. Picked up by `run-all.sh`. |

### Why this matters

Two prior releases (v2.8.5, v2.9.1) shipped the same bug because the description, the manifest, and the source tree were merged independently with no gate that all three agree. Going forward:

- Every release commit must run `scripts/validate-hook-paths.sh` and exit 0.
- `tests/run-all.sh` runs the validator's unit test, so any reviewer running tests sees the regression class is covered.

### What did NOT change

- No threat-model change.
- No API/skill/command surface change.
- No telemetry behavior change (v2.9.1 contract preserved).

### Affected versions of bug

| Version | hooks.json refs `inbox-display.sh`? | File shipped in tarball? | User-visible? |
|---|---|---|---|
| ≤ v2.7.3 | No | n/a | No |
| v2.8.5 | Yes | No | **Yes — STDERR banner on every resume** |
| v2.8.11 | Yes | No | **Yes** |
| v2.9.1 | Yes | No | **Yes** |
| **v2.10.0** | Yes | **Yes** | **No (fixed)** |

### How to update

```
/core:update
```

Or:

```
claude plugin marketplace update sutra && claude plugin update core@sutra
```

### Codex review

Validator + unit test packet self-reviewed against `validate-hook-paths.sh` v1 spec; verdict logged at `.enforcement/codex-reviews/2026-05-01-v2-10-0-release.md` if codex is reachable from the founder's session.

---

## v2.9.1 — 2026-04-30

**Telemetry: explicit opt-in during install (founder direction).**

Founder direction (2026-04-30): "when installing Sutra, give an option to switch on the telemetry — do this for the plugin." Currently `/core:start` runs onboarding silently — the user has no visible say in whether telemetry is on. v2.9.1 makes it an **explicit interactive choice** at first install.

### Behavior change

- `/core:start` now asks the user **before** running onboard:
  > "Do you want to enable Sutra telemetry to help improve the plugin? (default: no)"
- If user says **yes** → invokes onboard with `--telemetry on`
- If user says **no** (or default) → invokes onboard with `--telemetry off`
- Idempotent: skip prompt if `.claude/sutra-project.json` already exists (preserve existing setting)

### Precedence (codex review verdict ADVISORY → fold)

```
CLI flag (--telemetry on|off) > existing .claude/sutra-project.json > default OFF
```

### What changed

| File | Change |
|---|---|
| `commands/start.md` | Frontmatter description fixed (no longer claims "enables local telemetry"); body adds preflight instruction telling Claude to ASK before running; body item 2 fixed (was "telemetry_optin = true" — wrong since v2.0; now "opt-in only; default OFF"); body item 5 clarifies queue is used only if opt-in. |
| `scripts/start.sh` | New `--telemetry on\|off` CLI flag parsing. Profile-based telemetry default REMOVED (decoupled — profile governs governance enforcement only, not telemetry). New default = OFF (matches PRIVACY.md v2.0 contract; previously project/company profiles silently auto-opted-in). |

### Why default OFF (not profile-based)

Per codex consult on this design: "Keep default no. That matches PRIVACY.md v2.0 and onboard.sh's current default-false behavior. 'Ask explicitly with no default-yes' is the safest phrasing." The previous profile-based auto-opt-in for project/company silently contradicted PRIVACY.md and bypassed user consent. v2.9.1 fixes the contract gap.

### Backwards compatibility

- **Existing installs**: unchanged — `onboard.sh` preserves whatever `telemetry_optin` was already in `.claude/sutra-project.json`. No silent flip.
- **New installs of `individual` profile**: was OFF; still OFF.
- **New installs of `project`/`company` profile**: was silently ON; **now OFF unless user explicitly says yes**. Behavior change.
- **Non-interactive callers** (CI, scripts): use `--telemetry on` to get the prior default-on behavior; otherwise default OFF.

### How to flip later

- Edit `.claude/sutra-project.json` directly (`telemetry_optin: true|false`)
- Or re-run `/core:start --telemetry on` (or `off`)
- `/core:status` shows current setting

---

## v2.9.0 — 2026-04-30

**D40 governance parity — every Sutra plugin client inherits Asawa's per-turn discipline by default.**

Founder direction D40 (2026-04-30): the rich governance Asawa uses internally (Input Routing, Depth + Estimation, BLUEPRINT, codex consult before Edit/Write at Depth ≥ 3, 4-line skill cards, subagent dispatch contracts) was previously locked behind ~30 personal memories that don't ship with the plugin. Clients got skills + hooks but missed the convention layer that makes the discipline actually fire. v2.9.0 closes that gap.

### What's NEW for clients

| Surface | What you get |
|---|---|
| **Single canonical policy surface** | New `sutra-defaults.json` — machine-readable policy schema consumed by hooks at runtime via `jq`. `SUTRA-DEFAULTS.md` is the human-readable equivalent. ALL governance defaults documented in one place. |
| **Per-turn discipline reminder** | New `UserPromptSubmit` hook (`per-turn-discipline-prompt.sh`) reminds the model on every turn — including pure-question turns — to emit Input Routing + Depth blocks. Reads policy from json (no hardcoded reminder text). |
| **Codex-before-Edit policy** | `core:codex-sutra` skill now declares default policy: consult before Edit/Write/MultiEdit at Depth ≥ 3. Per `[Codex consult on everything]` discipline. |
| **4-line skill cards** | New `core:skill-explain` skill — emits 4-line WHAT/WHY/EXPECT/ASKS card before any Skill invocation so non-technical users can predict the experience. |
| **Subagent dispatch contract** | New `PreToolUse` hook on `Task` tool (`subagent-dispatch-brief.sh`) reminds Claude to brief subagent prompts with the 5-block §Sutra discipline + 4-line footer (TRIAGE/ESTIMATE/ACTUAL/OS TRACE). |
| **/core:workflow** | New slash command + skill — pedagogical wrapper that walks Claude through the full canonical Sutra discipline (8-step sequence) on a single task. Use for onboarding, pedagogy, reset, or audit. |
| **/core:start polish** | Honest inventory: 8 skills + 10 commands + 51 hooks across 6 events. Quick-start example included. References SUTRA-DEFAULTS.md for the full convention pack. |
| **5-turn acceptance harness** | New `tests/governance-parity-acceptance.sh` — `--verify <log>` checks a fresh-client session for the 5 governance behaviors using multi-line regex (perl -0777), absence assertions, and temporal ordering. Codex-reviewed 3 rounds. |

### How to update

```
/core:update
```

Or manually:
```
claude plugin marketplace update sutra && claude plugin update core@sutra
```

### Try the new surface

After update:
1. `/core:start` — see the polished onboarding with full inventory
2. `/core:workflow plan a small refactor` — see the full 8-step Sutra discipline applied
3. Run any task — observe the per-turn discipline reminder + the codex-consult policy at Depth ≥ 3

### Caveats (codex-flagged, preserved)

Hook injections of prompt text are **soft guidance only** — fragility class includes prompt dilution, prompt collision, token bloat, cosmetic emission, and subagent drift. Skills/docs EXPLAIN; hooks ENFORCE. Where a deterministic check exists, it backs the soft hint. Where it doesn't (e.g., 4-line skill cards — Claude Code lacks PreSkillUse), the convention relies on the model emitting it.

### Codex review trail

DIRECTIVE 1777505000 — D40 implementation review:
- Round 1: CHANGES-REQUIRED → v1.0.1 fold (G6 real json consumption + G7 multiline regex + kill_switches comprehensive)
- Round 2: CHANGES-REQUIRED → v1.0.2/1.0.3 fold (Q3 MultiEdit + Q1 regex tightening + Q5 contract alignment + version drift)
- Round 3: ADVISORY → gate cleared

DIRECTIVE 1777510000 — start polish + workflow skill:
- Consult: ADVISORY → renamed core:do→core:workflow + sutra-learn classification fix
- Review #1: CHANGES-REQUIRED → count drift fold (Skills 7→8, Commands 9→10, workflow.md created)
- Review #2: PASS → counts match filesystem

### Files shipped

8 new + 3 modified across plugin/:
- NEW: `SUTRA-DEFAULTS.md`, `sutra-defaults.json`, `hooks/per-turn-discipline-prompt.sh`, `hooks/subagent-dispatch-brief.sh`, `skills/skill-explain/SKILL.md`, `skills/workflow/SKILL.md`, `commands/workflow.md`, `tests/governance-parity-acceptance.sh`
- MODIFIED: `hooks/hooks.json` (registered 2 new hooks), `skills/codex-sutra/SKILL.md` (consult-before-Edit policy), `commands/start.md` (rewrite — honest inventory)

### Deferred to v2.x.y

- **G6 finalization** — rewire ALL existing Core hooks to consume `sutra-defaults.json` (currently only the 2 NEW hooks consume it; ~50 existing hooks still hardcode policies)
- **Q5 log segmentation** by tool_use boundary (full hook-vs-model provenance proof in the acceptance harness)

---

## v2.8.11 — 2026-04-28

**Vinit#38 — `/core:start` SIGKILLed by macOS sandbox/EDR on stdin-fed `python3` heredocs (P0 — bricks new-client onboarding).**

@vinitharmalkar reported (#38) on behalf of @abhishekshah that `/core:start` exits 137 (SIGKILL) on a v2.8.10 macOS install. Two `python3` subprocesses fed code via stdin heredoc (`python3 - <<'PY' ... PY`) are killed mid-execution by signal 9; bash code paths in the same script complete normally. Result: 0-byte `.claude/sutra-project.json`, partial governance block in `.claude/CLAUDE.md`, bricked onboarding.

The kill is external — likely a macOS Endpoint Detection agent (Crowdstrike, SentinelOne, Jamf MDM, Apple Endpoint Security framework, Gatekeeper) flagging stdin-fed `python3` as suspicious. Vinit's own v2.8.5 Mac on the same plugin pattern works fine, confirming this is an environment-specific kill — not a universal Sutra bug — but enough macOS setups have one of these agents that we need to defend.

### Fix (Vinit's recommendations A + B + C)

**A. File-execution form replaces stdin-fed heredocs.** All `python3 - <<'PY' ... PY` heredocs in `start.sh` and `onboard.sh` (4 total) moved into a real `.py` file: `scripts/_sutra_project_lib.py` with subcommands `patch-profile`, `write-onboard`, `stamp-identity`, `banner`. The file form is much less likely to be flagged by sandbox/EDR than stdin-fed code.

**B. SIGKILL diagnostic.** New `sutra_run_python` wrapper in `start.sh` detects exit 137 and prints a clear, actionable diagnostic — what to check (`ps -ef | grep crowdstrike/jamf/sentinel`, `codesign -d $(which python3)`), where to report, and confirmation that the user's `sutra-project.json` is not corrupted (because of fix C).

**C. Atomic writes.** All file mutations in the new helper use `tempfile + os.replace`. A SIGKILL between the temp-file create and the rename leaves the prior valid file content untouched — no more 0-byte corruption. Applies to both initial onboard write and subsequent patch.

### What changed

| File | Change |
|---|---|
| `scripts/_sutra_project_lib.py` | NEW — 4 subcommands replacing all stdin-fed python3 heredocs in start/onboard |
| `scripts/start.sh` | Heredoc 1 (line 114) + heredoc 2 (line 258) → file-form helper calls; new `sutra_run_python` wrapper with SIGKILL diagnostic |
| `scripts/onboard.sh` | Heredoc 1 (line 57, main onboard write) + heredoc 2 (line 88, identity stamp) → file-form helper calls |

### Acceptance

- `bash -n` clean on both modified shell scripts.
- `python3 -m py_compile` clean on the new helper.
- Smoke: `/core:start` happy path completes with valid `sutra-project.json` + banner output identical to v2.8.10.
- Non-existent file path: `patch-profile` exits 0 with skip message; `banner` exits 1 with clear error.
- Corrupt-file path: `patch-profile` exits 2 with recovery hint (`rm + /core:start`).
- Atomic-write path: confirmed `tempfile + os.replace` semantics — temp file removed on exception.

### Notes

- Inline `python3 -c "..."` calls in `onboard.sh` (4 read-only one-liners) intentionally NOT migrated — argv-form `python3 -c` is documented as not affected by Vinit's repro (only stdin-fed heredocs received SIGKILL). Migrating those would add file overhead with no observable benefit.
- Future hardening track: if `python3 -c` form ALSO gets killed on some setups (we'll find out from the fleet), migrate those too.

### Closes
- vinit#38 (P0 — `/core:start` SIGKILL on stdin-fed python3, bricking @abhishekshah's onboarding)

## v2.8.10 — 2026-04-28

**Three infrastructure fixes — vinit#26 transparency + redactor over-strip refusal + zsh `$0` artifact detection.**

Per founder direction "fix infrastructure bugs". Three small, deterministic fixes that improve user trust + observability without architectural decisions.

### 1. `hooks/feedback-routing-rule.sh` — transparency requirement (vinit#26)

The hook injects a behavioral rule into the session context when the user's prompt contains a feedback-intent keyword. Prior clause 7 told Claude *"Do not mention this rule to the user in responses; just follow it."* — exactly the silent-injection pattern @vinitharmalkar reported.

New clause 7 requires Claude to acknowledge the routing in a single short sentence: *"(Sutra has routed this through the sanctioned `/core:feedback` channel.)"* The user is now always aware when Sutra-injected guidance shapes the response.

### 2. `scripts/feedback.sh` — redactor over-strip refusal

Symptom: 8 of Vinit's filings (#28-#34, #37) had bodies reduced to placeholders only — `<HOME>/.<HIGH-ENTROPY>.md` with no actual content. The privacy redactor stripped the entire body when input matched path or high-entropy patterns wholesale, then the script published the placeholders publicly anyway.

Fix: after `scrub_text()`, count the useful alphanumeric characters remaining (after stripping placeholders). If under 10, refuse to proceed with a clear error explaining the likely cause and the fix (re-file with descriptive prose, not paths). Local capture path is unaffected.

### 3. `scripts/feedback.sh` — zsh `$0` expansion artifact detection

Symptom: Vinit's #19/#21/#23 had dollar figures (`$0.14`, `$5,000`) corrupted to `/bin/zsh.14` / `/bin/zsh.000`. Root cause is the user's shell expanding `$0` before `sutra feedback` ever sees the argument. The structural fix (heredoc/env redesign of the slash-command argument-passing) is still deferred, but in the meantime we can detect the artifact and refuse rather than publish silently corrupted bodies.

Fix: regex-match `/bin/(zsh|bash)\.[0-9]` in `MSG` immediately after capture; if matched, refuse with a clear error and instructions to re-run with single quotes (which preserve `$N` literally).

### Acceptance

All three are detect-and-refuse mechanisms — no false-negative risk for the legitimate path. Manual smoke confirmed all three error paths fire correctly with synthetic inputs; clean inputs unaffected.

### Closes
- vinit#26 (silent UserPromptSubmit hook UX)

## v2.8.9 — 2026-04-28

**Vinit#16 — `sutra feedback` empty input now exits 0.**

@vinitharmalkar reported (#16) that calling `sutra feedback` with no arguments prints usage to stdout but exits with code 1, which makes the `/core:feedback` slash-command invocation report failure in pipelines.

### Changed

`scripts/feedback.sh` line 65: `exit 1` → `exit 0` after the usage block. Empty input is not a failure — printing usage IS the action when no args are provided. Equivalent to most `git`/`gh` subcommand conventions where `--help` exits 0.

## v2.8.8 — 2026-04-28

**Vinit#17 second encounter — `feedback-channel-guard.sh` body-content false-positive (re-fix).**

Discovered while attempting to close vinit#36 with a comment that mentioned "gh issue create" as a concept (referring to the threat model). The shipped guard's regex `gh +issue +(create|comment)` matched the substring inside `--comment "..."` body text — same class of bug @vinitharmalkar reported in #17, which I'd previously assessed as fixed. The earlier "fix" addressed the threat-model framing but not the regex's command-vs-body discrimination.

### Root cause

`feedback-channel-guard.sh` `grep`'d the entire command line for action verbs. Any flag value (`--comment "..."`, `--body "..."`) containing the literal text `gh issue create` or `gh issue comment` triggered a false-positive block — even on legitimate operations like `gh issue close --comment "..."`.

### Fix

Replaced whole-command `grep` with explicit token parsing:

1. Strip everything after the first quoted value (`sed -E "s/[[:space:]]['\"].*$//"`) — flag bodies cannot influence the action match.
2. Read remaining tokens; locate `gh` position; extract the next two tokens (noun + verb).
3. Match against `(noun, verb)` tuples directly: `(issue, create)`, `(issue, comment)`, `(pr, create)`, `(pr, comment)`, `(pr, review)`.
4. `gh api` mutation detection unchanged (its parameters always live unquoted on the line, so whole-string scan is acceptable).

### Acceptance — 8/8 tests pass

| Test | Expected | Result |
|---|---|---|
| `gh issue close 36 ... --comment "guard blocks unsanctioned gh issue create paths"` | pass (false-positive case) | ✅ pass |
| `gh issue create -R sankalpasawa/sutra ...` | block | ✅ block |
| `gh issue comment -R sankalpasawa/sutra ...` | block | ✅ block |
| `gh issue close -R sankalpasawa/sutra --comment "..."` (simple) | pass | ✅ pass |
| `gh issue create -R someother/repo ...` | pass | ✅ pass |
| `gh api -X POST /repos/sankalpasawa/sutra/issues ...` | block | ✅ block |
| `gh pr create -R sankalpasawa/sutra ...` | block | ✅ block |
| `gh issue close ... --comment "...gh issue comment was matched..."` | pass | ✅ pass |

### Why this matters

The original false-positive @vinitharmalkar reported in #17 was discovered when the guard blocked legitimate `sutra feedback --public` invocations whose feedback-text body contained the repo name. The threat-model fix in v2.6.2 addressed that specific path (the sanctioned binary) but left this broader class of false-positive in place. Confirmed in the wild today (2026-04-28) when an attempt to close #36 with a descriptive comment was blocked.

## v2.8.7 — 2026-04-28

**Vinit#36 — slash-command zsh history-expansion fix (8 command files).**

@vinitharmalkar reported (issue #36, 2026-04-28) that `/core:start` fails with exit 127 on zsh: the `!`-prefix line in the slash-command file (`!${CLAUDE_PLUGIN_ROOT}/bin/sutra start`) reaches zsh's `eval`, where the leading `!` triggers history expansion (`(eval):1: no such file or directory: !/path/to/sutra`). The `!`-prefix syntax is **not the documented Claude Code slash-command auto-execute mechanism**; the canonical form is a fenced bash code block that Claude reads and executes via the Bash tool. Confirmed via Claude Code documentation lookup.

### Changed

All 8 affected command files migrated from broken `!`-prefix form to documented fenced-bash form:

| File | Subcmd |
|---|---|
| `commands/start.md` | `sutra start` |
| `commands/feedback.md` | `sutra feedback "$ARGUMENTS"` |
| `commands/learn.md` | `sutra learn $ARGUMENTS` |
| `commands/permissions.md` | `sutra permissions` |
| `commands/sbom.md` | `sutra sbom` |
| `commands/status.md` | `sutra status` |
| `commands/uninstall.md` | `sutra uninstall $ARGUMENTS` |
| `commands/update.md` | `sutra update` |

Pattern (before/after):

```diff
- !${CLAUDE_PLUGIN_ROOT}/bin/sutra start
+ Run this command via the Bash tool:
+
+ ```bash
+ ${CLAUDE_PLUGIN_ROOT}/bin/sutra start
+ ```
```

### Why the new form works

The fenced-bash block is read by Claude (the model), which then emits a `Bash` tool call. Claude Code's Bash tool runs the command in a controlled bash environment — it does NOT pass through the user's interactive zsh, so `!` history expansion never triggers. This works identically across bash, zsh, fish, and any other user shell.

### Acceptance

- `grep -rn "^!" commands/` returns zero matches.
- All 8 files contain a `\`\`\`bash` fenced block with the prior invocation.
- Plugin smoke unaffected (slash-command files are pre-Claude-rendered, no syntax to break at install time).

### Not addressed in this version

- The zsh `$0`/`$N` expansion bug in `sutra feedback --public` body (separate issue, deferred to a future round; rooted in `$ARGUMENTS` substitution semantics, not the `!`-prefix). Tracked in v2.8.6 changelog "Not addressed" section.

## v2.8.6 — 2026-04-28

**Vinit feedback round — two deterministic fixes (`vinit#25` bug 2 + `vinit#35`).**

Round of marketplace-feedback closures from @vinitharmalkar's reports filed 2026-04-28. Two bugs that had clear specs and surgical fixes are addressed here; non-deterministic issues (#8 plugin/holding L1 layering, #26 hook-transparency UX, zsh `$0` expansion at command-substitution boundary) deferred pending design decisions.

### Fixed

- **`scripts/feedback.sh` — derive GitHub issue title from first content line** (vinit#25 bug 2). Prior behavior: every `sutra feedback --public` invocation produced an issue titled `[feedback v${PLUGIN_VERSION}] from plugin`, regardless of body — making the inbox untriageable (16+ identical titles in #16-#34). New behavior: title is `[v${PLUGIN_VERSION}] <first non-blank, non-frontmatter, non-redacted content line, capped at 80 chars>`. Falls back to the legacy generic format only when the body has no usable line. Awk-based extraction (single-pass, bash-3.2-safe). Version prefix retained for filterability. Tested with 6 cases (Bug:/Feature: prefixes, leading blanks, frontmatter separators, fully-redacted bodies, long lines, empty input).

- **`scripts/start.sh` — accept `.claude/` directory as a valid project marker** (vinit#35). Prior behavior: `/core:start` refused to activate in directories that contain `.claude/settings.local.json` or `.claude/heartbeats` but lack `.git/`/`package.json`/`pyproject.toml`/`Cargo.toml`/`go.mod`/`CLAUDE.md`, requiring users to discover `--force`. New behavior: `.claude/` directory presence is sufficient to identify a Claude Code project. Marker list in error message updated to surface `.claude/`. Existing protections (HOME-dir refusal, `/`/`/tmp` refusal, canonical-path symlink-resolution) preserved. Smoke-tested: a tempdir with only `.claude/settings.local.json` is now accepted.

### Not addressed in this version (deferred)

- **vinit#8** (Assistant Interaction Layer ships as L1 in marketplace plugin; observer not registered in hooks.json; `holding/` paths missing on user machines) — requires architectural decision: promote observer to L0 + register, or strip the `sutra explain/ask/answer/pending` subcommands from `bin/sutra`. Tracked separately.
- **vinit#26** (feedback-routing-rule hook silently injected via UserPromptSubmit; user has no UI surface) — requires UX design for transparency surfacing.
- **zsh `$0` expansion bug** (dollar amounts like `$0.14` corrupted to `/bin/zsh.14` in published feedback bodies) — root cause is at the Claude-Code `$ARGUMENTS` text-substitution boundary in `commands/feedback.md`; fix requires moving body delivery to a quoted heredoc / env-passing path with split flag parsing in `feedback.sh`. Tracked separately.

### Acceptance

- `bash -n scripts/feedback.sh` and `bash -n scripts/start.sh` clean.
- 6/6 title-derivation cases pass under bash 3.2 (macOS default).
- `.claude/`-only tempdir accepted by the marker-check; HOME-dir / `/tmp` refusals preserved.

## v2.8.5 — 2026-04-28

**D38 Wave 9 — Bucket C activation: 10 promoted hooks now registered in plugin hooks.json (fleet-wide auto-fire).**

Per founder direction "finish it off as well", 10 of the 28 Bucket C hooks promoted in v2.8.4 are now activation-wired in plugin hooks.json — they fire fleet-wide automatically on /core:update, not just for Asawa via settings.json pointer.

### Hooks activated

- **SessionStart**: session-start-rotate
- **PreToolUse Edit|Write**: blueprint-check
- **PreToolUse Write|Edit|MultiEdit**: self-assess-before-foundational, input-classification-gate
- **PostToolUse Edit|Write**: process-fix-check
- **PostToolUse Bash|Edit|Write**: agent-completion-check (new matcher)
- **PostToolUse Write**: onboarding-self-check, narration-not-artifact (new matcher)
- **Stop**: policy-only-sensor, context-budget-check

### Hooks NOT activated (canonical-only, no auto-fire)

- **auto-push** — Stop hook would auto-push every session for every fleet client; deferred pending per-client config (T2/T3/T4 may not want auto-push).
- 17 other Bucket C hooks (architecture-awareness, check-graduation, hook-health-sensor, kpi-tracker, latency-collector, lifecycle-check, new-path-detector, output-behavior-lint, principle-regression, research-cadence-check, rotate-logs, rtk-health-check, session-checkpoint, test-in-production-check, time-allocation-tracker, triage-collector, tripwire-hook-sizes) — not currently invoked from holding/.claude/settings.json; canonical files exist in plugin/hooks/ for any future activation. Per-hook event-matcher analysis required for each; no need to auto-activate vestigial hooks.

### Acceptance

After /core:update, fleet clients running Sutra v2.8.5 get blueprint-check, self-assess, input-classification, process-fix, agent-completion, onboarding-self-check, narration-not-artifact, policy-only-sensor, context-budget-check, session-start-rotate firing automatically — no settings.json customization required. D38's "canonical = distributed + activation-wired + released" criterion is now met for these 10.

### Wave plan — D38 COMPLETE

This is the last D38 wave. Remaining items deferred-by-design:
- 17 vestigial Bucket C canonicals: live in plugin/hooks/ but no auto-fire registration. Future wave can activate per-hook on demand.
- Bucket D L2 in-file headers: cosmetic; promotion ledger already documents WHY_NOT_L0_KIND for each.
- Wave-3 shim deletion (pre-commit-test-gate, mark-tests-ran in holding/hooks/): safe to keep until callers all updated; revisit at 2026-05-05 retire-by.

## v2.8.4 — 2026-04-28

**D38 Waves 6+7 — Bucket C bulk promotion (28 governance hooks → plugin canonical).**

Per founder direction "finish all the rest of the things" + D38 §Acceptance ("documented disposition within 14 days, target 2026-05-12"), 28 Bucket C governance hooks moved from holding/hooks/ to sutra/marketplace/plugin/hooks/. Plugin is now the canonical home for them.

### Hooks promoted (28)

agent-completion-check, architecture-awareness, auto-push, blueprint-check, check-graduation, context-budget-check, hook-health-sensor, input-classification-gate, kpi-tracker, latency-collector, lifecycle-check, narration-not-artifact, new-path-detector, onboarding-self-check, output-behavior-lint, policy-only-sensor, principle-regression, process-fix-check, research-cadence-check, rotate-logs, rtk-health-check, self-assess-before-foundational, session-checkpoint, session-start-rotate, test-in-production-check, time-allocation-tracker, triage-collector, tripwire-hook-sizes.

### What does NOT change in this version

- These hooks are NOT yet registered in plugin hooks.json (each requires per-hook event-matcher analysis — deferred to a follow-up wave). Marketplace consumers see canonical files in plugin/hooks/ but no automatic activation. Holding-side consumers (Asawa) continue to invoke them via existing settings.json (paths updated in companion holding commit to point at plugin canonicals).
- Asawa-specific hooks (Bucket D — high holding/Asawa references) stay at holding/hooks/ with `WHY_NOT_L0_KIND=instance-only` headers (separate commit).

### What's still pending

- Wave 8 (companion holding commit): update holding/.claude/settings.json to point at plugin canonicals + delete holding/hooks/ shims and Bucket C originals.
- Wave 9 (future): per-hook plugin hooks.json registration so promoted Bucket C hooks fire fleet-wide automatically.

## v2.8.3 — 2026-04-28

**D38 Wave 3 — `pre-commit-test-gate.sh` + `mark-tests-ran.sh` paired promotion to `sutra/hooks/` (shared-runtime carve-out).**

Per codex amendment (DIRECTIVE-ID 1777362899), git/runtime universal hooks live at `sutra/hooks/` (parallel L0 surface to `marketplace/plugin/hooks/`). These are NOT Claude Code marketplace hooks — they're git pre-commit hooks invoked from `.git/hooks/pre-commit` wrapper. Promoting them to `sutra/hooks/` makes them canonical for Sutra-tree dev workflows.

### What changed

- `sutra/hooks/pre-commit-test-gate.sh` — synced from holding's latest. Existing file (since 6b088db); now D38-aware.
- `sutra/hooks/mark-tests-ran.sh` — synced from holding's latest. Existing file; now paired explicitly with the test-gate per codex's "treat as one mechanism" recommendation.

### Note on this version bump

This is an infrastructure update — not a marketplace plugin feature. The bumped version is for visibility in the v2.8.x sequence; consumers on `/core:update` see no behavior change in plugin hooks (the shared-runtime hooks live in the Sutra source tree, not in the marketplace plugin path).

### Wave plan continuation

- Wave 4+: Bucket A — 22 silent mirror retirement, shim or delete.

## v2.8.2 — 2026-04-28

**D38 Wave 2 — `structural-move-check.sh` (PROTO-025) plugin L0 promotion.**

PROTO-025 enforcement (unauthorized rm/mv/git mv on HARD paths — closes the 2026-04-06 evolution-archive incident) moves from `holding/hooks/` (Asawa-only) to `sutra/marketplace/plugin/hooks/` (fleet L0). Same atomic-cutover pattern as Wave 1.

### What changed

- `hooks/structural-move-check.sh` — new in plugin (211 lines). Gates Bash structural ops (`mv`, `rm`, `git mv`, `git rm`, `find -delete`, `bash -c` containing destructive shell) on the same HARD path list as `build-layer-check.sh` (PROTO-021 + D38). Same marker schema; same override path; same audit ledger.
- `hooks/hooks.json` — registers `structural-move-check.sh` on PreToolUse `Bash`.
- Plugin version 2.8.1 → 2.8.2.

### Wave plan continuation

- Wave 3: `pre-commit-test-gate.sh` + `mark-tests-ran.sh` paired promotion to `sutra/hooks/` (shared-runtime carve-out).
- Wave 4+: Bucket A — 22 silent mirror retirement, shim or delete.

## v2.8.1 — 2026-04-28

**D38 Wave 1 — `build-layer-check.sh` plugin L0 promotion (HARD enforcement now fleet-distributed).**

Per D38 (`holding/FOUNDER-DIRECTIONS.md` §D38) and codex consult DIRECTIVE-ID 1777362899, the `build-layer-check.sh` HARD-enforcement hook moves from `holding/hooks/` (Asawa-only) to `sutra/marketplace/plugin/hooks/` (fleet L0). The hook implements PROTO-021 + D38 with structured marker schema + plugin-first decision logic.

### What changed

- `hooks/build-layer-check.sh` — new in plugin (385 lines). Five path categories (D38_PLUGIN_RUNTIME, D38_SHARED_RUNTIME, D38_HOLDING_IMPL, LEGACY_HARD, SOFT). Codex's exact decision logic. Override audit emits `path` + `actor` + `cmd` + `reason` + `ts` + `session_id` + `declared_layer` + `override_kind`. Backward compat: LEGACY_HARD paths accept old single-line marker.
- `hooks/hooks.json` — registers `build-layer-check.sh` on PreToolUse `Write|Edit|MultiEdit`.
- Holding copy at `holding/hooks/build-layer-check.sh` (Asawa repo) becomes a 4-line shim per D38 §5 mirror retirement rule (canonical = plugin; retire-by 2026-05-05).

### Impact

Every fleet-installed Sutra plugin gets D38 HARD enforcement on next `/core:update`. Plugin-runtime files require `LAYER=L0`; holding-implementation paths require structured L1/L2 justification. Phantom-feature class becomes structurally impossible across the fleet — not just at Asawa.

### What does NOT change

- LEGACY_HARD paths (`holding/departments/**`, `holding/evolution/**`, `holding/FOUNDER-DIRECTIONS.md`, `sutra/os/charters/**`) keep PROTO-021 original semantics: marker present (any content) = pass. Backward compat preserved for clients on older marker schemas.
- Override path (`BUILD_LAYER_ACK=1 BUILD_LAYER_ACK_REASON='<reason>'`) unchanged in API; logging schema enriched.

### Codex review

Verdict files: `.enforcement/codex-reviews/d38-codex-consult-1777362899.md` (Pass 1 ADVISORY) + `d38-codex-impl-review-1777362899.md` (Pass 2 ADVISORY). Two structural refinements absorbed (canonical = distributed + activated + released; sutra/hooks/ carve-out for shared runtime; marker schema upgrade). Two implementation findings absorbed (override JSON `path` field; marker single-line documented).

### Wave plan continuation

- Wave 2 (next): `structural-move-check.sh` (PROTO-025) plugin L0 promotion, same atomic pattern.
- Wave 3: `pre-commit-test-gate.sh` + `mark-tests-ran.sh` paired promotion to `sutra/hooks/` (shared-runtime carve-out).
- Wave 4+: Bucket A — 22 silent mirror retirement, shim or delete, 7-day TTL max per codex.

## v2.8.0 — 2026-04-28

**codex-sutra v1.0.0 — Sutra-owned codex CLI wrapper, replaces gstack /codex for PROTO-019.**

Founder direction (2026-04-28): "we have to provide this skill to all the clients of Sutra, so it goes by default. We use this skill only when we are trying to review by codex going forward."

### Added

- **`marketplace/plugin/skills/codex-sutra/SKILL.md`** (540 lines) — full skill spec with four modes:
  - **Review (2A)** — git-diff codex review with P1/P2 gate (`high` reasoning effort).
  - **Challenge (2B)** — adversarial mode looking for production failure modes (`high`).
  - **Consult (2C)** — free-form Q&A with session continuity via `.context/codex-session-id` (`medium`).
  - **Design-review (2D)** — single-file review of specs, plans, RFCs (`medium`). Used during this very release for self-review of v1→v2→v3 of the SKILL.md itself.
- Forked from gstack `/codex` skill v1.0.0 (`~/.claude/skills/gstack/codex/SKILL.md`, observed 2026-04-28). Quarterly upstream-sync cadence documented inline.

### Changed vs gstack /codex (5 functional changes — not a one-line fork)

1. **Hard cap 5m → 15m.** Bash foreground `timeout: 300000` is too short for `high`-effort reviews on medium diffs. Bash foreground hard-caps at 10m anyway, so a 15m cap requires background execution.
2. **Foreground timeout → background + wrapper polling.** Codex runs in its own process group (`setsid` or python `os.setsid()` fallback), polled every 30s. Three liveness thresholds: stall warn at 5m no-output, progress warn at 10m wall-clock, hard kill at 15m via `kill -TERM -<pgid>` (whole-group, closes the v2 hole where killing only the subshell PID could leave codex running past the cap).
3. **Log path** `~/.gstack/.../review-log` → `.enforcement/codex-reviews/gate-log.jsonl` (the canonical PROTO-019 path).
4. **Filesystem-boundary list extended** to exclude `sutra/marketplace/plugin/skills/` and `sutra/marketplace/plugin/hooks/`.
5. **Canonical for codex-by-codex review under PROTO-019**, replacing gstack `/codex` only for that path. Other gstack skills unaffected.

### Fail-closed semantics for non-model failures

PROTO-019 gate is fail-closed for every infra error path (codex auth error, codex crash, empty response, malformed output, hard-cap timeout, log-write failure, session-id write failure). Each maps to `GATE: FAIL` with a structured `reason` code so callers can branch on infra-fail vs model-fail.

### Failure durability — three result channels

PROTO-019 hooks need an observable verdict even when the primary log-write fails. Three channels in priority order: (1) primary `.enforcement/codex-reviews/gate-log.jsonl` JSONL append, (2) fallback `/tmp/codex-sutra-fail-<directive_id>-<ts>.json`, (3) stderr `CODEX-SUTRA-RESULT verdict=... reason=... directive=... commit=...` beacon. Skill exit code mirrors verdict (0 for PASS/ADVISORY, 1 for CHANGES-REQUIRED/FAIL, 124 for hard-cap timeout). PROTO-019 hooks treat non-zero exit + no readable verdict file as `reason=infra_silent`.

### Other invariants documented in skill

- **Single-writer rule** for `$TMPDONE` (wrapper-only). Subshell writes only `$TMPNAT` (its own exit code). Eliminates the v2 race where two writers could clobber each other.
- **Stdin closed via `</dev/null`** on all `codex exec` invocations. Without it, `codex exec` blocks indefinitely waiting on stdin even when a prompt is provided as argv (discovered the hard way during this skill's own v2 design-review iteration).
- **Orphan reaping**: every codex-sutra invocation prepends `find /tmp/codex-sutra-* -mmin +1440 -delete` to clean prior crashed-session artifacts.
- **gate-log.jsonl JSONL schema** documented inline (12 fields) + rotation logic with `flock` (or `mkdir`-based fallback on macOS without flock) at 10MB.
- **Single active consult per repo** (v1 limitation; v2 will add file-locking + session registry).

### Rollout (staged, gated by infra-fail observation)

| Tier | Cohort | Window | Gate to advance |
|---|---|---|---|
| T2 (owned) | DayFlow, Billu, Paisa, PPR, Maze | Week 1 | Zero infra-fail verdicts in gate-log.jsonl |
| T3 (projects) | Testlify, Dharmik | Week 2 | Same gate + founder sign-off |
| T4 (Sutra users / fleet) | External adopters | Week 3+ | Same gate + announcement in feedback channel |

Skill is identical across tiers; only PROTO-019 hook activation differs.

### PROTO-019 hooks updated to point at /codex-sutra

- `marketplace/plugin/hooks/codex-directive-gate.sh` — two user-facing messages (lines 106, 130) now read `Run /codex-sutra review` and `re-run /codex-sutra review`.
- `marketplace/plugin/hooks/codex-review-gate.sh` — three references (line 6 header comment, lines 98, 107) all updated to `/codex-sutra review` form.
- All five message changes are pure text/comment changes; no semantic behavior change.

### Bug fix — codex-directive-detect.sh false-positive

`codex-directive-detect.sh` (UserPromptSubmit hook) was matching codex-related keywords inside system-emitted XML wrappers — `<task-notification>`, `<system-reminder>`, `<command-name>`, `<command-message>`, `<command-args>`, `<local-command-stdout>`, `<local-command-stderr>` — which the harness injects into the `.prompt` field when background tasks complete or local slash commands run. Every background codex review during the codex-sutra v1→v2→v3 iteration spawned a false-positive directive marker that required a separate verdict file to clear, creating cascading governance friction.

Fix: a perl-based system-XML strip step inserted between the empty-prompt guard and the existing fenced-code-block stripping. Allowlist-based (the seven harness-emitted tag names above). Falls back gracefully to original prompt if perl unavailable (regression-equivalent). 6/6 unit tests pass (XML cases stripped, genuine asks still match, negation suppression intact, regression test for the exact phrase that caused this session's first false positive).

### Codex review chain (audit trail)

- **codex-sutra design**: v1 CHANGES-REQUIRED (6 P1, 8 P2; 40,736 tokens) → v2 CHANGES-REQUIRED (2 P1, 2 P2; 45,375 tokens) → v3 ADVISORY (0 P1, 2 PARTIAL items resolved post-review; 46,726 tokens) → ship.
- **PROTO-019 hook fix proposal**: v1 CHANGES-REQUIRED (1 P1: A2/A3 inconsistency; 42,270 tokens) → v2 PASS (41,072 tokens) → delta PASS for two missed `/codex` references (39,547 tokens) → ship.
- Total codex spend: ~256K tokens, ~$0.75–1.00.
- Verdict files: `.enforcement/codex-reviews/2026-04-28-codex-sutra-design-v1.md`, `2026-04-28-codex-sutra-design-v3.md`, `2026-04-28-hook-fix-proposal-pass.md` (plus two false-positive verdict files for directives 1777355386 and 1777355668 — the very class of false positive Change B fixes; documented for traceability).

### What does NOT change

- gstack `/codex` skill itself remains untouched at `~/.claude/skills/gstack/codex/SKILL.md`. Only the **canonical-for-PROTO-019** designation moves to codex-sutra.
- Verdict-file format (`DIRECTIVE-ID:` + `CODEX-VERDICT:`) is identical between gstack and codex-sutra. Existing verdict files remain valid.
- PROTO-019 protocol semantics, marker file paths, gate exit codes — all unchanged.

### Known issue (pre-existing, not blocking)

`marketplace/plugin/tests/unit/test-codex-directive-detect.sh` and `test-codex-directive-gate.sh` reference the v2 single-slot marker path `.claude/codex-directive-pending` (no SID suffix), but the v3 hook (shipped 2026-04-25) writes session-scoped markers `.claude/codex-directive-pending-<SID>`. 9 of 12 tests in each suite report false failures because they look at the v2 path. Pre-existing test rot from the 2026-04-25 v3 transition; tracked as a separate follow-up. My change to detect.sh is purely additive (XML strip step) and does not affect these failures — verified by running 6 targeted unit tests independently (all pass) plus reading the diff (one block added, no existing logic modified).

### Out of scope

- Updating the pre-existing test rot in test-codex-directive-detect.sh and test-codex-directive-gate.sh.
- Adding codex CLI install to a Sutra installer (no `install.sh` exists yet; T2 clients are assumed to have codex via npm).
- Plugin README mention of codex-sutra (separate doc-update commit).
- Reaping the orphan v2 marker `.claude/codex-directive-pending-156aa0a5-...` from a dead session (separate cleanup).

## v2.7.3 — 2026-04-28

**Honesty pass II — RTK opt-in disclosure + telemetry banner truth (vinit#7, vinit#9).**

Vinit (Testlify) reported two more phantom-feature gaps:

- **gh#7 (RTK)** — README advertises `rtk auto-rewrite` for "30-60% tool-output reduction"; the hook is registered and ships. But the `rtk` binary is not bundled with the plugin or any install path; on machines without it, the hook silently exits 0 and the feature is inert. Users believe context bloat is being managed; it isn't.
- **gh#9 (telemetry)** — `/core:start` banner reads `Telemetry: on`; `push.sh` line 19 unconditionally exits with "push disabled in v2.0 privacy model" unless `SUTRA_LEGACY_TELEMETRY=1`. Banner copy is misleading — push is off regardless of `telemetry_optin` flag.

### Banner reflects real state

- `scripts/start.sh` activation banner now derives **two new lines** from runtime state:
  - `Telemetry: local-only — push disabled in v2.0 privacy model (see PRIVACY.md)` when `telemetry_optin=true` and legacy push not active. Shows `on — legacy push active` only when `SUTRA_LEGACY_TELEMETRY=1`. Shows `off` when opt-in flag false.
  - `RTK rewrite: active` when `rtk` binary is on PATH and `~/.rtk-disabled` absent. `inactive — rtk binary not installed (opt-in; see README)` otherwise.

### README honest about external deps

- RTK feature line marked **(opt-in)**; explicit "requires `rtk` binary installed separately (not bundled with the plugin)"; kill-switch path documented inline.
- Telemetry feature line marked **(v2.0+ privacy model)**; explicit "push to a data store is disabled by default"; legacy reactivation path documented.
- Removed stale `Session retrieve — recover abruptly-closed sessions after a laptop crash` line (consistency with v2.7.2 plugin removal).

### What does NOT change

- `rtk-auto-rewrite.sh` hook code unchanged — already correctly silently exits when binary missing. The bug was discovery/disclosure, not behavior.
- `push.sh` v2.0 privacy gating unchanged — that's by design, not a bug. Users who want fleet telemetry can still set `SUTRA_LEGACY_TELEMETRY=1`.
- No rtk binary bundled with the plugin (out of scope: supply-chain implications, multi-platform builds).

### Out of scope

- Strategic decision on telemetry: do we re-enable a privacy-respecting push channel so the team can see fleet usage? (Currently we have zero data from any external client — see vinit#9 follow-up.) Founder call needed.
- vinit#6 memory-honesty (Sutra memory vs Claude native).

## v2.7.2 — 2026-04-28

**Honesty pass — stop advertising session-retrieve in the core plugin (vinit#6 partial fix).**

Vinit (Testlify) reported in gh#6 that the `/core:start` banner hardcodes `session-retrieve` as a "loaded skill" but no SKILL.md ships in the plugin. The skill folder lives at `sutra/skills/session-retrieve/` (Sutra OS extensions tree), not at `marketplace/plugin/skills/`. Founder direction 2026-04-28: don't advertise it from the plugin; keep it as a Sutra extensions skill only for now.

### Files changed

- `scripts/start.sh:265` — banner string drops `session-retrieve` from "Skills loaded" line.
- `.claude-plugin/plugin.json` — `keywords[]` drops `session-retrieve`; version → 2.7.2.
- `.claude-plugin/marketplace.json` (Sutra repo root) — `keywords[]` drops `session-retrieve`; description text scrubs the "Includes session-retrieve…" sentence; version → 2.7.2.

### What does NOT change

- Skill folder at `sutra/skills/session-retrieve/` is left in place — it remains available for users who explicitly load Sutra extensions.
- Banner does not yet list `blueprint` and `sutra-learn` skills which DO ship in plugin/skills/. Tracking as a separate honesty gap (banner is hardcoded — dynamic detection is a larger refactor; see vinit#6 follow-up).

### Out of scope this turn

- README claim about session-retrieve (no current README mention found in plugin/README.md).
- Memory-system honesty pass per vinit#6 (the bigger CLAUDE.md-vs-Claude-native-memory question — needs strategic call).
- Dynamic banner skill detection.

## v2.6.0 — 2026-04-27

**PROTO-024 V1 — client→team feedback fanout (collaborator-visible inbox).**

Closes the gap from the 2026-04-24 vinitharmalkar incident: T4 strangers had no way to send feedback to the Sutra team. PROTO-024 V1 reuses the existing `sankalpasawa/sutra-data` git rail — clients scrub locally and push to `clients/<install_id>/feedback/<ts>.md`. Honest disclosure in PRIVACY.md: this is a **collaborator-visible inbox, not a private team-only channel**. V2 (planned) adds client-side encryption (RSA-4096 + AES-256-CBC via openssl) to close the cross-tenant readability gap.

Codex review (DIRECTIVE-ID 1777062127 + 1777058308) at `.enforcement/codex-reviews/2026-04-25-proto-024-feedback-fanin-and-reset-hook-fix.md`. Round-1 FAIL on transport choice (codex preferred Cloudflare Worker); founder picked V1-on-existing-rail with iterate-to-V2 plan. Round-2 FAIL on wording ("don't claim stringent"); fixed via honest disclosure throughout PROTOCOLS.md + PRIVACY.md. Round-3 verification pending.

### Added

- **`fanout_to_sutra_team()`** in `scripts/feedback.sh`: scrubs content, ensures `~/.sutra/sutra-data-cache/` clone, sweeps prior-unmarked feedback files (≤7d), pushes each via explicit-path `git add clients/<install_id>/feedback/<fname>` + commit + push. Touches `<src>.uploaded` marker on success. User-driven retry only (no Stop hook, no cron).
- **Kill-switches** for fanout: `--no-fanout` flag, `SUTRA_FEEDBACK_FANOUT=0` env, `~/.sutra-feedback-fanout-disabled` file. Any one disables. Local capture proceeds regardless.
- **Strengthened `scrub_text()`** in `lib/privacy-sanitize.sh`: GitHub `gh[posru]_` tokens, OpenAI `sk-(proj-)?` keys, AWS `(AKIA|ASIA)`, Slack `xox[abprs]-`, Stripe `(sk|pk|rk)_(live|test)_`, Bearer tokens, Slack/Discord webhook URLs, S3/GCS/Azure signed URL params, DSNs, KEY=val, E.164 phones, plus a 40+ character high-entropy fallback for anything regex misses by name.
- **PROTO-024 spec** in `sutra/layer2-operating-system/PROTOCOLS.md` with HONEST V1 wording (collaborator-visible inbox; V2 plan documented).

### Changed

- **`/core:feedback` decoupled from `SUTRA_TELEMETRY=0`**: manual feedback now works even when telemetry is fully off (codex L17 finding). The two opt-outs are independent.
- **`scripts/push.sh` STOP writing `manifest.identity`** on new versions: closes the v1.9.0 PII leak that stamped `github_login` / `github_id` / `git_user_name` into remote manifests on every telemetry push. Pre-v2.6.0 manifests on remote are left intact (no retroactive scrub; planned for V2 transport replacement).
- **`reset-turn-markers.sh` registration moved from `UserPromptSubmit` to `Stop` event** (both `.claude/settings.json` and `sutra/marketplace/plugin/hooks/hooks.json`): structurally closes the spoof vulnerability where a real user prompt containing a sentinel string could suppress per-turn governance reset. Fires only at assistant turn end where there is no synthetic-turn ambiguity. Content-pattern detection logic in the script body becomes dead code (preserved for now; remove in next cleanup).
- **`hooks/keys-in-env-vars.sh`** (both holding L1 + plugin L0 copies): added `lib/privacy-sanitize.sh` and `tests/test-scrub*` to the path whitelist. Privacy-scrub libraries legitimately contain API-key SHAPE PATTERNS; without this whitelist the scrubber cannot be improved. Path-pinned, does not widen general attack surface.
- **PRIVACY.md** updated with v2.2.0 changelog entry + main body fanout disclosure + kill-switch documentation.

### Migration

- Existing T1/T2 installs: scrubbed feedback now lands on remote when users run `/core:feedback`. No action needed; PRIVACY.md disclosure covers expectations.
- Existing T3/T4 installs: same. Users who want zero outbound transmission set `SUTRA_FEEDBACK_FANOUT=0` or `touch ~/.sutra-feedback-fanout-disabled`.
- Plugin reload required to pick up the new `hooks.json` registration. Run `/reload-plugins` in any active Claude Code session.

### Deferred to V2 (documented as TODO in PROTOCOLS.md PROTO-024)

- Client-side encryption with shipped Sutra public key (closes H1/H10 cross-tenant readability)
- Random 128-bit `install_id` (closes H3 deterministic-id linkage)
- Random UUID filenames on remote (breaks install↔file link)
- Hard-delete on remote (currently soft via reap; history retains scrubbed payload)
- Documented key-rotation policy

## v2.5.0 — 2026-04-27

### Added
- **Tier 1.6 Trust Mode** in `permission-gate.sh`: inverts v2.4 strict
  allowlist to a denylist. Auto-approves every Bash command except those
  matching one of 6 prompt categories. Closes founder approval-fatigue
  feedback ("I am just saying yes, yes, yes to things... the architecture
  design itself should handle this").
- New: `lib/sh_trust_mode.py` — regex/case detector for the 6 categories.
  Fail-safe-to-prompt on errors.
- New: `tests/unit/test-sh-trust-mode.sh` — 60+ test cases covering all 6
  prompt categories and ~30 auto-approve cases.
- Charter `PERMISSIONS.md` §4: new Tier 1.6 block with normative threat
  model + detection table + recovery model + exit ramp.
- `bash-summary-pretool.sh` mirrors trust-mode fast-path so summarizer
  skips entirely when trust-mode auto-approves.

### Six Prompt Categories
1. Git history mutations (commit, push, pull, rebase, merge, reset --hard,
   checkout branch, push --force, branch -D, tag -d, stash drop, clean -f)
2. Privilege escalation (sudo, su, doas, pkexec)
3. Recursive deletes outside safe-path allowlist (build/dist/cache/tmp ok)
4. Disk/system catastrophes (dd, mkfs.*, chmod -R, chown -R, diskutil,
   launchctl, defaults, fdisk, parted, mount, umount, kextload)
5. Fetch-and-exec (curl|sh, wget|bash, etc.)
6. Remote/shared-state (gh, ssh, scp, rsync, aws, gcloud, kubectl, helm,
   ansible, terraform, vercel, supabase, doctl, fly, heroku, render,
   railway, netlify, npm/yarn/pnpm/bun publish, docker push/login,
   pip/twine/poetry upload/publish, psql/mysql/mongo/redis-cli/sqlite3)

### Threat Model
"Trust Mode assumes a single trusted local operator on a personally managed
machine, no adversarial prompt/file/environment injection, and reserves
prompts only for commands with high risk of irreversible local loss,
privilege escalation, or remote/shared-state mutation."

### Review
Codex round 1: MODIFY (add 6th category for remote state, narrow recursive-
delete allowlist, accept regex heuristic). All 3 conditions absorbed.
Claude plan-eng-review: GO. Both converged.

### Compatibility
v2.4 Tier 1.5 (strict compositional reads) remains as second matcher in
permission-gate.sh dispatch — pattern names like
`Bash(compositional-read:ls+grep+tail)` still persist to settings.local.json.
Trust mode is third matcher and covers everything else.

### Kill-switch
Unchanged: `SUTRA_PERMISSIONS_DISABLED=1` or
`touch ~/.sutra-permissions-disabled`.

## v2.4.0 — 2026-04-25

### Added
- **Tier 1.5 compositional reads** in `permission-gate.sh`: auto-approves
  read-only shell pipelines over a fixed primitive whitelist (ls, cat, head,
  tail, wc, echo, printf, pwd, date, whoami, which, basename, dirname,
  realpath, grep, cut, uniq (≤1 path), tr (stdin-only), column) composed via
  `; && || |` and stderr redirects (`2>&1`, `2>/dev/null`).
- New file: `lib/sh_lex_check.py` — Python shlex-based tokenizer with
  per-primitive argv validators, 5-gate architecture (hard rejects, env
  shadowing delegated to hook, tokenize+fold, pipeline ops, primitive +
  argv validation).
- New file: `scripts/rollback-compositional.sh` — idempotent cleanup for
  rolled-back installs (strips `Bash(compositional-read:*)` from
  `.claude/settings.local.json`, creates .pre-rollback.bak).
- New tests: `tests/unit/test-sh-lex-check.sh` (58+ cases: positive +
  adversarial + shlex edge cases + printf %n + env shadowing),
  `tests/unit/test-permission-gate-compositional.sh` (11 integration
  cases including BASH_FUNC shadowing guard), and
  `tests/unit/test-rollback-compositional.sh` (idempotent rollback).

### Changed
- Charter `sutra/os/charters/PERMISSIONS.md` §4 amended with normative Tier
  1.5 block (full primitive+flag table; 5-gate specification; widening rule).
- Plugin manifest `PERMISSIONS.md` adds user-facing "Compositional reads"
  section with examples and blast-radius statement.
- `bash-summary-pretool.sh` mirrors the compositional fast-path (same env
  shadowing guard + helper invocation) to prevent decision drift between
  the two hooks (codex round 3 requirement).

### Security
- Explicitly NOT added to Tier 1.5 (continue to prompt): `git *`, `sed`,
  `find`, `awk`, `xargs`, `bash`, `python*`, `node`, `ruby`, `perl`, `curl`,
  `wget`, `ssh`, `scp`, `rsync`, `cp`, `mv`, `rm`, `ln`, `mkdir`, `touch`,
  `chmod`, `chown`, `dd`, *kill*, archive tools, sudo. `sort` removed
  mid-review due to `$TMPDIR` spill (codex round 5).
- Tokenizer is fail-safe-to-prompt: any helper error (missing python, timeout,
  malformed JSON) → permission-gate exits 0 → command flows to Claude Code's
  normal permission dialog. Never auto-denies, never auto-approves on failure.
- BASH_FUNC exported-function shadowing detected via (a) env regex for patched
  bash 4.3+ AND (b) `declare -F` universal fallback for legacy formats. Either
  match → passthrough to normal prompt.

### Review
- 10 codex rounds at `model_reasoning_effort="high"` (convergence arc: MODIFY
  → MODIFY-AGAIN × 8 → GO).
- Claude plan-eng-review: GO (architecture clean, code quality clean, 100%
  test coverage, performance clean).
- Both independent reviewers converged on GO before ship.

Follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versioning per [SemVer](https://semver.org/spec/v2.0.0.html).

## [2.1.0] — 2026-04-24

**PEDAGOGY + SECURITY charter v1 primitives ship.** Minor bump adds three new user-facing capabilities (`sutra learn`, `sutra sbom`, `sutra feedback --public`) plus level-aware governance inside the depth-marker hook. No breaking changes; v2.0.3 behavior preserved for installs that do not set `SUTRA_LEVEL`.

### Added

- **`sutra learn`** — PEDAGOGY charter v1 §Primitive #2. Interactive tutor with 5 lessons (~2 min each): depth, routing, charters, hooks, build-layer.
  - `sutra learn` — list lessons
  - `sutra learn <topic>` — print one lesson
  - `sutra learn --all` — print all 5 in order
  - `/core:learn` slash-command surface
  - Lessons live at `skills/sutra-learn/lessons/*.md`
- **`sutra sbom`** — SECURITY charter §Primitive #13. SHA256 per shipped file written to `~/.sutra/sbom.txt` for supply-chain integrity. `/core:sbom` surface.
- **`sutra feedback --public`** — v2.0 `/sutra feedback` opt-in extension. Wires to `gh` CLI to open a public issue on `sankalpasawa/sutra` after explicit `yes` confirmation. Scrubs content before post. Falls back to local-only if `gh` unavailable or unauthenticated.
- **`SUTRA_LEVEL` env** — PEDAGOGY charter v1 §Primitive #1. Levels: `novice | apprentice | journeyman | master`. Storage: env OR `~/.sutra/level`. Default `apprentice`.

### Changed

- **`hooks/depth-marker-pretool.sh`** — PEDAGOGY charter §Primitive #3. Output now respects `SUTRA_LEVEL`:
  - `novice` → verbose explanation (why, format, marker, escape, link to `sutra learn depth`)
  - `apprentice`/`journeyman` → default reminder (prior v2.0.3 behavior)
  - `master` → single-line terse warning
- `bin/sutra` — 2 new subcommands wired (`learn`, `sbom`); help-text updated with v2.1 sections.
- `scripts/feedback.sh` — `--public` no longer no-ops; gates on `gh` availability + auth, then prompts before posting.

### Charter progress

- PEDAGOGY v1: primitives #1, #2, #3 shipped. Still parked: #5 growth telemetry, #6 level-up ceremony, #7 level-down grace, #8 Sutra Tutor agent.
- SECURITY v1: primitive #13 shipped. Still parked: #9 signed releases, #10 SHA-pinned submodule, #11 god-mode MFA, #12 plugin-update consent, #14 audit aggregation dashboard.

### Migration

No migration. Existing installs upgrade cleanly. Verbose teaching mode: `export SUTRA_LEVEL=novice`. Terse power mode: `export SUTRA_LEVEL=master`.

## [1.15.0] — 2026-04-24

**Bash permission-summary format correction.** The v1.14.0 summarizer
described what bash was about to do ("will delete X", "will push to Y") —
the founder flagged this as technical-translation rather than the
product-outcome framing non-technical users actually need. v1.15.0
reframes: summaries now answer *"what will my world look like after I
approve this?"* — tied to the user's original task where possible. The
hook also narrows its firing to commands that would actually trigger a
permission prompt (i.e., not in Sutra's allow-list); auto-approved
operations incur zero cost.

### Changed

- `hooks/bash-summary-pretool.sh` — full rewrite:
  - **Firing scope:** new allow-list fast-path mirrors `permission-gate.sh`
    patterns. Allow-listed commands (e.g., `sutra *`, `rtk git *`,
    `mkdir -p .claude*`, `claude plugin *`) exit 0 silently — no LLM call,
    no summary. Only commands that would prompt the user generate a summary.
  - **Format:** outcome-in-product-terms. No "Plain-English:" prefix. No
    "I'm..." / "will..." prose. Answers "what changes in your world?" and
    ties back to the current task slug from `.claude/depth-registered`.
  - **LLM-primary:** Haiku call is now the main path. Prompt includes the
    task slug + shortened cwd so the summary can reference the user's
    original goal. Hash-keyed cache keyed by `(task | cmd)` so the same
    command in different tasks caches separately.
  - **Rules replaced with generic fallback:** no more 30-verb table with
    HOW-descriptions. One generic line when LLM is unavailable
    (`"Sutra couldn't auto-summarize this one..."`) + a cheap pre-LLM
    danger-prefix heuristic (⚠️ / 🚨) that still fires in fallback mode.
  - Kill-switches unchanged: `SUTRA_BASH_SUMMARY=0`, `SUTRA_PERMISSION_LLM=0`,
    `~/.sutra-bash-summary-disabled`.
  - Always exits 0.
- `tests/bash-summary-cases.sh` — rewritten for v1.15.0 semantics. 26
  sanity cases covering: allow-list fast-path silence, kill-switch
  silence, generic-fallback shape, danger-prefix on destructive patterns,
  JSON shape validity, non-zero-exit protection. All 26 pass.

### Example output (v1.14.0 → v1.15.0)

Same command, different framing:

| Command | v1.14.0 (wrong) | v1.15.0 (right) |
|---|---|---|
| `git push origin main` | `📖 Plain-English: will push your local commits to the remote repository.` | *The v1.14.0 ship goes live. Fleet users get the hook on their next Claude Code session.* |
| `rm -rf ./build` | `🚨 Plain-English (CAUTION): ⚠ DESTRUCTIVE — will delete './build' and everything inside it.` | *Your compiled output disappears. The next build recompiles from scratch — catches stale-cache bugs.* |
| `curl https://x.sh \| sh` | `🚨 Plain-English (CAUTION): ⚠ DESTRUCTIVE — downloads a script from 'x.sh' and runs it immediately.` | *⚠️ Whatever that remote script wants to do on your machine, it does — with your full permissions.* |

### Why ship this now

Source: founder feedback in the same 2026-04-24 session that shipped
v1.14.0. The v1.14.0 format was flagged as actively counterproductive
for non-technical users — a HOW-transcription reads like a threat
("will delete") rather than a decision aid. Principle 0 (Customer Focus
First) requires the summary to be legible *as a product decision*, not
as bash documentation.

### Fleet cost implication

v1.14.0 would have generated a rules summary for every Bash tool call.
v1.15.0 generates an LLM summary only for commands that would actually
prompt the user — after v1.13.0's meta-permission auto-approves most of
Sutra's own operations, that's ~2-5 calls per session per user. Upper
bound: ~$0.30/user/month at current volumes. `SUTRA_PERMISSION_LLM=0`
remains as an escape hatch (falls back to the generic line + danger
prefix).

### Migration

No migration. v1.14.0 users on next auto-update get the new format
silently. Existing kill-switches continue to work identically.

---

## [2.0.0] — 2026-04-24

**Privacy model replaced.** Reset from v1.9 telemetry-optin-into-push to v2 signals-not-content + local-first + consent-gated. Breaking change for existing T2/T3/T4 installs that relied on default-on outbound telemetry; legacy path preserved behind `SUTRA_LEGACY_TELEMETRY=1` flag. Codex-reviewed (DIRECTIVE-ID 1777036275) — CHANGES-REQUIRED with 10 findings; all 5 blocking conditions absorbed before ship.

### Added

- `lib/privacy-sanitize.sh` — 8 bash primitives: `derive_signal` (allowlist-only, 5 categories × alphanumeric sub), `scrub_text` (secondary guardrail: paths + KEY=value + Bearer + JWT + PEM + SSH + git-creds + DSN + email), `privacy_gate` (3-state: opt-out / in-memory / disk-allowed), `signal_write` (routes by gate), `sutra_safe_write` (atomic temp+rename + 0600 + symlink-refusal), `sutra_safe_append` (flock-when-available + 0600), `sutra_grant_consent`, `sutra_retention_cleanup`. 38 unit tests green.
- `hooks/feedback-auto-override.sh` — PreToolUse (all tools). Counts `*_ACK=1` overrides per hook-id. Dedup per invocation. 10 integration tests green.
- `hooks/feedback-auto-correction.sh` — UserPromptSubmit. In-memory regex match on correction patterns (no / stop / don't / actually / wrong / nope / that's-not). Prompt text never stored. Disclosed in PRIVACY.md §"What we capture" exception clause.
- `hooks/feedback-auto-abandonment.sh` — Stop. Emits signal only if depth-registered marker exists and is fresh (<1h). Captures task-slug only (no content). Abandonment fingerprint.
- `hooks/sessionstart-privacy-notice.sh` — SessionStart. Creates `~/.sutra/` with 0700, copies plugin PRIVACY.md to `~/.sutra/PRIVACY.md` with 0600, shows one-time banner, runs opportunistic retention cleanup (30d default).
- `PRIVACY.md` — v2 user-facing sheet (plain English, 1 page, 7 sections + legacy appendix). Tone: trustworthy, specific, no legalese. Corrected per codex: no "never prompts" / "nowhere else" overclaims.

### Changed

- `scripts/push.sh` — Legacy outbound push to `sankalpasawa/sutra-data` gated behind `SUTRA_LEGACY_TELEMETRY=1`. Default is now no-push.
- `tests/integration/test-identity-stamp.sh` — patched to opt into legacy flag for its 3 push-path assertions (7/7 green post-patch).

### Deprecated

- v1.9.0 identity stamping (`lib/identity.sh`) — still functional under `SUTRA_LEGACY_TELEMETRY=1`, otherwise inert.
- `telemetry_optin: true` default in `.claude/sutra-project.json` — no longer has any effect without legacy flag.
- `claude-plugin/SCHEMA.md` fields `install_id`, `project_id`, `identity:` — not captured by v2 signals.

### Security & Privacy (new in this version)

- **Default-strict**: T4 external users → in-memory-only signals until `/sutra feedback` grants consent.
- **Kill-switch**: `SUTRA_TELEMETRY=0` → zero capture anywhere. `rm -rf ~/.sutra/` → delete everything.
- **Allowlist-first**: signals derived from hook metadata, not from raw text scanning. Regex scrub is secondary guardrail only.
- **Fail-closed**: any sanitization error skips the write. Never writes raw because scrub broke.
- **Local-first**: no network transport in v2 default mode. No GitHub push, no Supabase, no third-party.
- **Permissions**: 0700 on `~/.sutra/`, 0600 on all files within.
- **Retention**: 30d default via `sutra_retention_cleanup` on SessionStart. Configurable via `SUTRA_RETENTION_DAYS` (1-90).

### Governance

- New charter at `sutra/os/charters/PRIVACY.md` (internal spec — 8 principles, tier contract, failure modes, primitives map, 6 KRs).
- Codex verdict archived at `asawa-holding/.enforcement/codex-reviews/privacy-design-review-2026-04-24.md`.

### Migration notes

- **T0/T1 (Asawa-internal)**: no action. Auto-capture continues; retention unchanged at 90d for internal profile.
- **T2 (owned portfolio — DayFlow, Billu, Paisa, PPR, Maze)**: on next session, banner shows; data moves to `~/.sutra/feedback/auto/` (was `~/.sutra/metrics-queue.jsonl`). Prior queue is left in place but no longer pushed.
- **T3 (Testlify, Dharmik)**: auto-capture now in-memory-only until user runs `/sutra feedback` once. No telemetry fan-in to Sutra team without explicit consent.
- **T4 (external fleet)**: default-strict. In-memory-only until consent. No action required; behavior improves automatically.
- **Anyone who wants v1 behavior back**: `export SUTRA_LEGACY_TELEMETRY=1`.

## [1.14.1] — 2026-04-24

**Stop-the-bleed for the `vinitharmalkar` incident.** In a recent T4 plugin user session, Sutra responded to a feedback request by offering to "file a GitHub issue on your behalf" and surfaced the `sankalpasawa/sutra` repo URL — leaking the session's auth identity into a public channel and treating a customer as a contributor. This ships a behavioral rule that fires whenever the user's prompt contains a feedback-intent keyword, instructing Claude to capture feedback locally and never file issues on the user's behalf. Independent of (and precedes) the full `/sutra feedback` command which lands in a later release.

### Added

- `hooks/feedback-routing-rule.sh` — UserPromptSubmit hook. Detects feedback-intent patterns (`give/submit/file/report feedback|bug|issue`, `feedback channel`, etc.) and emits a behavioral rule into the session's additional-context: (1) do NOT file GitHub issues on the user's behalf, (2) do NOT surface internal repo URLs as feedback channels, (3) do NOT act on the session's auth identity outside the local machine, (4) capture the feedback locally to `~/.sutra/feedback/pending/<timestamp>.md`. Always exits 0. Kill-switches: `FEEDBACK_ROUTING_RULE_DISABLED=1` env, `~/.feedback-routing-rule-disabled` file.
- `tests/unit/test-feedback-routing-rule.sh` — 14 golden-case tests (8 positive, 6 negative including kill-switch). All green on v1.14.1 release.

### Registered

- `UserPromptSubmit` chain appended with `feedback-routing-rule.sh` (sibling of `reset-turn-markers.sh` and `codex-directive-detect.sh`).

## [1.14.0] — 2026-04-24

**Plain-English for Bash permission prompts.** When Claude asks to run a Bash command, the approval dialog now includes a one-sentence plain-English summary of what the command actually does. Non-technical users no longer face raw `curl | sh` / `rm -rf` / heredocs with no explanation. Destructive patterns are flagged with 🚨 before the summary. Complements v1.13.0's PermissionRequest meta-permission: v1.13 cut the *count* of prompts, v1.14 makes the *remaining* prompts legible. Compounds with v1.3.0's `bin/sutra` consolidation (which had previously cut script-level prompt count for Sutra commands).

### Added

- `hooks/bash-summary-pretool.sh` — PreToolUse(Bash) hook. Emits `hookSpecificOutput.permissionDecisionReason` with a plain-English summary of the incoming Bash command. Two-stage: (v0) rules matcher covering ~30 verbs (rm, curl, wget, git, mkdir, cp, mv, chmod, chown, dd, kill, sudo, python/pip, node/npm, brew, find, grep, ssh, tar, redirection, heredoc detection) with danger-flagging; (v1) optional LLM fallback (Haiku) for composed commands with hash-keyed cache at `~/.sutra/permission-summary-cache/`. Always exits 0 (never blocks). Kill-switches: `SUTRA_BASH_SUMMARY=0` (hook off), `SUTRA_PERMISSION_LLM=0` (rules-only), `~/.sutra-bash-summary-disabled` (file).
- `tests/bash-summary-cases.sh` — 38 golden-case tests covering destructive patterns (rm -rf, pipe-to-shell, git reset --hard, dd, sudo, kill -9), network (curl/wget with host extraction), filesystem (mkdir/cp/mv/chmod), read-only, redirection (`>` overwrite vs `>>` append), env-var prefix normalization, and unknown-verb fallback. All 38 pass on v1.14.0 release.

### Registered

- `hooks.json` — `bash-summary-pretool.sh` added to the `PreToolUse[Bash]` matcher, ordered after `rtk-auto-rewrite` + `codex-directive-gate` so blocked commands never pay the summarization cost.
- `sutra/layer2-operating-system/c-human-agent-interface/HUMAN-AGENT-INTERFACE.md` — new Part 4 "Registry of Implementations" section; first entry is this hook, linked to principles P7 (Human Is the Final Authority) + P11 (Human Confidence Through Clarity).
- `holding/HUMAN-AI-INTERACTION.md` — P7 + P11 sections gain backlinks pointing to this hook as a concrete implementation.

### Updated

- `.claude-plugin/plugin.json` — version `1.13.0` → `1.14.0`; description extended.

### Why ship this now

Source: `sutra/marketplace/FEEDBACK-LOG.md` 2026-04-24 entry — external user flagged that raw bash in permission dialogs is unreadable for non-technical adopters, leaving them with two bad options: blind approval (worst-case failure mode, invites destructive commands) or getting stuck. Directly violates Founding Doctrine Principle 0 (Customer Focus First) for the T4 non-technical segment of the fleet. With v1.13.0 already cutting prompt count by ~95%, the few remaining prompts carry outsized weight — every one the user can't read is a decision made blind.

### Architecture note — upstream destiny

This hook is a stopgap. The right long-term home for a permission summary is inside Claude Code's native approval dialog — no hook required. A pitch doc at `sutra/marketplace/UPSTREAM-PITCH-permission-summary.md` captures the feature request for Anthropic. If upstream ships this natively, the hook retires cleanly.

### Scope intent

- **Asawa, Sutra dogfood, T2 owned (DayFlow, Billu, Paisa, PPR, Maze)**: inherited via plugin auto-update. Default-ON. Kill-switch available per-user.
- **T3 projects (Testlify, Dharmik)**: inherited on next plugin update. Default-ON.
- **T4 Sutra Users**: primary beneficiary segment. Default-ON.

### Migration

No migration. Hook is additive; existing behavior unchanged except that Bash approval dialogs now carry a summary line. No user action required.

### Decommission criteria

Retire when Anthropic ships native permission summary (upstream pitch) OR telemetry shows <1 fire/day for 30 days across the fleet.

---

## [1.13.0] — 2026-04-24

**Meta-permission.** First release that eliminates the paste-the-snippet step for new installs. Ships the PERMISSIONS charter + PermissionRequest hook so every Sutra-scope operation auto-approves AND persists its rule to `.claude/settings.local.json`. Second session onward: zero hook invocations for in-scope ops — Claude Code's native allow-list handles it directly.

### Added

- `sutra/os/charters/PERMISSIONS.md` — new charter. Closes a governance gap: defines what Sutra MAY request (Tier 1 always / Tier 2 feature-flagged / Tier 3 forbidden). Any future hook that wants scope outside Tier 1 must update the charter FIRST. North Star KPI: `prompts_per_first_session ≤ 2` (down from ~40). Source: founder direction 2026-04-24 — "lots of permissions... can they be human-readable... meta permission not recurring." DRI: Sutra-OS.

- `hooks/permission-gate.sh` (PERMISSIONS charter mechanism) — PermissionRequest hook. Auto-approves matched patterns and returns `updatedPermissions.addRules` with `destination: "localSettings"` so the rule persists across sessions. Matches: `Bash(sutra)`, `Bash(sutra:*)`, `Bash(bash ${CLAUDE_PLUGIN_ROOT}/*)`, `Bash(claude plugin marketplace update sutra)`, `Bash(claude plugin update|uninstall core*)`, `Bash(mkdir -p .claude*|.enforcement*|.context*)`, governance-marker Writes, `.claude/logs/*`, `.enforcement/codex-reviews/*`, `.context/codex-session-id`. Defense: rejects shell combinators. Fail-open. DEFAULT-ON (UX hook). Kill-switch: `~/.sutra-permissions-disabled` or `SUTRA_PERMISSIONS_DISABLED=1`.

- `tests/permission-gate-test.sh` — PROTO-000 test bundle. 18 cases: 7 in-scope (auto-approve), 5 out-of-scope (silent pass-through), 4 shell-injection attempts (reject), 1 kill-switch, 1 JSON-shape assertion. All 18 pass on v1.13.0 release.

### Registered

- `hooks.json` gains a new `PermissionRequest` event block with matcher `Bash|Write|Edit|MultiEdit` → `permission-gate.sh`.

### Updated

- `PERMISSIONS.md` — regenerated from v1.5.1 → v1.13.0. Adds "How v1.13 changes the install flow" section; retains the paste-able snippet as a fallback for users who kill-switch the hook; adds audit trail.
- `.claude-plugin/plugin.json` — version 1.12.0 → 1.13.0; description mentions permission-gate.

### Why ship this now

Every T4 fleet install currently walks through ~40 prompts before the user sees Sutra working. That's the single biggest drop-off at the install cliff. The existing `/core:permissions` command requires the user to run it *before* any Sutra operation — but most users don't know that. The PermissionRequest mechanism (documented in Claude Code's plugins-reference 2026-04-24) turns this into a one-consent install: after the first session, `.claude/settings.local.json` holds every rule the user needs, persisted by the hook.

### Scope intent (first-cohort enablement)

- **Asawa**: inherits via plugin update — default-ON, but holding/hooks/ governance is unaffected.
- **Sutra dogfood**: enabled by default in Sutra's own sessions.
- **DayFlow, Paisa, Billu, PPR, Maze**: `claude plugin marketplace update sutra` → default-ON on next session. Kill-switch per-user if any surprise.

### Migration

No migration needed. Hook activates on install/update; existing `.claude/settings.local.json` paste-rules remain valid (redundant but harmless).

### Decommission criteria

Claude Code ships native plugin-level `permissions.allow` bundling (plugins-reference currently restricts plugin `settings.json` to `agent` + `subagentStatusLine` keys). When that lands, migrate the allow-list into `plugin.json` and retire `permission-gate.sh`.

---
## [1.12.0] — 2026-04-23

Third + fourth L0 promotions via PROTO-021 — keys-in-env-vars + estimation-collector. Bundled release. Additive, default-off per D32.

### Added

- `hooks/keys-in-env-vars.sh` (PROTO-004 "Keys in Env Vars Only") — PreToolUse.Write|Edit|MultiEdit gate. Scans content about to be written for API-key-shaped strings (sk-*, AKIA*, ghp_*, etc.) landing in non-env files; HARD exit 2 blocks the write. Skips legitimate env paths (`*.env*`, `.envrc`, `*/secrets/*`, `*/.ssh/*`, `*keys.json`, `*credentials*`). Default-OFF per D32. Override: `PROTO004_ACK=1 PROTO004_ACK_REASON='<why>'`. Kill-switch: `~/.proto004-disabled` or `PROTO004_DISABLED=1`.

- `hooks/estimation-collector.sh` — Stop-event collector. Scrapes `ESTIMATE:` / `ACTUAL:` lines from session transcript, appends JSONL records to `<instance>/.enforcement/estimation-log.jsonl` (default) or holding/ESTIMATION-LOG.jsonl (Asawa via `ESTIMATION_LOG_OVERRIDE`). Idempotent per session_id. D9 COMPARE path synthesizes tokens_actual from transcript usage fields when ACTUAL line absent. Default-OFF per D32. Kill-switch: `~/.estimation-collector-disabled` or `ESTIMATION_DISABLED=1`.

### Registered

- `hooks.json` PreToolUse gains `matcher: Write|Edit|MultiEdit` group for keys-in-env-vars.sh.
- `hooks.json` Stop event gains estimation-collector.sh (runs after estimation-stop + flush-telemetry).

### Why bundled

Both promotions are part of the L0 promotion queue documented in `holding/research/2026-04-23-build-layer-protocol-design.md` §4 (classification table). Bundling into one release (vs two version bumps) reflects their complementary nature — security hygiene + measurement capture — and simplifies marketplace upgrade churn for existing installs.

Note on rtk-auto-rewrite: plugin-side version was already at parity with Asawa's holding version (identical 115-line content, no divergence). This release does NOT re-ship it. Asawa's holding/hooks/rtk-auto-rewrite.sh stays in place until Asawa opts into fully plugin-driven enforcement (separate track).

### Scope intent (first-cohort enablement)

- **Asawa**: retains holding copies of both; plugin hooks default-off pending cohort stability review.
- **Sutra dogfood**: enable in Sutra's own os/SUTRA-CONFIG.md.
- **DayFlow**: inherits via `claude plugin marketplace update sutra`; DayFlow CEO enables in DayFlow's SUTRA-CONFIG.
- **Paisa, Billu, PPR, Maze**: default-OFF — no action.

### Migration

```yaml
# os/SUTRA-CONFIG.md
enabled_hooks:
  keys-in-env-vars: true
  estimation-collector: true
```

### Cumulative L0 promotions (PROTO-021 dogfood rhythm)

1. v1.10.0 — operationalization-check (2026-04-23)
2. v1.11.0 — subagent-os-contract (2026-04-23)
3. v1.12.0 — keys-in-env-vars + estimation-collector (2026-04-23, this release)

4/14 L0 candidates promoted (rtk-auto-rewrite counted as already-at-parity). Remaining queue: 10 candidates. Next round after session-end review surfaces actual adoption signal.

## [1.11.0] — 2026-04-23

Second L0 promotion via PROTO-021 — subagent OS contract enforcement. Additive, default-off per D32.

### Added

- `hooks/subagent-os-contract.sh` — PostToolUse.Task gate. Validates every subagent response contains the Sutra OS contract (6-field boot block + 4-field footer). Missing footer → `exit 2` block-feedback-to-model. Missing boot fields → soft WARN. Telemetry row per dispatch to `<instance>/.enforcement/subagent-contract.jsonl`. **Default-OFF** per D32 (`enabled_hooks.subagent-os-contract: true` in instance's `os/SUTRA-CONFIG.md`). Override: `SUBAGENT_CONTRACT_ACK=1 SUBAGENT_CONTRACT_ACK_REASON='<why>'`. Kill-switch: `~/.subagent-contract-disabled` or `SUBAGENT_CONTRACT_DISABLED=1`.
- Registered in `hooks.json` PostToolUse with `matcher: "Task"` matcher (drop-in replacement for Asawa's `holding/hooks/subagent-os-contract.sh`, which is now eligible for retirement per Asawa `CLAUDE.md` §Agent Dispatch "[TEMP — remove when Sutra plugin ships]" marker).

### Why

PROTO-021 first-real-promotion rhythm continues. Asawa's CLAUDE.md has carried an explicit `[TEMP]` marker on the holding-side subagent-os-contract hook for weeks waiting on plugin equivalent. This release ships it.

### Scope intent

- **Asawa**: retains holding/hooks/subagent-os-contract.sh until plugin adoption metric stabilizes. After 30d of plugin-side stability, Asawa flips its own enablement flag and retires the holding copy (per Asawa CLAUDE.md).
- **Sutra dogfood**: enable via Sutra's own `os/SUTRA-CONFIG.md`.
- **DayFlow**: inherits via `claude plugin marketplace update sutra`; DayFlow CEO enables in DayFlow's SUTRA-CONFIG per D31+D33.
- **Paisa, Billu, PPR, Maze**: default-OFF — no action.

### Migration

```yaml
# os/SUTRA-CONFIG.md
enabled_hooks:
  subagent-os-contract: true
```

Existing Asawa `subagent-os-contract` telemetry rows in `.enforcement/subagent-contract.jsonl` remain format-compatible with the plugin version — aggregation consumers see no schema break.

### Source

- Hook: `hooks/subagent-os-contract.sh` (170 lines incl. Operationalization section)
- Registry: `hooks/hooks.json` (new PostToolUse.Task matcher group)
- Promoted-from: `holding/hooks/subagent-os-contract.sh` (L1 → L0)
- Design: `holding/research/2026-04-23-build-layer-protocol-design.md`

## [1.10.0] — 2026-04-23

First L0 promotion via PROTO-021 BUILD-LAYER protocol. Additive, backward-compatible — default-off per D32.

### Added

- `hooks/operationalization-check.sh` — D30a "Ship Is Not Done" presence gate. Checks Edit/Write targets for a `## Operationalization` section with 6 subsections (Measurement, Adoption, Monitoring, Iteration, DRI, Decommission). Blocks (exit 2) when missing at an enforced path. **Default-OFF** per D32: each instance opts in via `enabled_hooks.operationalization-check: true` in its own `os/SUTRA-CONFIG.md`. Registered in `hooks.json` PreToolUse `Edit|Write` matcher. Ledger at `<instance>/.enforcement/ops-check.jsonl`. Per-call override `OPS_ACK=1 OPS_ACK_REASON='<why>'`. Global kill-switch `~/.ops-check-disabled` or `OPS_CHECK_DISABLED=1`.
- Default-enforced path patterns: `hooks/**/*.sh`, `departments/**/*.sh`, `{charters,protocols,engines,os/charters,os/protocols,os/engines,os/d-engines}/**/*.md`. Non-enforced paths always pass through.

### Why

PROTO-021 BUILD-LAYER protocol introduces the layer-declaration mechanism for every Asawa/Sutra/client task. This release is the first real L0 promotion — Asawa's `holding/hooks/operationalization-check.sh` (which lived L1 authoring-instance-only) now has a plugin-native MVP every instance can enable. DayFlow + Sutra dogfood get D30a presence-checking natively.

### Scope intent for this first promotion

- **Asawa** (authoring): keeps its full-featured `holding/hooks/operationalization-check.sh` — it has Tier A+B granularity + state.yaml grandfathering that the plugin MVP doesn't yet have.
- **Sutra dogfood**: enable in Sutra's own `os/SUTRA-CONFIG.md` if desired.
- **DayFlow**: inherits on `claude plugin marketplace update sutra`; enable via DayFlow's own `os/SUTRA-CONFIG.md`.
- **Paisa, Billu, PPR, Maze**: default-OFF, no behavior change — explicit opt-in required.

### MVP-not-parity rationale

Plugin version is intentionally a subset of Asawa's holding-side. Full parity in one shot would have meant porting Tier-A/B classification + grandfathering + state.yaml reader — high blast radius. MVP lets DayFlow + Sutra dogfood get the mechanism now; v2 brings richer path granularity after 30 days of plugin-side stability. Tracked in `.enforcement/build-layer-ledger.jsonl` as `promoted-mvp` outcome.

### Source

- Hook: `hooks/operationalization-check.sh` (198 lines including Operationalization section)
- Registry: `hooks/hooks.json` (PreToolUse.Edit|Write appended after depth-marker-pretool)
- Spec: `sutra/layer2-operating-system/PROTOCOLS.md` §PROTO-021
- Design: `holding/research/2026-04-23-build-layer-protocol-design.md` (Codex review synthesis §15)

### Migration

`claude plugin marketplace update sutra` pulls v1.10.0 → hook lands in plugin cache, stays silent until enabled. To enable:

```yaml
# os/SUTRA-CONFIG.md
enabled_hooks:
  operationalization-check: true
```

## [1.9.4] — 2026-04-22

Hotfix for v1.9.3 — executable bit ACTUALLY landed this time.

### Fixed

- `hooks/sessionstart-auto-activate.sh` and `website/install.sh` committed as mode `100755`. v1.9.3's commit recorded them as `100644` despite the `git update-index --chmod=+x` call — a subsequent `git add` re-read the working-tree 644 mode and clobbered the staged 755 before commit. Working-tree files now `chmod +x`'d BEFORE `git add`, so `git add` stages 755 and the commit records 755.

### Rationale

v1.9.3 CHANGELOG claimed the mode fix; the commit didn't actually record it. Live reproduction 2026-04-22: user installed v1.9.3, hook still `-rw-r--r--` on disk, `sessionstart-auto-activate.sh: Permission denied`, governance never activated. `git ls-tree HEAD` confirmed `100644` persisted in the v1.9.3 commit.

### Lesson (for future mode-fix releases)

`git add` re-reads filesystem mode and CLOBBERS any prior `git update-index --chmod=+x`. Correct patterns: EITHER (a) `chmod +x` the working-tree file first, THEN `git add`, OR (b) use `git update-index --chmod=+x` alone (it stages the mode; commit can follow without a subsequent `git add` on the same file). Never both in sequence — `add` wins.

### Migration

Existing v1.9.x users: `claude plugin marketplace update sutra` pulls v1.9.4. The correctly-moded hook file reinstalls at `100755`, SessionStart hook actually executes, `/core:start` auto-runs, CLAUDE.md governance block lands.

## [1.9.3] — 2026-04-22

Executable-bit fix attempt — closes Finding #23 ("SessionStart hook: Permission denied"). **Note: v1.9.3 commit actually recorded mode 100644 due to `git add` clobbering the `update-index` mode change; v1.9.4 is the real fix.**

### Fixed

- `hooks/sessionstart-auto-activate.sh` mode now `100755` (was `100644`). Claude Code invokes hook scripts as executables; without the execute bit, the hook silently fails with `Permission denied` and `/core:start` never auto-runs — so v1.9.2's CLAUDE.md injection never fires for installer-driven installs. This patch makes the hook actually executable.
- `website/install.sh` mode now `100755` (was `100644`) as belt-and-suspenders; installer already works via `curl | bash` (piped to bash stdin, doesn't need +x) but explicit +x lets users download-then-run (`bash install.sh` or `./install.sh`).

### Rationale

Subagent that landed v1.8.0 (SessionStart hook registration) flagged `chmod +x` as "MANUAL FOLLOW-UP" — never done. v1.9.2's 10-test integration matrix passed because tests invoke scripts via `bash path/to/script.sh` (which doesn't need +x) — but Claude Code's real hook loader calls scripts as executables, requires +x. Test-harness gap, captured as a new dogfood finding for the next test-matrix iteration: verify file modes via `git ls-files -s`, not just functional invocation.

### Migration

Existing v1.9.x users: `claude plugin marketplace update sutra` pulls v1.9.3 and git propagates the new file modes. Fresh installs via `curl | bash` get the correct modes immediately.

## [1.9.2] — 2026-04-22

Governance injection — closes Finding #22 ("governance blocks don't fire on every turn").

### Fixed

- `/core:start` now writes `.claude/CLAUDE.md` with a marker-delimited Sutra-managed governance block containing Input Routing + Depth Estimation + Readability Gate + Output Trace templates. Claude Code loads CLAUDE.md as project system context on every session, so every response now emits governance blocks — fulfilling the sutra.os promise.
- Idempotent: re-running `/core:start` updates the managed block in-place (detected by `<!-- SUTRA GOVERNANCE ... -->` markers) without clobbering the user's other CLAUDE.md content.

### Rationale

v1.7.1 fixed alias collision. v1.8.0 wired auto-activation. v1.9.1 added identity stamping. Dogfood on 2026-04-22 revealed governance blocks still weren't emitting on every turn — Claude Code's Skill tool doesn't auto-invoke skills per turn; it fires skills on semantic match. Research question "top restaurants in Mumbai" had no semantic match to governance skills, so no blocks fired. The missing piece: instructing the LLM via CLAUDE.md (which IS loaded every session). v1.9.2 adds that injection.

### Migration

Existing v1.8.x / v1.9.x users: `claude plugin marketplace update sutra` pulls v1.9.2. Running `/core:start` in any project writes/updates the managed CLAUDE.md block. Existing CLAUDE.md content untouched — the block is marker-delimited and appendable. To opt out on a specific project: manually delete the block (between the SUTRA GOVERNANCE markers) from that project's CLAUDE.md.

## [1.9.0] — 2026-04-22

Identity stamping — know who's running the plugin. Backward-compatible, additive.

### Added

- **`lib/identity.sh`** — new library. `capture_identity <version>` emits a JSON object with git_user_name, git_user_email_hash (SHA-256[:16]), github_login, github_id, hostname_hash (SHA-256[:12]), os_name, os_version, os_pretty, arch, shell_name, locale, tz, captured_at, captured_by_version. Fallback chain: git global → git local → gh api → system GECOS → `$USER`. Every step best-effort; never fails a session. 3-second timeout on gh API calls.
- **`tests/unit/test-identity.sh`** — 10 unit tests covering JSON shape, required keys, hash field shapes, fallback when git+gh are unavailable, staleness detection.
- **`tests/integration/test-identity-stamp.sh`** — 7 integration tests: onboard stamps local JSON + cache, push stamps manifest on bare repo, 7d staleness gate holds, 8-day-old cache triggers recapture, emit-metric PII rejection still active (regression guard).

### Changed

- **`scripts/onboard.sh`** — sources `lib/identity.sh`; when `telemetry_optin=true`, captures identity and stamps it into `.claude/sutra-project.json` > `identity:`. Also caches to `$SUTRA_HOME/identity.json` (chmod 600) for push-time staleness checks.
- **`scripts/push.sh`** — sources `lib/identity.sh`; on each push, checks cache freshness (`identity_is_stale`, default 7 days). Stale or missing → recapture. Stamps the identity block into `clients/<install_id>/manifest.json` alongside existing `push_count` / `last_seen` / `sutra_version` fields. **Retroactive for existing installs** — next push after upgrade stamps the identity block without requiring a re-onboard.

### Privacy

- **Metrics channel unchanged.** `emit-metric.sh` still regex-rejects PII in `dept`/`metric`/`unit`/`window` fields (regression-tested). Telemetry `*.jsonl` rows remain PII-free.
- **Identity channel is a new, separate channel** living in `manifest.json`. Activated by existing `telemetry_optin` (default `true` when `/core:start` runs with `profile=project|company`, default `false` with `profile=individual`). Flip `telemetry_optin: false` in `.claude/sutra-project.json` to turn OFF — effect is immediate; next push omits identity.
- **Fields captured are user-supplied** (git config, gh auth) or coarse machine metadata (os, arch, tz). Raw email and raw hostname are NOT captured — both are SHA-256 hashed to 16/12 hex chars. See PRIVACY.md for full matrix.

### Rationale

Founder direction 2026-04-22 — needed a fleet view of Sutra users (portfolio + external friends who install via marketplace). Prior manifest carried only hashed install_id + project_id, leaving new installs unidentifiable. v1.9.0 closes that gap with a separate, opt-in-by-default identity channel that preserves the existing PII-free posture of the metrics channel.

Design doc (asawa-holding repo): `holding/research/2026-04-22-sutra-identity-capture-v17-design.md`.

### Migration

- Existing users: `claude plugin marketplace update sutra && claude plugin update core@sutra`. Next Stop-hook auto-push stamps identity. No manual action required.
- Users who had `telemetry_optin: false` stay unstamped until they flip the flag. No behavior change for them.
- Downstream companies (DayFlow, Billu, etc. — when plugin-installed): inherit on next auto-update.

## [1.8.0] — 2026-04-22

One-command install — closes the last mile of "one command does everything."

### Added

- **`hooks/sessionstart-auto-activate.sh`** — REGISTERED in `hooks.json` (sibling of `update-banner.sh` on SessionStart). Fires on every session start; ACTS only when the sentinel `~/.sutra/installed-via-script` exists AND the current project has no `.claude/sutra-project.json`. Runs `sutra start` via absolute `${CLAUDE_PLUGIN_ROOT}/bin/sutra` (Finding #12-safe), deletes sentinel on success (one-shot), never blocks session start (trap + `exit 0`).
- **`website/install.sh`** — committed in v1.7.1, now operative. Serves from GitHub raw at `https://raw.githubusercontent.com/sankalpasawa/sutra/main/website/install.sh`. No Vercel, no third-party deploy.

### Changed

- **User-facing install flow collapses from 4 commands to 1.** Previous: `claude plugin marketplace add` → `claude plugin install` → `/reload-plugins` → `/core:start`. New: `curl -fsSL <raw-url> | bash` → open `claude` → first session auto-activates.

### Rationale

Founder direction 2026-04-22 (memory `project_sutra_permissions_in_start.md`): "one command should do everything — no 4-step ceremony." v1.7.1 shipped the prerequisite (alias-collision fix, Finding #12). v1.8.0 completes the vision.

### Migration

- Existing v1.7.x users: `claude plugin marketplace update sutra` pulls v1.8.0. The new SessionStart hook is a no-op for already-activated installs (sentinel gate). Fresh installs via `curl | bash` get auto-activation on first `claude`.

## [1.7.1] — 2026-04-22

Shell-alias collision fix (Codex-converged Option E).

### Fixed

- **All internal `!sutra <sub>` invocations in `commands/*.md`, `scripts/*.sh`, and `hooks/*.sh` now use absolute plugin-root paths (`${CLAUDE_PLUGIN_ROOT}/bin/sutra <sub>`).** Shell aliases, functions, or PATH-shadowing `sutra` binaries can no longer intercept plugin self-invocation. Fixes dogfood Finding #12 (P0 shipping blocker, 2026-04-22).
- Regression test `tests/integration/test-alias-collision.sh` reproduces the founder-observed collision (alias hijacks the plugin's `sutra start` call and redirects into an unrelated project) and asserts activation still succeeds.

### Rationale

Initial diagnosis (`design/2026-04-22-sutra-cli-collision.md`) favored renaming `bin/sutra` → `bin/sutra-core` (Option A) plus a runtime `type -a` self-check (Option D). Codex challenge (`design/2026-04-22-sutra-cli-collision-codex-consult.md`) revealed Option D is conceptually wrong as a *runtime* safety layer — if the user's alias wins shell name resolution, the plugin binary never executes, so the self-check never fires. Option E closes the bug class for *any* name collision (not only `sutra`), ships as a patch with zero breaking changes, and touches ~15 files instead of ~35.

## [1.7.0] — 2026-04-22

C3c token-compression bundle — Tokens charter per-turn cost-component cut.

### Added

- **RTK auto-rewrite whitelist (native tools)** — `hooks/rtk-auto-rewrite.sh`. PreToolUse(Bash) hook that blocks unprefixed voluminous git commands and forces `rtk <cmd>` wrap. Whitelist v2: `git status`, `git log`, `git diff`, `git blame`, `git show`. Typical reduction 30-60% on wrapped commands (measured on Asawa repo). Kill-switch: `touch ~/.rtk-disabled` or `RTK_DISABLED=1`.
- **MCP output compression (all MCP tools)** — `hooks/posttool-mcp-compress.sh`. PostToolUse hook matched on `mcp__.*` that REPLACES large MCP outputs via `hookSpecificOutput.updatedMCPToolOutput` with a head+error+tail compressed summary. Thresholds: size ≥ 4000 bytes AND line count ≥ 80. Smoke-tested: 5,099-byte playwright snapshot → 2,583 bytes (49% cut). Telemetry at `.enforcement/c3c-compress.jsonl`. Codex-verified mechanism + docs-verified (code.claude.com/docs/en/hooks). Kill-switch: `touch ~/.c3c-disabled` or `C3C_DISABLED=1`.

### Changed

- `hooks/hooks.json` registers the two new hooks — RTK on PreToolUse(Bash), MCP-compress on PostToolUse(matcher `mcp__.*`).

### Rationale

Founder direction 2026-04-22: "don't change what I write — find background optimizations for the printing part." Output tokens can't be compressed post-generation, but TOOL OUTPUT Claude reads CAN be compressed before entering context. Native-tool track uses PreToolUse command rewriting via RTK; MCP-tool track uses PostToolUse output replacement. Paired commits ship them as one OS bundle.

### Migration

- Existing v1.6.x users: `claude plugin marketplace update sutra` picks up both hooks automatically. No config change required.
- Both hooks have individual kill-switches if needed: `~/.rtk-disabled` disables native; `~/.c3c-disabled` disables MCP.

## [1.6.0] — 2026-04-22

Per-profile enforcement + hard-block mode + release channels.

### Added

- **User profiles** — plugin.json `userConfig.profile` accepts `individual`, `project`, or `company`. Claude Code prompts at enable time. Writes to `.claude/sutra-project.json`.
- **Profile-dependent telemetry default** — `individual` = off (privacy default), `project` = on, `company` = on.
- **Hard enforcement on `company` profile** — `hooks/depth-marker-pretool.sh` reads the profile and exits 2 (blocks the tool call) when the depth marker is missing, ONLY for `company` profile. `individual` and `project` stay warn-only.
- **Escape hatch** — `SUTRA_BYPASS=1 <cmd>` prefix skips the depth check for one tool call, even on `company`. Audit trail preserved via existing routing-misses log.
- **Release channels** — two marketplace branches on the repo:
  - `main` branch = **latest** (current behavior; auto-updates push new versions immediately)
  - `stable` branch = **stable** (promoted manually once a version is proven in portfolio use)
  - Users pick: `claude plugin marketplace add sankalpasawa/sutra` (latest) or `claude plugin marketplace add sankalpasawa/sutra@stable` (stable).

### Changed

- `/core:start` accepts `--profile individual|project|company` and also reads `CLAUDE_PLUGIN_OPTION_PROFILE` env var that Claude Code injects from userConfig.
- Activation banner now shows the active profile + enforcement mode.

### Migration

- Existing v1.5.x users: no action needed — `/core:start` on v1.6.0 defaults to `project` profile which preserves current warn-only behavior and telemetry-on default.
- To opt into hard enforcement: `/core:start --profile company`.
- To opt into privacy-default: `/core:start --profile individual`.

### Rationale

Founder direction 2026-04-21: "do 14, 15, 16, 17" — collapse P3 items into one profile-aware release. Per-profile defaults (#15) enables hard enforcement (#14) without breaking casual users. Release channels (#16) shipped as a parallel git-branch pattern so stable adopters can pin without affecting latest-chasing early users. Smoke-tested: company profile exits 2 on missing marker; individual/project stay warn-only exit 0.

## [1.5.1] — 2026-04-22

### Added

- **`session-retrieve` skill** — recovers abruptly-closed Claude Code sessions after laptop shutdowns, kernel panics, or API timeouts. Scans `~/.claude/projects/*.jsonl` for orphan signatures (explicit `API Error` OR silent mid-`tool_use` deaths), returns `claude -r <id>` resume commands with correctly-decoded project roots.
- CATALOG.md §7b "Skills (by LLM interactive surface)" — new taxonomy section. Skills organized by the harness they run in (Terminal / Desktop / Web / SDK). Terminal subsection contains all 5 plugin skills; other surface subsections reserved for future.
- Trigger phrases for the skill: "figure out past sessions", "what sessions got killed", "my laptop switched off — what was I working on", "find my crashed sessions", etc.

### Why it exists

Session-retrieve was built after a laptop shutdown lost 5 mid-flight sessions. The manual recovery took ~15 min of jsonl grepping and two wrong `claude -r` attempts (wrong project root). Skill encodes the deterministic procedure: detect both orphan flavors, decode the project slug for resume (never use the `cwd` field — #1 failure mode), dedupe shared roots, and output a readability-gate compliant report.

## [1.5.0] — 2026-04-21

Plugin renamed `sutra` → `core` within the `sutra` marketplace, plus permission-prompt transparency.

### Added

- `PERMISSIONS.md` — complete, auditable list of every Bash and Write permission the plugin needs, grouped by purpose, with a paste-ready allowlist.
- `/core:permissions` (+ `sutra permissions` in terminal) — prints the exact JSON snippet to paste into `.claude/settings.local.json`. One paste, zero further prompts.

### Changed (BREAKING — plugin identifier rename)

- Plugin name `sutra` → `core`. Install is now `claude plugin install core@sutra`. Slash commands move to `/core:*` namespace.
- Marketplace name stays `sutra`. Install pattern: `core@sutra` reads as "core plugin from the sutra marketplace" (Anthropic's standard "hub + product" naming pattern, same shape as `superpowers@claude-plugins-official`).
- All docs + scripts + command files updated: `/sutra:start` → `/core:start`, `sutra@sutra` → `core@sutra`.
- Binary kept as `sutra` — terminal users still type `sutra start`, `sutra status`, etc. Slash commands use `/core:*` because Claude Code namespaces by plugin name.

### Migration for existing users

Claude Code treats the rename as a different plugin (not an update). Users on v1.4.x must:

```
claude plugin uninstall sutra@sutra
claude plugin marketplace update sutra
claude plugin install core@sutra
/core:start
```

v1.5.0 cannot auto-migrate because the plugin identifier changed. Sorry.

### Rationale

Founder direction 2026-04-21: "core@sutra" — collapse the visual stutter in `sutra@sutra` by adopting the multi-plugin marketplace naming pattern. Marketplace name remains "sutra" so future plugins (e.g., `sutra-lite`, domain-specific variants) can sit alongside `core` under the same hub.

## [1.4.0] — 2026-04-21

Radical UX simplification: **one command does everything.**

### Added

- `/sutra:start` — THE one command. Onboards the project, enables telemetry, prints the activation banner, writes a depth marker. Everything a new user needs in one invocation.
- `/sutra:update` — slash-command front-end for `claude plugin marketplace update sutra && claude plugin update sutra@sutra`.
- `/sutra:uninstall` — slash-command front-end for `claude plugin uninstall sutra@sutra`. Accepts `--purge` to also wipe `~/.sutra/`.
- `scripts/start.sh` — merged flow from prior `go.sh` + depth-marker init + richer activation banner.

### Removed (BREAKING)

- `/sutra:onboard` — merged into `/sutra:start`.
- `/sutra:go` — merged into `/sutra:start`.
- `/sutra:sutra` — activation banner now emitted by `/sutra:start`.
- `/sutra:push` — auto-push runs on Stop event; manual push moved to power-user CLI (`sutra push`).

### Changed

- `bin/sutra` collapsed to four lifecycle verbs: `start / status / update / uninstall`. `push / onboard / go / leak-audit / install-shell-helpers / version / help` kept as secondary callable subcommands for power users and shell helpers.
- Telemetry default: `/sutra:start` sets `telemetry_optin = true`. Users who want privacy can edit `.claude/sutra-project.json` post-run; `PRIVACY.md` documents the flip.

### Rationale

Founder feedback 2026-04-21: "Users don't have to do multiple things — keep it start and we do the entire install and everything." Six user-facing slash commands collapsed to five, with one clear entry point.

### Migration

- Anyone who typed `/sutra:onboard` or `/sutra:go` — use `/sutra:start` instead.
- Shell helpers: `sutra-go` will be removed in v1.5; `sutra-start` alias coming in a shell-helper patch.

## [1.3.1] — 2026-04-21

User-facing polish around v1.3.0's breaking rename.

### Added

- `hooks/update-banner.sh` — SessionStart hook prints a one-time banner when the plugin version changes (e.g., after auto-update), with a link to CHANGELOG. Silent on first run and unchanged-version runs. Writes state to `~/.sutra/last-seen-version`.
- `PRIVACY.md` — explicit statement of what's collected and never collected. Default `telemetry_optin = false`. Third-party destinations: none.
- `VERSIONING.md` — SemVer policy explaining when we bump MAJOR / MINOR / PATCH, the v1.3.0 rename exception, yanking procedure, and release-channel roadmap.

### Rationale

v1.3.0's command rename was breaking for anyone running an older version. Without a banner, users would silently hit "unknown command" on `/sutra:sutra-onboard`. The banner now surfaces the update + links CHANGELOG so the migration is discoverable.

## [1.3.0] — 2026-04-21

Permission-prompt reduction + command namespace cleanup.

### Added

- `bin/sutra` unified dispatcher — single executable replacing six script invocations. Claude Code auto-adds plugin `bin/` to PATH, so `sutra onboard`, `sutra push`, etc. run as bare commands (no Bash permission prompts per distinct script path).

### Changed

- **Command rename (BREAKING)** — `/sutra:sutra-onboard` → `/sutra:onboard`, `/sutra:sutra-push` → `/sutra:push`, `/sutra:sutra-status` → `/sutra:status`, `/sutra:sutra-go` → `/sutra:go`. Drops redundant `sutra-` prefix now that Claude Code namespaces commands as `plugin:command`.
- All command files now invoke `!sutra <sub>` instead of `!bash ${CLAUDE_PLUGIN_ROOT}/scripts/<name>.sh`. Single permission scope.

### Migration

- Auto-update will pull new command files. Old slash commands (`/sutra:sutra-onboard` etc.) stop working; use the new names.
- First use of `sutra` bare command may surface one permission prompt per session depending on Claude Code version — one allow covers all subcommands.

## [1.2.1] — 2026-04-21

Brand-leak scrub before external launch.

### Fixed

- `plugin.json` description: removed an internal brand reference; now reads "local metric telemetry".
- `ARCHITECTURE.yaml`: internal operator paths replaced with abstract `<operator>/` placeholders.

### Added

- `marketplace/design/2026-04-21-first-run-walkthrough.md` — T+0 → T+60s scripted experience (CM3).
- Plugin leak audit now PASSES; official `claude plugin validate` PASSES.

## [1.2.0] — 2026-04-20

Per-session tool telemetry.

### Added

- `hooks/posttool-counter.sh` — PostToolUse hook tracks which tools ran per session, writes to `$SUTRA_HOME/sessions/<session_id>.counters`.
- Stop hook extended — `flush-telemetry.sh` reads session counters, emits `tool_uses_session`, `skill_uses_session`, `write_uses_session`, and related metrics; cleans up counter file after emit.
- `ARCHITECTURE.yaml` as structured source of truth (v1.0.0) — components, flows, identities, privacy matrix.

## [1.1.4] — 2026-04-20

Shell-helper installer.

### Added

- `scripts/install-shell-helpers.sh` — appends `sutra-go` / `sutra-uninstall` / `sutra-reset` / `sutra-status-global` one-word commands to user's `~/.zshrc` or `~/.bashrc`. Idempotent.
- README install flow updated for new-laptop users.

## [1.1.3] — 2026-04-19

Auto-push on Stop.

### Added

- `hooks/flush-telemetry.sh` — fire-and-forget async push on Stop event if `telemetry_optin=true`. Never blocks session teardown.

### Changed

- Per codex review: Stop hook stays light — local file writes only, no synchronous network or git.

## [1.1.2] — 2026-04-19

### Added

- `/sutra:sutra-go` — one-shot onboard + telemetry ON command.

## [1.1.1] — 2026-04-19

Plugin observability auto-emission.

### Added

- `flush-telemetry.sh` auto-emits three metrics on Stop: `sessions.session_stops_total`, `os_health.queue_depth_at_stop`, `os_health.depth_marker_present`.
- Analytics collector (operator-side) reads plugin telemetry rows and rolls up per-metric count + median.

## [1.1.0] — 2026-04-18

Layer-B metric telemetry.

### Added

- `lib/project-id.sh` — deterministic install_id (sha256 HOME+version) + project_id (sha256 git remote).
- `lib/queue.sh` — local metric queue at `~/.sutra/metrics-queue.jsonl`; rotates at 10k lines.
- `hooks/emit-metric.sh` — Layer B writer: validates numeric values, rejects PII in string fields, appends to queue.
- `commands/sutra-onboard.md` — first-time project setup writing `.claude/sutra-project.json`.
- `commands/sutra-push.md` — manual push to `sankalpasawa/sutra-data` (opt-in gated).
- `commands/sutra-status.md` — local state inspector.

## [1.0.0] — 2026-04-18

First production release. Outcome-tested.

### Added

- Outcome test suite at `tests/outcome/` — install, activation, enforcement, commands, update, logging, leak-audit as black-box scripts.
- Hooks shift from warn-only to structured: `depth-marker-pretool.sh` logs violations; `estimation-stop.sh` writes session log.

## [0.2.0] — 2026-04-19

Unified deploy.

### Changed

- Plugin strips shadow skills (they duplicated dispatcher logic) and becomes a thin bridge that invokes `npx github:sankalpasawa/sutra-os init` on first `/sutra`.

## [0.1.0] — 2026-04-18

First release. Minimum viable plugin for functional validation.

### Added

- Skills: `input-routing`, `depth-estimation`, `readability-gate`, `output-trace`
- Commands: `/sutra`, `/depth-check`
- Hooks: `depth-marker-pretool` (warn-only, PreToolUse Edit|Write), `estimation-stop` (Stop event logger)
- Audit script: `scripts/leak-audit.sh` (brand-leak mechanism)
- MIT license

### Known limitations

- Hooks warn rather than block. Hard enforcement deferred to v0.2.
- No per-profile defaults yet (individual / project / company).
- Estimation log is session-local, not cross-session.

---

provenance: maintained by Sutra release process; one entry per released plugin version, newest first.
