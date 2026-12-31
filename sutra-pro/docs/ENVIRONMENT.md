# Environment and settings

Every name the app reads, with its default. Related: [OPERATIONS.md](OPERATIONS.md) (the commands), [GETTING-STARTED.md](GETTING-STARTED.md),
[TROUBLESHOOTING.md](TROUBLESHOOTING.md). `scripts/check_docs.py` fails when a name, a default or a locked flag in the first three tables
below differs from the code, so these tables are the source of truth you can trust.

Three layers carry settings, and each has its own place:

| Layer | Where it is set | Read by | Changes apply |
|---|---|---|---|
| App (`SUTRA_*`) | the process environment, or a flag of `sutra-pro` | the server | at the next start |
| Secrets | `.env` (mode 600) or the process environment | the server (the override key) and the engine (the SMTP login) | at the next start |
| Engine (`J2_*` names, `engine.json` fields) | Settings, Engine; `sutra-pro config set`; the files `<data>/engine.json` and `<data>/departments/<team>/engine.json` | each run, once, at its start | at the next run of that scope |

A flag beats the environment, which beats the default: `--port 9000` beats `SUTRA_PORT=8800`. `sutra-pro config show` prints the effective values and where each came from.
A boolean accepts `1`, `true`, `yes`, `on` and `0`, `false`, `no`, `off`; this document writes `1` and `0`. An empty value counts as not set.

## 1. App settings

