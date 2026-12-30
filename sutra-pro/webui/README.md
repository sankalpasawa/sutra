# Sutra Pro — Web UI (React + TypeScript + Vite, Three.js for graph views)

The whole interface of Sutra Pro. It is a React single-page app served by the FastAPI backend at `/webui/` and bundled into the desktop app (stable and beta).
It talks to the **existing** backend — the `/api/*` routes and the SSE stream — and never rewrites the Python.

## Stack rules (non-negotiable, the owner's)

1. **Everything is React + TypeScript.** Every screen, panel, drawer, dialog, list, form and chat is a component. No static HTML content pages, no
   server-rendered HTML, no `innerHTML` / `dangerouslySetInnerHTML`, no hand-written DOM code. The only `.html` is Vite's entry `index.html`.
2. **Three.js draws the graph and spatial views** (the circles of a run, a project and the Agent Org, and the graph of the Vault),
   through react-three-fiber, in `src/three/`. Each is lazy-loaded, sits inside `WebGLBoundary` with a 2D or List fallback, and moves as much as
   Settings, Look says. Every flat screen is plain React: Three.js is not for forms, tables, chat or settings.
3. **Links stay inside the app.** Use React Router (`<Link to>` / `navigate`, HashRouter). Never link to the old server pages (`/d/<team>/`, `/console`).
4. **No mock or sample data in production source.** The network is the only runtime path; fixtures live in tests; a failed read shows an honest empty or error state.
   Enforced by `src/__tests__/no-sample-data.guard.test.ts` and by `npm run build` (`scripts/check-bundle.mjs` fails the build when a sample string is found in `dist/`).
5. **One shell, one theme source.** Tokens come from `src/styles/tokens.css`; light and dark; no per-screen colours.
6. **Fluid motion** on every navigation (route, tab, panel, drawer) via Framer Motion, never an instant swap.

Enforced by `src/__tests__/ui-stack-rules.test.ts` (no DOM-string injection, no `.html`/`.js` in `src/`, no link out of the app,
Three.js in `src/three/` alone, loaded late and with a fallback) and `../tests/ui/test_legacy_ui_frozen.py` (no new file under `sutra_app/ui`). The old server-rendered UI
(`sutra_app/ui/pages`, `sutra_app/ui/static`) is frozen legacy that stays only until this app has replaced it; see `../AGENTS.md`.

## State

Shipped: the stable Sutra Pro app is this UI (since 0.11.0). It has one runtime path, the network: no mock or sample module exists in `src/`, and the build
scans the bundle for sample strings. The ADR-023 "render-only kit" does not govern this UI.

## Run it (dev)

```
cd sutra-pro/webui
npm install
npm run dev
```

Opens Vite on `http://localhost:5273` and proxies `/api` and `/ui` to a running Sutra Pro server (the first free port from 8780). Point it elsewhere with
`SUTRA_API_TARGET`, e.g. `SUTRA_API_TARGET=http://127.0.0.1:8781 npm run dev`.

`npm run dev` needs a running backend; writes need the served token, so use the beta `/webui/` on 8781.

### Scripts

| | |
|--|--|
| `npm run dev` | Vite dev server (proxies `/api` + `/ui` to the backend) |
| `npm run build` | typecheck (`tsc --noEmit`, tests included), `vite build` → `dist/`, then the bundle scan (`scripts/check-bundle.mjs`: fails when a string from `scripts/sample-sentinels.json` is in `dist/`) |
| `npm run typecheck` | types only |
| `npm test` | Vitest (jsdom): unit and component tests, the stack gate |
| `E2E_BASE=http://127.0.0.1:8781 npm run test:e2e` | the end-to-end gate: the app's own api modules and screens against a REAL running server, reads only (skips without `E2E_BASE`) |

## Layout

```
webui/
  index.html            # carries <!--SUTRA-BOOT--> for the server to inject the token
  vite.config.ts        # dev proxy, strict-CSP-friendly build, vitest config
  vitest.e2e.config.ts  # the e2e gate
  src/
    boot.ts             # reads the injected token/version
    api/                # typed client (X-Sutra-Token, error envelope, tab-heal), one module per backend area, SSE (events.ts), boot block (config.ts)
    hooks/              # data hooks (live reads + SSE refetch)
    screens/            # one component per route (Start, Project, Attention, Agent Org, Vault, Library, Work, Recipes, Logs, Settings, Raw chat, ...)
    components/         # ask/ (a question of a team), chat/ (the live chat), sandbox/, session/ (a whole session of an agent), setup/ (Claude Code and Codex),
                        # shell/ (sidebar, Find, layouts), ui/ (the kit: Page, Button, Mark, Face, ...)
    three/              # Three.js graph and spatial views + their fallbacks (WebGLBoundary)
    motion/             # Framer Motion: how what comes in moves, and the setting for it
    styles/             # tokens (light + dark), base, shell, per-screen css
    lib/                # light and dark (theme.ts), routes, the words for money and time, what the browser keeps
    e2e/                # the e2e gate
    test/               # what the tests share: the set-up, the server they pretend, recorded answers (fixtures/)
    __tests__/          # unit and component tests
```

