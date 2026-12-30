# Getting started with Sutra Pro

You write what you need. Sutra Pro gives it to a team of agents, which plans it, builds it in small workflows and checks each one, and asks
you only what it must. The same five jobs lead every team: the Chief of Staff talks with you, the Planner plans, the Budget Manager looks
after the money, the Orchestrator hands out the work and the Reviewer checks it. (The code calls them Identity, Adaptation, Priority,
Coordination and Audit.) Everything runs on your machine, on `127.0.0.1`, with the Claude and Codex command-line tools you are already
signed in to. No API key is used or stored (D7).

This page takes you from nothing to a first finished request. The other documents: [OPERATIONS.md](OPERATIONS.md) (data folder,
backup, upgrade, logs), [TROUBLESHOOTING.md](TROUBLESHOOTING.md) (one entry per failure) and [ENVIRONMENT.md](ENVIRONMENT.md)
(every variable and setting).

## 1. Prerequisites

| You need | For | Check |
|---|---|---|
| [uv](https://docs.astral.sh/uv/) | installing; it fetches Python 3.11 when the machine has none | `uv --version` |
| Claude CLI, signed in with a subscription account (not an API key) | the main model connector | `claude auth status` |
| Codex CLI, signed in with ChatGPT | the second connector, used when Claude is out of quota or unavailable | `codex login status` |
| Google Chrome | Audit screenshots the site at 360 and 1280 px; without it Audit judges from code only. It is also the one browser the app is measured in (D92) | `sutra-pro doctor` |
| Node 20 | development only (the JavaScript tests of the gate); never needed to run the app | `node --version` |

You need at least one of the two CLIs for real work. With neither, the app still starts: use `--offline` (section 3) to look around.
An API-key login is refused on purpose (D34); sign out and sign in with your subscription (`claude auth login`, `codex login`).

## 2. Install

From a checkout of the repository:

```bash
uv venv .venv --python 3.11 && uv pip install --python .venv/bin/python -e ".[dev]"
scripts/run.sh
```

`scripts/run.sh` checks the setup offline, then starts the server and opens the browser. It creates `.venv` itself when there is none. A checkout serves the old pages until
the React app is built (`npm ci && npm run build` in `webui/`) and switched on: `SUTRA_WEBUI=1 SUTRA_VAULT_V1=1 SUTRA_NODES_V1=1 SUTRA_WORK_V1=1 SUTRA_RECIPES_V1=1 SUTRA_ASK_V1=1 scripts/run.sh`
(the switches its screens read; the wheel and the apps need none of this, see below).

The apps need no Python and no uv. Download them from the [Sutra Pro releases](https://github.com/sankalpasawa/sutra/releases?q=sutra-pro)
(the release is named by its tag `sutra-pro-vX.Y.Z`; it is never the repository's "Latest" one, D100):

| System | Asset | What to do |
|---|---|---|
| macOS 13 or newer | `Sutra-Pro-arm64.dmg` (Apple silicon) or `Sutra-Pro-x86_64.dmg` (Intel) | open it, drag **Sutra Pro** onto Applications, open it; see [RELEASE-macos.md](RELEASE-macos.md) |
| Windows 10 / 11 | `Sutra-Pro-Setup-x64.exe`, or `Sutra-Pro-win-x64.zip` to unzip anywhere | run it, start **Sutra Pro** from the Start menu; see [RELEASE-windows.md](RELEASE-windows.md) |

The Mac app is signed with a Developer ID and notarized by Apple (an ad-hoc build, made when the signing secrets are missing, needs "right-click, Open").
The Windows files are unsigned for now (D102), so the first launch needs one extra click: "More info, Run anyway".
An app is a window (D116): it starts its own server on this computer, shows it, and stops it when you close the window. If the command (`sutra-pro`) is already
serving your data folder, the app shows that server instead and leaves it running when you close the window. Its own logs are `~/.sutra-pro/logs/desktop.log`
(the window) and `app.log` (the server).

From a release as a command (the wheel on the same page; see [RELEASE.md](RELEASE.md)). The wheel carries the React app and serves it by default (D566), the same app and the
same switches the desktop apps use; nothing needs to be turned on. `SUTRA_WEBUI=0` brings the old pages back until they are deleted:

```bash
uv tool install https://github.com/sankalpasawa/sutra/releases/download/sutra-pro-vX.Y.Z/sutra_pro-X.Y.Z-py3-none-any.whl
sutra-pro --help
```

Then look at the machine once:

```bash
sutra-pro doctor
```

`doctor` runs thirteen checks (Python, data folder, free space, database, `.env`, both CLIs, `gh`, Chrome, port, second instance,
default browser, locked settings). Each failure carries a one-line fix; [TROUBLESHOOTING.md](TROUBLESHOOTING.md) has
an entry per check. It makes no model call.

## 3. First run

```bash
sutra-pro
```

The server takes the first free port from 8780 to 8799 (`--port N` or `SUTRA_PORT` means exactly that port), prints the address
and opens Chrome on it (or your default browser when Chrome is missing; `--browser default` forces the default). Add `--no-browser`
to open nothing. The first start creates the data folder (`~/.sutra-pro` when installed, `./data` in a checkout; `--data-dir D` or
`SUTRA_DATA_DIR` choose another one) and seeds the template library.

To try it with no model at all, start it offline: `sutra-pro --offline`. The stub connector answers in place of Claude and Codex and
the engine plays its mock mode, so nothing is spent and nothing needs a login. The answers are canned; it is for looking at the screens.

The first window says **Welcome to Sutra Pro** and four things it read from this computer: which model can answer right now, where your files are,
what leaves the computer (what you type and the files a step reads go to the model you chose, over your own signed-in command-line tool, never with an
API key), and what the team asks you first. **Start** keeps the window away for good, **Show this again next time** closes it for now.

## 4. The first request

**New**, at the top of the sidebar, opens Start. Say what you want, for example *Build a landing page for a coffee shop*, and press the arrow.

- The paper clip adds files. **New project** can be changed to a project you have; "Name it, or use a folder you have" opens a page for that.
- The budget is what the team may use before it asks you. It counts at API prices; a plan you are signed in with covers it.
- **Options**: what to make, the section it goes to, and **Decide for me**: the team takes its own suggestion and goes on. More money,
  and anything that goes out, still come to you.

What happens next, on the page of the run:

1. The Chief of Staff reads the request. When something is not clear, it asks.
2. The Planner makes a plan. Builders make its workflows, several at once, and the Reviewer checks each one.
3. When the team needs you, the page says so in its headline, the question stands at the foot of the chat, and **Attention** in the sidebar counts it.
4. When all is ready the page opens on the result. To change something, write it in the chat and press **Let the team do it**: the team starts the next version from
   what is there.

If something cannot be done the app says so in plain words and changes nothing. When no model can be reached, your request is kept and a window helps you to
sign in (see [TROUBLESHOOTING.md](TROUBLESHOOTING.md), F1).

## 5. Reading the screens

Every page says in one sentence how things stand, and shows each fact once. Green is done, yellow needs you, red is a fault. A white face is a builder at work.

### A run

| View | What it shows |
|---|---|
| **Result** | what was made, what you asked for beside it, and how each part was checked. It comes first once the run is ready |
| **Map** | the request as one large circle, with its workflows as circles in it. A workflow that is made of smaller ones holds them inside. Press a circle to go in, **Whole** or Escape to come out. The small diamonds at a circle are its files: press them to see which file each workflow read and made |
| **Page** | the page that was made, when there is one, at the width of a computer or a phone |
| **Plan** | every workflow in order: what it is for, what it waits for, who makes it, what it cost |
| **Files** | every file, with its text, what changed in it and the copy in your own folder |

"What the marks mean", at the lower left of the Map, explains the marks:

| Mark | Meaning |
|---|---|
| white face | a builder is at work |
| green tick | built, and every check passed |
| empty ring | not started |
| yellow question mark | needs you |
| red mark | a check failed |
| square in a ring | stopped on the way |
| faded | another one took its place |

The five faces over the circles are the five jobs. Press one to see what it does now, what it reads and what it hands on; press a workflow for its plan, its tries,
its checks and its builder's own words. The strip at the bottom says who is at work now and what comes next. **All activity** lists everything that happened.
A step of an agent is kept with its goal, what it was given, what it did and the checks that code ran on it: **Settings and logs > Work log** has them all, with their cost.

The page follows the work by itself. When the live connection is cut it asks again every few seconds.

### The other pages

| Page | What it is for |
|---|---|
| **Find** (Ctrl K) | projects, saved workflows, notes, files, chats and settings, by a word |
| **Attention** | everything that waits for you, with its answer buttons, and what is new since you last looked |
| **Agent Org** | your teams as circles, what each one is for, and every change to them |
| **Work** | all you ever asked for, with its state, time and cost |
| **Recipes** | requests that worked once, ready to be used again with other words |
| **Library** | templates and skills the teams have learned, and the results of all projects |
| **Vault** | the notes, files and links of everything, as a list or as a graph |
| **Raw chat** | the exact words that went to a model and came back |
| **Settings and logs** | models, engine, budgets, notices, looks; usage, health, the work log and the run reports |

## 6. Answering a team's question

The question stands at the foot of the run's chat, and in **Attention**. Press an answer, or write your own. It goes to that team only. Typical questions are a
choice between two readings of your request, more budget, and a yes before something is sent.

Words the team understands in an answer: `continue`, `ship` (finish as it is), `drop` and `stop` (stop the whole run here). A budget
can be raised with a number ("add 20"). Owner overrides such as `budget +N` need the override key (`J2_OVERRIDE_KEY`; see
[ENVIRONMENT.md](ENVIRONMENT.md)).

To go on with finished work, write in its chat and press **Let the team do it**: the team starts a new version from what is there. With **Send** the chat answers by
itself and starts nothing. The menu of the run (the three dots) has the rest: earlier versions, what the team knows, make it a recipe, start over, archive and
delete.

## 7. Stopping

- **One run**: **Stop** in its bar. It asks first and says what stays: everything that is built. A question with a stop choice does the same: answer `stop`.
- **The whole app**: press Ctrl+C in the terminal that runs `sutra-pro`, or run `sutra-pro stop` from another one. Live teams are
  stopped cleanly (up to about 12 seconds), their work is kept, and the team chat offers to continue next time (F8).
- **Check what runs**: `sutra-pro status` says whether it is running, where and whether it is healthy (exit code 0 when running, 1 when not).
- **Open it again**: `sutra-pro open` opens the browser on the running instance. Starting `sutra-pro` a second time on the same data
  folder does the same instead of starting a second server (D94).

## 8. Where to look next

- **Settings and logs**, at the foot of the sidebar: Usage and limits (what the month cost, by project, agent and model), the Work log, Run reports, and Health with a
  diagnostics file to save. See [OPERATIONS.md](OPERATIONS.md).
- The same place has Models (test, sign in, and which model does which job) and Engine (how the teams work; a few switches are locked and change
  only with `sutra-pro config set`). See [ENVIRONMENT.md](ENVIRONMENT.md).
- Something wrong: run `sutra-pro doctor`, then read [TROUBLESHOOTING.md](TROUBLESHOOTING.md).