| Variable | Field | Default | Meaning |
|---|---|---|---|
| `SUTRA_DATA_DIR` | `data_dir` | `./data` in a checkout, `~/.sutra-pro` installed | where the database, run folders and logs live (flag `--data-dir`) |
| `SUTRA_HOST` | `host` | `127.0.0.1` | `127.0.0.1` or `localhost` only; anything else is refused (D11) |
| `SUTRA_PORT` | `port` | `8780` | an exact port; unset means the first free port from 8780 to 8799 (flag `--port`) |
| `SUTRA_TOKEN` | `token` | random at every launch | the write token (16 to 200 visible characters); it travels in the `X-Sutra-Token` header only and is never written to disk |
| `SUTRA_CONNECTOR` | `connector` | `auto` | `auto` (Claude, then Codex), `claude`, `codex` or `stub` |
| `SUTRA_ENGINE` | `engine` | `process` | `process` (one process per run) or `fake` (tests only) |
| `SUTRA_OFFLINE` | `offline` | `0` | `1`: no model calls, the stub connector and the engine's mock mode (flag `--offline`) |
| `SUTRA_CHAT_TIMEOUT` | `chat_timeout` | `120` | seconds one turn of the chat agent may take (1 to 3600) |
| `SUTRA_CHAT_ATTEMPTS` | `chat_attempts` | `3` | tries per stage of a chat turn (1 to 5) |
| `SUTRA_MAX_RUNS` | `max_runs` | `3` | teams running at the same time (1 to 64); more wait in a queue |
| `SUTRA_MAX_LIVE` | `max_live` | `12` | most live engine processes, those waiting for you included; at least `SUTRA_MAX_RUNS` |
| `SUTRA_WATCH_MS` | `watch_ms` | `400` | how often the server reads each run's event file, in milliseconds (20 to 10000) |
| `SUTRA_LIVE` | `live` | `0` | `1`: allow the tests marked `live` that call the real CLIs |
| `SUTRA_LIVE_V1` | `live_v1` | `1` | `1`: the direct chat streams as live turns (`chat.live` events, a snapshot route, an interruptible Stop, the reply as one node of the transcript); `0`: the older `chat.partial` path, unchanged (the same reply node is drawn from it, with no tool lines and no claim of streaming). The default became `1` when the streaming chat shipped (D235); set `0` to go back, nothing stored changes |
| `SUTRA_LIVE_HEARTBEAT_S` | `live_heartbeat_s` | `5` | a live turn says it is alive after this many seconds without provider output (0.2 to 60) |
| `SUTRA_LIVE_COALESCE_MS` | `live_coalesce_ms` | `33` | the longest a streamed text piece waits to be joined with the next one before it is sent, in milliseconds (0 to 1000; the first piece of a block is never delayed) |
| `SUTRA_LIVE_CHECKPOINT_S` | `live_checkpoint_s` | `1.5` | how often a streaming turn is saved so that a crash keeps what was written (0.05 to 60) |
| `SUTRA_NODES_V1` | `nodes_v1` | `0`; on where the React app is the default UI (see `SUTRA_WEBUI`) | the master switch of the multi-agent nodes work (D254). `0`: nothing of it is used: no new table is read, no new column is used, and `task.json` and every prompt are byte-identical to before. `1`: the parts that are built can run. Turn it off again when no project is running: stop them first (`sutra-pro nodes kill`, then `nodes resume`) or let them finish. The stored rows stay and are ignored, but a step of a project that is still waiting when the app starts with the flag off is not started as an ordinary task (that would give it the reach of a whole team run): it stays on hold with a plain note, and you can stop it from the task list (D313). A step that is already running keeps running as an ordinary task. With it on, a request the chat splits into two or more steps becomes a project; it asks you first when its plan is estimated over 400 work credits (five default steps are about 500), unless you gave your own budget (D318). The switch for Decide for me you already use in the Simple view also answers a project's questions for you, except the ones about your computer, about credits over 1000 and about the app's own data (D319, D325) |
| `SUTRA_NODES_LANES` | `nodes_lanes` | `0` | `1`: two steps of one team may run together when their write scopes do not overlap. Counts only when `SUTRA_NODES_V1` is `1`. Not needed to keep the owner's folder safe: with `SUTRA_NODES_V1=1` and this at `0`, steps that would change the same part of the folder never run together, a step with no scope or in a team whose output is `auto` runs alone among the steps of projects, and in a folder that is not a git folder steps change it one at a time (D328) |
| `SUTRA_NODES_REVIEWER` | `nodes_reviewer` | `0` | `1`: a read-only reviewer checks what the steps handed on, once they are done, and says approve, changes or reject; it informs and you decide (D330). It uses the other Claude or Codex program when both are signed in, and says so when it cannot. Counts only when `SUTRA_NODES_V1` is `1` |
| `SUTRA_NODES_SLOTS` | `nodes_slots` | `0` | `1`: the limit on Claude and Codex programs is shared by the whole machine, not by each team run: a small file for each slot under `<data>/connectors/slots`, locked by the process that uses it and freed by the system when that process ends (D331). Counts only when `SUTRA_NODES_V1` is `1` |
| `SUTRA_WORK_V1` | `work_v1` | `0`; on where the React app is the default UI (see `SUTRA_WEBUI`) | `1`: the Work page (`/work`): everything Sutra did in one list, with tags you add and a "How did it go?" for a project (the summary of a project needs `SUTRA_NODES_V1` too). `0`: the page and its routes do not exist (D360) |
| `SUTRA_RECIPES_V1` | `recipes_v1` | `0`; on where the React app is the default UI (see `SUTRA_WEBUI`) | `1`: Recipes (`/recipes`): save a way of working and start it again; a started recipe is a request that Sutra plans and asks about like any request. `0`: the page and its routes do not exist (D361) |
| `SUTRA_VAULT_V1` | `vault_v1` | `0`; on where the React app is the default UI (see `SUTRA_WEBUI`) | `1`: the Vault (`/api/vault/*`): a read-only, Obsidian-style view of the documents the agents wrote, the template library, the skills and the Claude transcripts of a run, with `[[links]]`, backlinks and a graph. It reads and writes nothing of its own: no table, no column, no file (D512). `0`: its routes do not exist |
| `SUTRA_ASK_V1` | `ask_v1` | `0`; on where the React app is the default UI (see `SUTRA_WEBUI`) | `1`: Ask (DV-1, D350 to D358). The menu of a chat gets the switch "Ask only, change nothing": a read-only answer about your working folder in which every claim points to a file and lines, and Sutra checks each pointer itself ("checked" or "could not find"). Off, nothing of it exists: the chat is as it was, no switch is drawn and a request that names the new `mode` is refused as an unknown field, as before. Needs a working folder to have anything to cite; it never gives a team more access than Settings, Working folder allows (read only at most). Claude gets file-reading tools only; Codex runs in a read-only sandbox |
| `SUTRA_WEBUI` | `webui` | on where a built app is installed, else `0` | the React UI (D566). Unset, it is **on** when the install holds a built app (the wheel and the desktop apps do, and so does a folder named by `SUTRA_WEBUI_DIST`), and then `SUTRA_VAULT_V1`, `SUTRA_NODES_V1`, `SUTRA_WORK_V1`, `SUTRA_RECIPES_V1` and `SUTRA_ASK_V1` default on too, the switches the desktop app sets for its React screens; each of them can still be turned off by its own variable. `1`: serve the built React UI at `/webui`, redirect the old page addresses into it and load it in the desktop shell (this alone: the others keep their own defaults; a checkout needs it after `npm run build` in `webui/`). `0`: today's static HTML UI, byte-for-byte unchanged, and the four switches at their own defaults (`sutra_app/webhost/webui.py`, `sutra_app/config.py`) |
| `SUTRA_WORKER_SANDBOX` | `worker_sandbox` | `0` | `1`: a Claude call that works in your working folder (Settings, Working folder: the file tools, and git or edit commands when you allowed them) is started inside the OS sandbox (Seatbelt on macOS, bubblewrap on Linux): its commands and file tools may write only in that folder, may not read the data folder, the `.env` or known credential stores (`~/.ssh`, `~/.aws`, ...), and reach no network; the model's own turn still runs. If the sandbox cannot start, the call fails: it never runs unsandboxed. `0`: the call is started exactly as before, byte for byte. A call with no file tool (a planner, a judge, a function agent with Sutra's tools only, a kept session) and a builder's call (it has its own sandbox) are never changed, and neither is anything on Windows, which has no such sandbox, whatever this is set to (D587). Read from the environment of the app and of each run's engine process. Not yet tried against a real signed-in `claude`: the owner runs the steps in D587 first |
| `SUTRA_ENV_FILE` | `env_file` | `<project>/.env` in a checkout, `<data>/.env` installed | the file that holds the secrets of section 3 |

