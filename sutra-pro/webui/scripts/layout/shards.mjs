// How the full audit is split across processes. Pure: no I/O, so a unit test can pin it (src/__tests__/layout-shards.test.ts).
//
// One process audits about 1.6 s a page on a CI runner and the audit is 678 pages (two states x three widths x two themes x ~56 pages), which is
// longer than the CI job's 20 minutes. So `npm run test:layout` runs one child process per (state, theme), each with its own Chrome and its own
// fixture server, a few at a time. The union of the shards is exactly the pages one process would audit: nothing is dropped by splitting.
//
// The one thing a split changes is the baseline's "an entry that no longer fires FAILS the run" rule: a shard that does not visit an entry's
// page would call it stale. While baseline.json is empty (the goal, and today) there is no entry to be stale; with entries the audit runs as ONE
// process so the rule keeps its meaning.

/** The shards of one run: one per (state, theme), or a single shard with everything when the baseline holds entries. */
export function shardPlan({ states, themes, baselineEntries = 0 }) {
  if (!states.length || !themes.length) throw new Error('shardPlan needs at least one state and one theme')
  if (baselineEntries > 0) return [{ states: [...states], themes: [...themes] }]
  const plan = []
  for (const state of states) for (const theme of themes) plan.push({ states: [state], themes: [theme] })
  return plan
}

/** How many shards run at once: the asked number (LAYOUT_JOBS), else one per CPU, never more than there are shards and never fewer than one. */
export function concurrency({ shards, cpus, asked }) {
  const n = Number.isInteger(asked) && asked > 0 ? asked : cpus
  return Math.max(1, Math.min(shards, n))
}

/** The exit status of the run from its shards': a harness error (2) beats findings (1) beats a pass (0). */
export function combinedExit(codes) {
  if (codes.some((c) => c === 2 || c === null)) return 2
  return codes.some((c) => c !== 0) ? 1 : 0
}

/** The label of a shard, e.g. `full/dark`. */
export const shardLabel = (s) => `${s.states.join('+')}/${s.themes.join('+')}`
