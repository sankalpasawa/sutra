import type { FileCarry } from './attachments'
import { api } from './client'

/** Gives a project that exists its next request: `POST /api/say?dept=` {text, start, files?, usd_budget?}. It begins a run and spends the owner's quota, so
 *  only a press sends it. `start` says to the server that it is one: in a project that waits for an answer the words would else be taken as that answer, and
 *  in one that works as a note to it. `usd` holds for this request only; null is the budget of the project. An ApiError of status 409: the project cannot
 *  begin now; 403: it was deleted. */
export async function startInProject(dept: string, text: string, files: readonly FileCarry[] = [], usd: number | null = null): Promise<void> {
  await api.post(`/api/say?dept=${encodeURIComponent(dept)}`, { text, start: true, ...(files.length > 0 ? { files } : {}), ...(usd === null ? {} : { usd_budget: usd }) })
}