Flags with no variable: `--no-browser`, `--browser auto|chrome|default`, `--exit-when-stdin-closes`, `--verbose`.

## 2. Engine settings

These are the J2 flags, each with J2's own default (the pacing delay is 0 because the connector layer paces). The variable name is what J2 reads and what
`sutra-pro config show` prints; in `engine.json` and in `config set` you use the field name. **Locked** fields are not editable in Settings (they can send mail, run a browser or force a
failure) and change only with `sutra-pro config set`. **Task** fields may also be given by a single request (the nine keys a task may carry, besides two task-only keys, `J2_RUN_TEMPLATE` and `J2_RUN_TEMPLATE_WORKFLOWS`, that name the run template one request starts from and are not settings); every other field reaches a run only through the
two `engine.json` files. `J2_PUSH_RUNS` (always `0`: Sutra never pushes a run folder) and `J2_RUN_BY` (always `sutra-pro`: no user name goes into run data) are fixed by the engine host and are not settings. A run does not pass the server's own `J2_*` variables on to its engine process: the files are the way in.

| Variable | Field | Default | Locked | Task | Meaning |
|---|---|---|---|---|---|
| `J2_OUTPUT` | `output` | `auto` | no | yes | what the team builds: `auto` (the owner's pick is kept; project work is chosen for a project or a working folder; otherwise J2's planner picks the type from `artifacts/types.json` for each run, there is no default type, D165) or the name of any type J2 knows (a lower-case name of 2 to 41 letters, digits and underscores, checked against the data when J2 loads: `GET /api/engine/settings` lists them in `output_types`, D166); the retired `J2_GENERIC` is gone |
| `J2_WORKSPACE` | `workspace` | `auto` | no | no | `auto`: every agent of the engine may read the owner's working folder (project work may change it, within the owner's access setting); `off`: none |
| `J2_FIXES` | `fixes` | `0` | no | yes | `1` turns on the two flow fixes of the J2 loop |
| `J2_USD_BUDGET` | `usd_budget` | `20` | no | yes | what one run may use, in dollars (API price, estimated: runs use your Claude subscription; nobody is billed it); the app always sets it, which turns on dollar mode (D422) |
| `J2_USD_CAP` | `usd_cap` | `unset` | no | no | the most a run's dollar budget may be raised to; unset means no cap (D422) |
| `J2_BUDGET` | `budget` | `100` | no | yes | starting budget in work credits; ignored when J2_USD_BUDGET is set (the credits then follow the dollars, D422) |
| `J2_BUDGET_CAP` | `budget_cap` | `unset` | no | yes | the most your approvals can raise the budget to; unset means no cap (D251); ignored when J2_USD_BUDGET is set |
| `J2_MAX_CYCLES` | `max_cycles` | `6` | no | no | plan, build, audit cycles before Identity asks you what to do |
| `J2_LIMIT_ADD` | `limit_add` | `30` | no | no | credits the "keep working" choice adds when the budget has run out; ignored when J2_USD_BUDGET is set |
| `J2_BARGAIN_MINUTES` | `bargain_minutes` | `15` | no | no | minutes the bargain between two disagreeing functions (J2.c) may take |
| `J2_BARGAIN_CALLS` | `bargain_calls` | `8` | no | no | model calls that bargain may spend |
| `J2_MAX_TURNS` | `max_turns` | `30` | no | no | agent turns per cycle |
| `J2_CHAT_FULL_CHARS` | `chat_full_chars` | `60000` | no | no | above this many characters a chat is given to the model as a summary plus the recent messages |
| `J2_DELAY` | `delay` | `0` | no | no | seconds between model calls (J2 used 2 for free API tiers) |
| `J2_RATES` | `rates` | `1` | no | yes | `0` makes send deeds free (rates.json `rates_deed`); a workflow costs Adaptation's own estimate either way (D841: no rate card) |
| `J2_SLIM` | `slim` | `1` | no | yes | builders get their own section plus a short list of the others, not the whole page, Identity decides at step 8 on a shorter prompt (D893), and after an audit Adaptation plans a fix and does its side jobs on one (D894) and Priority prices work on one (D899); `0` turns all four off |
| `J2_MEMORY` | `memory` | `1` | no | yes | `0`: lessons and playbooks are neither read nor written |
| `J2_DECIDE_FOR_ME` | `decide_for_me` | `0` | no | yes | the team answers its own questions with the suggested option and keeps going (the Simple view's Decide for me); `1` turns it on |
| `J2_BUILDER_TIMEOUT` | `builder_timeout` | `0` | no | no | seconds a builder's AI call may run before it is stopped and tried once more; `0` means no limit, the default (J2 sync 5, D169; D818) |
| `J2_AGENT_MAX_FILES` | `agent_max_files` | `10000` (the app's default; the engine alone, unset, is 200) | no | no | most files a builder's folder may hold after a call, a safety stop for a runaway build; over it the call fails and is tried again. Installed packages do not count (D884, D822) |
| `J2_AGENT_MAX_BYTES` | `agent_max_bytes` | `1000000000` (the app's default, 1 GB; the engine alone, unset, is 5000000) | no | no | most bytes a builder's folder may hold after a call, a safety stop for a runaway build; over it the call fails and is tried again. Installed packages do not count (D884, D822) |
| `J2_PARALLEL_BUILDERS` | `parallel_builders` | `3` | no | no | how many builders of one Coordination turn may build at the same time, 1 to 4 (D626; 3 by default, D629; the engine alone, unset, builds one at a time): `1` builds one workflow at a time; `2` to `4` start the ready workflows that write different files together, each builder's model call in a thread of its own; only builders with tools |
| `J2_WORKFLOW_TEMPLATES` | `workflow_templates` | `0` | no | no | `1`: Adaptation writes a template for each workflow that builds with tools or writes one file (its files, their format and the rules each must meet, each rule tied to a field of the workflow), code lints it and the plan's judge asks about it, and code checks each file against its template after every attempt (D628); `0`: no template, and every prompt is as before |
| `J2_TEMPLATE_CHOICE` | `template_choice` | `1` (the app's default; the engine alone, unset, is off) | no | no | `1`: after a batch of workflows is registered (after the skills call), one Adaptation call reads each workflow and the cards of this business's library templates of its artifact and section and answers reuse, extend or create, with a reason; code refuses a pick of another business, one whose required fields the section gives no ground for, or one with no reason (a create, recorded), and a workflow with no card is a create with no call. Each pick is kept in the run as `template_choice/<wid>.json`, and each use is marked passed or failed when the run ends. Limits are data: `sutra_app/engine/wf_templates.json` (D819); `0`: no call, no file, and the router decides as before |
| `J2_WORKFLOW_SKILLS` | `workflow_skills` | `1` (the app's default since 15 Dec 2026; the engine alone, unset, is off) | no | no | `1`: after a batch of workflows is registered, Adaptation states in its own words what know-how each one's builder needs and names the skill that covers each need (from the library's Skills, else from a listed source, else one is written for the need); the skill's text goes into the builder's brief, and each use is recorded with its version, pass or fail and the builder's notes. A new skill is provisional until a with/without test proves it (`python -m sutra_app.engine.wf_skills_promote <name>`). Limits, sources and thresholds are data: `sutra_app/engine/wf_skills.json`, overridden by `<library>/skills/settings.json` (D679); `0`: no call, no file, and every prompt is as before |
| `J2_REVIEWER` | `reviewer` | `1` | no | no | `1`: when a run ends, a reviewer writes its notes into the run report; `0` leaves them out and the report says the reviewer is switched off. Read by the app's engine host, not by J2 (D179) |
| `J2_REVIEWER_WAIT` | `reviewer_wait` | `120` | no | no | seconds the host waits for the reviewer's notes before it finishes the run; a reviewer later than that is discarded and the report keeps its placeholder; `0` means do not wait. Read by the app's engine host, not by J2 (D179) |
| `J2_REALIZATION` | `realization` | `1` | no | no | Adaptation's first plan of a website goes through realization and certainty, and a separate judge scores each workflow |
| `J2_CHANGE` | `change` | `0` | no | no | `1`: the charter of the last full plan is kept and a change request is handled as a change |
| `J2_BOARD` | `board` | `0` | no | no | `1`: the message board between the function nodes |
| `J2_ARTIFACT_SCHEMA` | `artifact_schema` | `0` | no | no | `1`: a builder answers with one JSON object that the three artifact layers check |
| `J2_TEMPLATE_LIBRARY` | `template_library` | `0` | no | no | `1`: each workflow's builder fills a template chosen from the library (implies the artifact schema) |
| `J2_RUN_TEMPLATES` | `run_templates` | `0` | no | no | experimental: `1` lets a run start from a run template (a named bundle of the workflows of one finished run), whole or with selected workflows, from the Templates page; implied by `auto_reuse` (J2 sync 6, D177) |
| `J2_AUTO_REUSE` | `auto_reuse` | `0` | no | no | experimental: `1` takes the best-matching run template (score 0.6 or more) after the first charter and adapts the nearest section template before a new one is made; implies `run_templates`, `template_library` and the artifact schema (D177, D178) |
| `J2_SEND_MODE` | `send_mode` | `dry-run` | yes | no | `dry-run`, `mock` (tests) or `live`; live also needs the SMTP login of section 3 |
| `J2_SEND_CAP` | `send_cap` | `10` | yes | no | at most this many live emails per run |
| `J2_MILESTONE_EMAILS` | `milestone_emails` | `0` | yes | no | `1`: one milestone email per goal reached |
| `J2_TEST_EMAIL` | `test_email` | `unset` | yes | no | the only address a send may go to |
| `J2_TEST_SLACK_TARGET` | `test_slack_target` | `unset` | yes | no | the only Slack target a send may go to |
| `J2_TAP_MIN` | `tap_min` | `44` | no | no | the smallest tap target in pixels that Audit's page check accepts |
| `J2_CHROME` | `chrome` | `unset` | yes | no | path of Chrome for Audit's screenshots; unset means look in the usual places |
| `J2_FORCE_AUDIT_FAIL` | `force_audit_fail` | `0` | yes | no | test switch: Audit fails this many times on purpose |
| `J2_FORCE_AUDIT_NOTE` | `force_audit_note` | `unset` | yes | no | test switch: the text of that forced failure |
| `J2_FORCE_QUESTION` | `force_question` | `unset` | yes | no | test switch: a comma list of functions that must ask one question (mock mode) |
| `J2_MEMORY_TEST_LESSONS` | `memory_test_lessons` | `0` | yes | no | demo switch: Adaptation may read lessons that test runs wrote |
| `J2_AGENT_TOOLS` | `agent_tools` | `unset` | yes | no | builders' tools (D245): unset, on in a live run when the Claude CLI is installed and signed in (Codex has no J2 tools path, so a run that only has Codex builds through J2's section path), off offline; `0` turns them off, `1` on (offline: J2's scripted general path) |
| `J2_SANDBOX` | `sandbox` | `unset` | yes | no | the sandbox for the test rerun, a real run and the package install (D245, D571): unset, on for macOS, Linux and Windows; `0` turns it off on purpose, `1` forces it on. On Windows the sandbox needs a one-time setup (Settings, Engine, Set up the sandbox: one Windows prompt; [TROUBLESHOOTING.md](TROUBLESHOOTING.md)); until it is ready a real run is refused with the way out, and the way out for a PC that uses made-up data is the owner's switch **Run without the sandbox** (Settings, Engine, Sandbox, or the Sandbox card under the refused run; Windows only, only while the sandbox is not ready, off by default, removed by the app the moment the sandbox is ready; D574). The switch is not this variable: the app gives a run `J2_SANDBOX=0` itself, from the launcher only, when the switch is in force, and the run says "This run was not fenced (you chose this on this PC)." in its own feed. The server's own `J2_SANDBOX` is not passed to a run's engine process (see above: the files are the way in), so set `sandbox: false` in `engine.json` rather than the variable when you edit by hand. Builder commands (Bash, Write, Edit) are not fenced on Windows: the Claude CLI has no sandbox there. The sandbox runtime (srt 0.0.83, patched) ships with Sutra in `sutra_app/vendor/srt/` (D462); run from source it needs node 22.12 or newer on PATH. A missing bundle or node keeps the sandbox on and every sandboxed launch fails with a message saying how to restore it. `J2_SANDBOX_CMD` replaces the bundled srt, with a warning in the log on every launch. The startup line says which |
| `SUTRA_KEEP_SESSIONS` | `keep_sessions` | `0` | no | no | `1`: the five function agents' turns (identity, adaptation, priority, coordination, audit), the planner and the judge keep their Claude session file, as a builder's tools call does (D549, D565), so Settings can show the exact record (tool results, thinking) of each. Claude only (Codex has no equivalent, and a call made in your working folder keeps none: the CLI keys a session by its working folder). The file is one per call under the Claude folder (`~/.claude/projects/<the run's agent-sessions folder, every character that is not a letter or a digit turned into "-">/<id>.jsonl`), outside the run folder: Sutra does not remove it. The one engine setting whose variable is not `J2_*`: it is the app's own switch, not J2's. Off by default |

How the layers combine, lowest first: the defaults, `<data>/engine.json`, a `J2_*` variable in the server's environment (development and tests), the team's
`<data>/departments/<team>/engine.json`, and last the eight task keys of one request. The effective values are written to `<run>/settings.json` when the run starts and the engine never re-reads them; the one later write is the Simple view's Decide for me switch, which adds `decide_for_me` to the same file (a running team takes the switch at once, as a line in its inbox).
A value that is not valid (a word that is neither on nor off, a number out of range) is an error naming the layer, not a silent default.

## 3. Secrets: the override key and the SMTP login

Both live in `.env` (`sutra-pro config init` writes the template) or in the real environment, which wins. They are never fields of a settings object, never printed, never in a backup or a diagnostics zip.

| Variable | Default | Meaning |
|---|---|---|
| `J2_OVERRIDE_KEY` | `unset` | the owner override key: chat overrides such as `budget +N`, `ship` and `drop` are accepted only when it is set; read by the server, never passed to a run |
| `J2_SMTP_HOST` | `unset` | the mail server, for live email only |
| `J2_SMTP_PORT` | `unset` | its STARTTLS port, for example 587 |
| `J2_SMTP_USER` | `unset` | the login |
| `J2_SMTP_PASSWORD` | `unset` | the password |
| `J2_SMTP_FROM` | `unset` | the sender address |

`send_mode` set to `live` needs all five SMTP names; `sutra-pro doctor` fails the check `settings` when one is missing.

## 4. Other names the app reads

These are optional, mostly for the Mac launcher, for development and for tests.

| Variable | Default | Meaning |
|---|---|---|
| `SUTRA_BROWSER_APP` | `unset` | another application to open instead of Chrome (an application name on macOS, an executable elsewhere); beaten only by `--browser default` |
| `SUTRA_NODE_ID` | `unset` | set by Sutra, never by you, in the environment of a run that is a node of a multi-agent project (a plain id like `nd_3f9a1c0b2d44`, not a secret): programs the node starts can say whose they are. Whatever the server's own environment holds under this name is not passed on |
| `SUTRA_RUN_UNFENCED` | `unset` | set by Sutra, never by you, to `1` in the environment of an engine run that the owner's switch "Run without the closed room" frees (Windows only, D574), together with `J2_SANDBOX=0`: the engine host reads it once, removes it, and says "This run was not fenced (you chose this on this PC)." in the run's own feed. Whatever the server's own environment, a task or a test holds under this name is not passed on |
| `SUTRA_SANDBOXED` | `unset` | set to `1` by the app for a program it runs in the Windows sandbox (a builder's command, a built test, a real run, a package install; D768), never read by the app: a browser that program starts must then leave out a sandbox of its own (`--no-sandbox`), which cannot be made inside this one |
| `SUTRA_CLAUDE_MODEL` | `unset` | overrides the model the Claude connector asks for (the policy default is `sonnet`); wins over `CLAUDE_CLI_MODEL` |
| `CLAUDE_CLI_MODEL` | `unset` | the same, under J2's old name |
| `SUTRA_DOCUMENTS_DIR` | `unset` | the folder that holds `Sutra Pro/<project name>`, the folder a new project gets when the owner picks none (D426); unset is the system's Documents folder. For tests and local checks that must not write into the owner's Documents |
| `SUTRA_PROJECT_CONTEXT` | `on` | `0` makes a project's files, instructions and memory deliver nothing (to a chat or a run) and keeps the memory from adding lines; nothing in the database changes, so it is the switch to pull if a release misbehaves (D451). A file you send with a request is still delivered |
| `SUTRA_NODES` | `on` | `off` runs the engine without the function-node layer (no atoms); `enforce` is reserved and refused |
| `SUTRA_HOOKS` | `sutra_app.engine.fnodes.layer:factory` | `package.module:function` that builds the engine's hooks (tests) |
| `J2_TYPES_DIR` | `<data>/types` | where J2 keeps the types a run makes (`types.local.json` and `templates/<name>/`); the host sets it for every engine process and the server exports it before it first imports J2 (D163); do not set it by hand |
| `CHROME_PATH` | `unset` | J2's own name for the Chrome path (read by the vendored engine since sync 5, patch P12); `J2_CHROME` above is the app's field and wins |
| `SUTRA_RECORDS` | `log` | `log` or `strict`: whether a record that fails the library's checks is only logged or refused |
| `SUTRA_RECORDS_HOOK` | `sutra_app.library.records:gate_record` | `package.module:function` that validates records |
| `SUTRA_HEARTBEAT_S` | `5` | seconds between the heartbeat lines of a running engine; a bad value means 5; it is also the least `SUTRA_SILENT_AFTER_S` can be (D611) |
| `SUTRA_SILENT_AFTER_S` | `30` | seconds a run may stand still before it counts as silent (D611): the app flags "no signal", the team page says "Waiting", and **at app start a live engine that has been silent this long is stopped and its run marked crashed** (the app was closed while it ran). A missing, bad or non-positive value means 30; a value below `SUTRA_HEARTBEAT_S` is raised to it, so a small setting cannot make a healthy engine look dead |
| `SUTRA_DB_RO` | `unset` | path of the database for the read-only Sutra tools; the connectors set it for the tool server they start |
| `SUTRA_MOCK` | `unset` | `1`: the engine plays J2's mock mode (so do `SUTRA_OFFLINE=1` and `STUDIO_MOCK=1`) |
| `SUTRA_FAKE_SCRIPT` | `unset` | the script file of the fake engine process (tests) |
| `SUTRA_J2_CHECKOUT` | `unset` | a J2 checkout whose own page the J2 server adapter may serve (development) |
| `SUTRA_SCHEMA_DIR` | `unset` | where the schema export writes (default `docs/schemas`) |
| `SUTRA_TEMPLATES_DIR` | `unset` | where the generated generic templates go (default `docs/schemas/templates`) |
| `SUTRA_WEBUI_DIST` | `unset` | the folder the built React app is read from. Unset: the checkout's own `webui/dist` when it holds a build, else the copy a wheel holds inside the package (`sutra_app/webui_dist`). A folder that holds an `index.html` also turns `SUTRA_WEBUI` on by default (D566) |
| `SUTRA_BUNDLE_CACHE` | `unset` | download cache of the Mac and Windows app builders |
| `SUTRA_EXTRA_PATH` | `unset` | Mac launcher and desktop app: extra folders appended to `PATH` so it finds `claude` and `codex` |
| `SUTRA_NO_DIALOG` | `0` | Mac launcher and Windows app: `1` shows no error dialog |
| `SUTRA_NO_TRAY` | `unset` | Windows app: `1` starts it without the notification-area icon (the server then owns the process; quit with `sutra-pro stop`) |
| `SUTRA_PORT_MIN` | `8780` | Mac launcher: first port to try |
| `SUTRA_PORT_MAX` | `8799` | Mac launcher: last port to try |
| `SUTRA_START_TIMEOUT` | `60` | Mac launcher: seconds to wait for `/api/health` |
| `SUTRA_PRO_START_TIMEOUT` | `60` | desktop app: seconds to wait for the server to answer, 1 to 600 (a cold machine that is scanning a fresh install is slow) |
| `SUTRA_PRO_PYTHON` | `unset` | desktop app run from a checkout (`npm start`): the Python that runs the server; default the checkout's `.venv`, else `python3`. An installed app always runs the Python inside it |
| `SUTRA_PRO_DESKTOP` | `unset` | set to `1` by the desktop app in the environment of the server it starts: Settings, About and the welcome card then say the automatic update check applies to this copy (the server itself checks nothing by itself; the app's timer does) |
| `SUTRA_ELECTRON_NODE` | `unset` | set by the desktop app to its own executable in the environment of the server it starts: the bundled srt then runs on Electron's built-in node (D462) |
| `SUTRA_PRO_DEVTOOLS` | `unset` | desktop app: `1` adds View, Toggle Developer Tools to an installed app (a checkout has it) |
| `SUTRA_PRO_SELFTEST` | `unset` | desktop app: `1` runs the self-test and quits with its verdict as the exit status (`scripts/prove_desktop_app.py` does this on the packaged app) |
| `SUTRA_PRO_SELFTEST_DIR` | `<data>/selftest` | desktop app: where the self-test writes `selftest.json` and `selftest.png` |
| `SUTRA_SHARED_LIBRARY` | `unset` | the address of the central library's shared git repository (https, ssh, or a folder on this computer; never with a password in it). It wins over `repo` in `<data>/shared-library.json`. Unset and no file: no shared library, nothing is pulled and the library page shows nothing of it (D501). The file's other two lines have no variable: `"folder"` (D881: the one folder of that repository that is the library, `shared-library` for the Sutra repository) and `"share_after_run"` (D880, off unless `true`) |
| `SUTRA_DRY_RUN_WRITES` | `unset` | set by the engine only, in the environment of a program it runs as a real-data dry run (D502): the list of write calls (`engine/dry_run_writes.json`) the guard (`engine/dry_run_guard/sitecustomize.py`) refuses. Unset, the guard does nothing; never set it yourself |
| `SUTRA_DRY_RUN_BLOCKED` | `unset` | set by the engine only, beside `SUTRA_DRY_RUN_WRITES`: the file the guard writes one line to for each call it refused (host, method, path; never a body) |
| `SUTRA_EGRESS` | `unset` | set by the engine only, for a real-data dry run's own proxy (D798, engine/egress.py): JSON of the plan's hosts, the write list's path, the guard's path and its log; never a secret |
| `SUTRA_PRO_EXPECT_VERSION` | `unset` | desktop app: the version the self-test requires the server to report |
| `SUTRA_SLOW` | `unset` | `1`: the test suite also runs the tests marked `slow` |
| `SUTRA_BROWSER` | `unset` | `1`: the test suite also runs the tests marked `browser` (they need Chrome) |

The connectors give a run's child processes (the CLIs) one fixed allowlist of environment names: the `SUTRA_*` and `J2_*` names above are not passed on, and neither is any name that looks like a key,
a token or a secret.

## 5. Connector policy

Which provider and model serve a call is a small JSON policy: the app ships a default (Claude `sonnet`, Codex `gpt-5.6-luna`, order Claude then Codex, 900 s timeout, one retry). To change it, put your own at
`<data>/connectors/policy.json`; a policy that does not validate is ignored: the default is used and the reason is reported in the connector status. Tested CLI versions: Claude 2.1.308, Codex 0.146.0; `sutra-pro doctor` warns about any other.
