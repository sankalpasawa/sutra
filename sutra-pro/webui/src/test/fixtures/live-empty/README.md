The EMPTY state of the layout audit: what the real server sends when there is nothing (no team, no project, no note, no run, no usage). Same format as `../live`:
one JSON object per file, `{ "<exact request URL>": <response body> }`. Test-only, like everything under `src/test/`.

This folder is an OVERLAY, not a second copy. `LAYOUT_STATE=empty` (and `npm run test:layout`, which runs `full` then `empty`) serves `live/` with this folder laid over it
(`scripts/layout/config.mjs` `states`; a later folder's URL replaces an earlier one's). So a file here holds only a URL whose body is different when there is nothing,
plus the URLs only an empty screen asks for (the team that has not run yet, `/team/sutra-pulse`, an extra empty-state route in `config.emptyRoutes`). Settings, health and
connector answers are shared with `live/`.

The shapes were recorded from a throwaway server with an empty data folder (GET only) and sanitised: no path, no name, no private content. Two are deliberate departures from
what a fresh install sends, to draw the empty screen: `/api/recipes` is `[]` (a fresh install lists starter recipes) and the Library's template page is `items: []`, `total: 0`
(a fresh install lists the built-in templates).

`src/__tests__/layout-empty-state.test.ts` pins the exact list of URLs this folder replaces and the empty value of each; a new data-bearing read in a screen needs its
empty body here, or its empty state is never drawn.