## Design system (D896)

One neutral ground, black or white, and colour only for a state. A page says first how things stand, in one sentence, and shows each fact once.

| Part | Where | Rule |
|---|---|---|
| Colours, sizes, type | `src/styles/tokens.css` | Every colour is a custom property with a light and a dark value; dark is the default. Green is done, amber needs you, red is a fault, the one blue is the thing to press (one blue button a page at most). No other file names a colour |
| Type | `src/fonts` | Inter for everything; the system's monospaced font for code. A page's sentence is 26/32, weight 600 |
| Frame | `components/shell`, `components/ui/Page.tsx` | Sidebar 248 (56 with icons on a run), bar 52, a column of 360 at the right with one thing in it at a time. The page never scrolls sideways: the body scrolls, the bar and the sentence stay |
| Kit | `components/ui`, `src/styles/kit.css` | Buttons, tabs, rows, tables, menus, panels, `Waiting`, `Nothing`, `Failed`. Take a part from here before you write one |
| Faces | `components/ui/Face.tsx`, `lib/faces.ts`, `motion/Movement.tsx` | One shape and colour for each job (Chief of Staff, Planner, Budget Manager, Orchestrator, Reviewer), white for a builder, with the number of the builder. A face that works moves (Reading, Typing, Thread), one that waits blinks, one of 24 px or less stands still |
| Chats | `components/chat`, `hooks/useLiveChat.ts` | Words go to the team only while it works. Where nothing runs, or the team waits for an answer, the chat answers itself; "Let the team do it" sends the same words to the team and starts a new run. A line that did not arrive, a draft and the request on Start are kept (`lib/unsent.ts`, `lib/draft.ts`, `lib/keptRequest.ts`) |
| Marks | `components/ui/Mark.tsx`, `components/ui/Icon.tsx` | The sign of a state (done, at work, needs you, failed, stopped, not started) is the same everywhere |
| Circles | `screens/team/map/nest.ts`, `src/three/nest` | A run is a circle, its workflows are circles in it, and the files are diamonds on their edge. `nest.ts` makes the tree from the record and is the only count of workflows; the scene draws any tree of that shape (a run, a project of several teams, the company) |

Words on a page are plain: no engine word, no raw error, no invented number. What no answer of the server holds is left out.

Anything that is deleted asks first or can be undone for 10 seconds, and nothing is sent without a yes.

### What the pages leave out

The design shows a little more than the record and the routes of the server hold. Each of these needs a new record or a new route first; until then it is not on a page.

