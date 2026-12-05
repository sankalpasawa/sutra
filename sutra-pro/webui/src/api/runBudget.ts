/** D423 — the dollars the Budget chip puts on ONE start request (API price, estimated).
 *
 *  The chip's pick never changes a setting: it rides with the next request and nothing is sent for
 *  the team default, so the team's own `usd_budget` applies. Both of the start composer's
 *  destinations take it, and the old Home sent it to both:
 *
 *    picked project  POST /api/say?dept=<dept> {text, usd_budget?, files?}
 *                    body checked in sutra_app/engine/views.py:959-972 (`_say_usd_budget`), applied
 *                    as this delivery's `J2_USD_BUDGET` in engine/api/commands.py:101-113;
 *                    the old caller: home.js:275-279 (sendToProject)
 *    the org chat     POST /api/chats/cs_org/messages {text, usd_budget?, files?}
 *                    ChatPost.usd_budget models.py:574-579, route agent.py:86-88;
 *                    the old caller: home.js:683, 1035 — see api/orgChat.ts sendOrgMessage
 *
 *  This STARTS a run and spends the owner's quota (RULE 5/7): wired here and reached only by the
 *  owner pressing send in the served app; the tests exercise it with a stubbed fetch.
 *
 *  INTEGRATION: `sendToProject` (api/compose.ts) belongs to another area, so the no-budget send
 *  still goes through it unchanged and only a chosen amount comes through here. The one-line
 *  change that folds this back into compose.ts is in the pull request.
 */
import { api } from './client'
import { sendToProject } from './compose'
import type { FileCarry } from './attachments'

/** The budget key of a start request: `{usd_budget: n}` for a chosen amount, `{}` for the default
 *  (the team's own budget applies, so the key must be absent — not null, not 0). */
export function usdBudgetBody(usd: number | null): { usd_budget?: number } {
  return usd === null ? {} : { usd_budget: usd }
}

/** POST /api/say?dept {text, files?, usd_budget?} — the picked-project send, carrying the chip's
 *  dollars. With no amount chosen it is the plain send (api/compose.ts sendToProject), so the body
 *  of an ordinary request is untouched. A 409 means the project is working, a 403 that it was
 *  deleted (ApiError.status), as projectSendRefusal words them. */
export async function sendToProjectWithBudget(
  dept: string,
  text: string,
  files: FileCarry[] = [],
  usd: number | null = null,
): Promise<void> {
  if (usd === null) {
    await sendToProject(dept, text, files)
    return
  }
  const body: { text: string; files?: FileCarry[]; usd_budget?: number } = { text, ...usdBudgetBody(usd) }
  if (files.length > 0) body.files = files
  await api.post(`/api/say?dept=${encodeURIComponent(dept)}`, body)
}
