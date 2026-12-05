Live-shaped fixtures: one JSON object per file, `{ "<exact request URL>": <response body> }`, the shapes the server really sends (sanitised: no owner name,
no home path, no private content). Test-only, like everything under `src/test/`.

Two readers, one format:

- `src/test/liveFixtures.ts` merges every file into one table for `__tests__/route-junk-gate.test.tsx` (the whole app at each route, a strict stub that
  throws on any URL a route is not meant to read).
- `scripts/layout/fixture-server.mjs` serves the same files to the layout audit (`npm run test:layout`), so the audit and the gate see the same data.

A URL lives in exactly one file. To add a read: add its URL and body here, then add the URL to the route's list in the gate.

The data holds the shapes that failed in the field, on purpose: a Vault note whose `filing` is objects, five chat cards with `text: ""`, a 1,621-character
needs-you question, a table-bearing note, 120 templates (24 to a page), a team whose purpose is 300 characters.
