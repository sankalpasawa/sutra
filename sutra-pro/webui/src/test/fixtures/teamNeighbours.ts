
/** The reads the team page makes besides the team's own (`/api/departments/<id>`, `/api/state`, `/api/artifacts`): the shared team list
 *  (the dot and the crumb), the team's open items and the owner's sections (the crumb), the run's groups and summary (the tab strip: a
 *  tab per document and the Digest; a run with no groups and no summary yet has neither) and its check receipts (the Files tab and an opened file). Test-only: never import this from production
 *  source. A test that is not about them spreads this into its route table; an empty answer for each is what a server with nothing
 *  to say gives. */
export const TEAM_NEIGHBOURS: Record<string, object> = {
  'GET /api/departments': [],
  'GET /api/needs-you': [],
  'GET /api/sections': { version: 1, sections: [] },
  'GET /api/artifacts/groups?dept=web-design': { schema: 'artifacts-groups/1', main: null, groups: [] },
  'GET /api/artifact?name=summary.json&dept=web-design': () => new Response('', { status: 404 }),
  'GET /api/artifact?name=receipts.jsonl&dept=web-design': () => new Response('', { status: 404 }),
  'GET /api/artifact?name=graph.json&dept=web-design': () => new Response('', { status: 404 }), // the run's workflow graph (D626): none yet
}

/** What a server answers for a run nothing scored (`GET /api/audit-scores`, D569): no score, the gate, no workflow and no file. */
export const NOTHING_SCORED = { workflow: { score: null, gate: 0.8, passed: null }, steps: [], files: [] }
