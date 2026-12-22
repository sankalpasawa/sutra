Live-shaped fixtures: one JSON object per file, `{ "<exact request URL>": <response body> }`, the shapes the server really sends (sanitised: no owner name,
no home path, no private content). Test-only, like everything under `src/test/`.

Two readers, one format:

- `src/test/liveFixtures.ts` merges every file into one table for `__tests__/route-junk-gate.test.tsx` (the whole app at each route, a strict stub that
  throws on any URL a route is not meant to read).
- `scripts/layout/fixture-server.mjs` serves the same files to the layout audit (`npm run test:layout`), so the audit and the gate see the same data.

A URL lives in exactly one file. To add a read: add its URL and body here, then add the URL to the route's list in the gate.

The data holds the shapes that failed in the field, on purpose: a Vault note whose `filing` is objects, five chat cards with `text: ""`, a 1,621-character
needs-you question, a table-bearing note, 120 templates (24 to a page), a team whose purpose is 300 characters.

What the audit's INTERACTIONS need (`scripts/layout/config.mjs` `interactions`, FIX2-AUDIT): a page that hides something (an open menu, a Session view, a document
tab) is opened by read-only steps and measured open, so each state it reaches has its reads recorded here.

- A body that is a JSON STRING is a text file the server reads out as it is (`/api/artifact?name=prd.md&dept=...` is Markdown, `receipts.jsonl` is lines of JSON,
  `summary.json` is JSON text): the fixture server sends it as `text/plain`, not as a quoted JSON string.
- A body that is the server's not-found refusal (`{ "error": { "code": "not_found", ... } }`) is answered 404, as the server does (a template the Library does not list).
- `/view?name=&dept=` (the sandboxed page preview frame) is served from the text recorded for the same query under `/api/artifact`.
- `team-docs.json` is a FINISHED team (`/team/studio-docs`) with design documents, a digest, check receipts and a code file with tests; `team.json` is a team with a
  run that waits on an answer; `team-page.json` is a team that builds a page. `project-page.json` is a second team that has made a page (`studio-site`): the plan
  of `plan.json` names it after `bean-there`, so the project page's Page tab (`/project/prj_0a1b2c3d4e5f?tab=page`) has two teams to choose between.
- A Claude session (`/api/chats/<sid>/transcript?limit=100`) is the golden page of `src/__tests__/fixtures/session/page-claude.json` with its session id changed,
  with one long tool command and one long reply, so the Session view is measured with a chat that used tools.
- The sidebar's sections hold an ARCHIVED section, the Vault's Library holds 60 templates (a group of more than 50 rows has a pager) and one run holds notes of two
  agents (an agent group), and the Library holds three skills (one with 14 rules), a catalog, a team's rules and the packs.
