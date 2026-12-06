/** The reads the team page makes besides the team's own (`/api/departments/<id>`, `/api/state`, `/api/artifacts`): the shared team list
 *  (the dot and the crumb), the team's open items and the owner's sections (the crumb). Test-only: never import this from production
 *  source. A test that is not about them spreads this into its route table; an empty answer for each is what a server with nothing
 *  to say gives. */
export const TEAM_NEIGHBOURS: Record<string, object> = {
  'GET /api/departments': [],
  'GET /api/needs-you': [],
  'GET /api/sections': { version: 1, sections: [] },
}
