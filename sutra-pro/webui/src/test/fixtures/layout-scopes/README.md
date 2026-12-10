The SCOPES of the layout audit: the only place the audit lets a page write. Test-only, like everything under `src/test/`.

The audit is read-only: the Chrome guard (`scripts/layout/cdp.mjs`) fails every non-GET request to `/api/*` and the fixture server (`scripts/layout/fixture-server.mjs`)
answers it 405, and either one is a finding. One thing a screen shows cannot be reached that way: what it draws AFTER a write. The New project box draws its
"Project made" card once `POST /api/teams` has answered (and, with a first request, `POST /api/projects`). A scope is how an audited page gets that, and nothing more.

A scope file is `{ "writes": { "<METHOD> /api/<path>": { "status": 2xx, "body": ... } }, "reads": { "<url>": body } }` (`validateScope`, `scripts/layout/steps.mjs`):

- `writes` are the writes the fixture server answers for the page that names the scope, with exactly that status and body. A key is the method and the path, no query.
- `reads` replace the answer of the same URL in `../live` for that page; a URL that ends in `*` is a prefix (the page makes up a `client_id` of its own).
- An interaction names scopes in `scripts/layout/config.mjs` (`scopes: ['new-project-made', 'new-project-sent']`); they merge in that order, a later key wins.

What keeps the audit read-only everywhere else:

| Rule | Held by |
|---|---|
| a write is allowed for the page that names it, and ends with that page | `auditPage` clears the guard's permit when the page is measured; `run.mjs` sets `server.scope(null)` in a `finally` |
| both layers must agree | the Chrome guard permits only the scope's keys, and the fixture server answers only the scope's keys; any other write is refused by both and is a `non-get-request` finding |
| a page that names a scope must really make each of its writes, once | else a `write-not-made` finding: the state measured is not the one after the write |
| a live server never gets one | `pagesOf` drops interactions (and so scopes) for a live run |
| the only controls an interaction may click that write | `Create project` and `Create and start`, in the interactions whose scope answers writes (`__tests__/layout-steps.test.ts`) |

The files here:

| File | Holds |
|---|---|
| `new-project-made.json` | `POST /api/teams` -> the team `pilates-studio` (201), and its engine settings (what the card promises) |
| `new-project-sent.json` | `POST /api/projects` -> 202 with the owner's line 7, no project yet, and that line still pending: the plan is being drafted |
| `new-project-found.json` | the project of that request exists (`/api/projects?client_id=*`) |
| `new-project-failed.json` | the plan could not be made: line 7 turned `error` and the server's sentence after it |
| `sidebar-menus.json` | reads only: a long sidebar (a section, twelve projects in All projects, an archived project and section, three plans), for the `menu:` pages |
| `sidebar-many-sections.json` | reads only, laid over it: 19 sections, so a project's menu is taller than the window |

`__tests__/layout-scopes.test.ts` runs the app's own functions (`mapTeamMade`, `fetchPlanFailure`, `findStartedProject`, `fetchRunPromises`) against these answers, so a URL or a
shape the app stops using fails a test instead of drawing a different card.