| Page | Left out | What is missing |
|---|---|---|
| Map, Files | Which workflows are still to be cut into pieces | A plan does not say it |
| Map, Files | Which file was read, for many reads of an older run ("which file is not recorded") | Those reads were kept as a count |
| Map | The pieces of a workflow that was cut before P325: they stand beside it, not in it | The change row did not name them |
| Result | The tests of each promise, and the text of each message before a yes | Only totals, recipients and the template are kept |
| A run, the column at the right | "Go back to it" for an earlier version; for a fault what was wanted beside what came; a new session of a chat | No route; a check keeps what was found, not what was expected |
| A run, All activity | "W1 became 8 workflows"; what came out of each check of the whole, when the record holds fewer results than checks | The engine writes down which workflows it took, not which one they were cut from; a result has no time |
| A run, its chat | "Try again" under a run that broke off | The route answers a line of the chat again, not a run: "Go on" stands over the page |
| A run, its menu | "Delete the files too"; "Its recipe" and "Open the folder" for a project that has not run yet | The server never deletes a project's folder; before the first run no answer names the recipe or the folder |
| Start, New project | Rename, file or archive a plan of several teams; copy a folder into a new project | No route |
| New project | How many files stand in the folder of a project that waits | No answer counts them |
| A project of several teams | Pause for one team; which builder asks for a permission; which file went from team to team; what an estimate said | No route; the record names the team only |
| A project of several teams, its menu | "Delete" | No route |
| A project of several teams, a permission of the computer | A button that opens the settings of Windows | The shell of the app opens addresses of the web only |
| A project of several teams, Page | The marks in the page itself for a part that is missing | The page is a file of the team, and nothing says where in it a workflow writes: the parts are named beside its address |
| Chats | "Begin a new chat" and "Earlier chats" of the company; "Open your notes" | The company has one chat, and nothing makes a note of a chat |
| Attention | Which builder waits, what an answer lets go on | The question names its team only |
| Work | A word about what should be different with "Go on" | The route that continues a stopped run takes no words: "Start it new" is the place for a changed request |
| Recipes | The starts of a recipe under a name it had before D896 | A version kept no name until then |
| Raw chat | The calls of the company's chat | They belong to no run |
| Raw chat | The words of a call that was "not kept word for word" | The engine counts such a call, with who made it, when and what it cost, and writes no record of its words |
| Raw chat, a whole session | What the tools answered and what the model thought, for a call without a session of its own; the beginning of a very long one | Only a call that kept its session has them; a page holds the newest 500 records of it |
| Raw chat, a whole session | What a thing amounts to ("5 tests"), and colours in code | The record has the text of a file, not what is in it: the lines are counted |
| Agent Org | Which team another one waits for; a move between sections or an archived team in "Changes" | The chart does not log them |
| Agent Org | "Its work" of one team; what an agent has spent, in dollars | The address of Work knows words, tags and states, no team; a budget is kept in credits, so its share is shown |
| Library, Templates | What a template gives, when the run that made it wrote no sentence about it | The record holds its files only: the row says in which project it was made, or nothing |
| Vault | The links between more than 6,000 notes | The server then says only how the teams are linked |
| Run report | The time lost to a spent budget or a sign-out; why a workflow was given up; why a call was cut off | Not recorded |
| Find | A workflow of a run, "21 of 50 built" | The search answers with saved workflows and the state alone |
| Find | A file of work that still goes on; who made a file, and at what time | `GET /api/results` has the work that has ended, and its day |
| Library | Copy a template to a team, take out a template or a result, change a skill or pass it on, compare with and without a skill, start its test | No route |
| Library, "Pass on" | "Say what it is good for", "Clean it and pass it on" | The check only finds; nothing writes the template again |
| Library | What each file of a result is for ("the report"); the steps and the inputs of a template that a run made | The record holds the files and the rules alone |
| Settings, Models | "Make first" for a model that is off, sign out | No route |
| Settings, Recurring | A budget for one time | A recurring task keeps its words and its rhythm alone; a run of it takes the budget of its team |
| Settings, Working folder | How many files each folder holds and their size, "Open the folder" | Nothing counts them; the desktop app opens files only, so the path can be copied |
| Settings, About | Restart, reset; the room the whole data folder takes; "Open the data folder"; that an update waits until no team is at work | No route, and nothing measures the folder (the size of the database stands in its line); the desktop app opens files only; an update asks before it restarts and waits for nobody |
| Health | Rows for the connector, the engine, the network and the shared library; a look every hour by itself | No check asks for them; the page checks when it is opened and on "Check again" |
| Work log | Which builder did a step ("Builder 2"); the steps at work | The log names the role alone, and holds a step once it has ended |

## Routing and motion (every screen inherits these)

- **Router** — `react-router-dom` v6 with **HashRouter** (routes live in the URL fragment, so the server serves one page and needs no catch-all). Nested layout
  routes keep the shell mounted while only the main pane changes.
- **Animation** — **Framer Motion**. `motion/Movement.tsx` wraps the app: it gives every movement its time, and follows Settings, Look (all, a little, none; without a
  pick `prefers-reduced-motion`). `motion/transitions.ts` has the two ways to move: `useEnter` for what is mounted (a page, `SidePanel`, `Dialog`, `Menu`, `Popover`), and
  `useFade` for what stays and shows something else (the body under the tabs: `shows` of `Page`), so a canvas and a scroll place are kept. What leaves is gone at once.

## Live data

Every screen reads its real endpoint: while loading it shows a loading state, on failure an honest error or empty state, never sample data. There is no
mock mode and no switch: `src/api/config.ts` only holds the boot block (`BOOT`) and the SSE event names.

- `src/api/client.ts` — the one place that asks the server, a typed fetch client: the `X-Sutra-Token` header, the server's `{error: {code, message, details}}` envelope as `ApiError`, and tab-heal
  (after a server restart the launch token dies; the client re-reads the boot block and replays the write once).
- `src/api/events.ts` — the SSE invalidation stream (`GET /api/events`, loopback, no token); hooks refetch on the named events.
- One `src/api/<area>.ts` per backend area, one hook per screen concern. Session ids are opaque strings, never parsed or built in the UI.

## Serving

- **Boot token.** `index.html` keeps the `<!--SUTRA-BOOT-->` marker so the server (`sutra_app/webhost/boot.py`) injects `{token, version}`; `boot.ts` reads `#sutra-boot`
  and the client sends `X-Sutra-Token`. No cookies (D81).
- **CSP.** The server sets `default-src 'self'; script-src 'self' <hashes>` (D82). The build disables Vite's modulepreload polyfill so the built `index.html`
  has no inline scripts. `connect-src 'self'` permits `/api/*` and the SSE stream.
- **Fonts** are self-hosted (`src/fonts`); a font CDN would be blocked by the CSP and Electron can be offline.
- **Base path.** `base: './'`, so the bundle works wherever FastAPI mounts it. `dist/` is gitignored; the desktop build runs `npm ci && npm run build`
  and bundles it (`scripts/build_desktop_app.py`), and the shell turns the UI and its backend flags on when the bundle is present.
