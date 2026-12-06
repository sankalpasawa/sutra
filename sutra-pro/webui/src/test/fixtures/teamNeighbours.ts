import type { RouteTable } from '../liveHarness'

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
}

/** The document reads of ANY team and saved run (the tab strip's groups and summary, the viewer's check receipts): an empty groups listing and a
 *  404 for each file, which is what a server with no documents answers. A test that opens a team other than `web-design`, or a saved run, spreads this. */
export function docReads(dept: string, run?: string): RouteTable {
  const q = run ? `&run=${run}` : ''
  return {
    [`GET /api/artifacts/groups?dept=${dept}${q}`]: { schema: 'artifacts-groups/1', main: null, groups: [] },
    [`GET /api/artifact?name=summary.json&dept=${dept}${q}`]: () => new Response('', { status: 404 }),
    [`GET /api/artifact?name=receipts.jsonl&dept=${dept}${q}`]: () => new Response('', { status: 404 }),
  }
}
