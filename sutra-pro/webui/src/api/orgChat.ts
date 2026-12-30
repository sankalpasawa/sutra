/** The company's one chat, with the Chief of Staff: Start draws it at its right (screens/start/CompanyChat.tsx) and `/chat/cs_org` as a page of its own,
 *  both with the one LiveChat, which reads and sends for it like for any other chat (api/chat.ts). Here stand its id and the one line that another page
 *  sends to it. */
import { api } from './client'
import type { SendResult } from './chat'

/** The server's ORG_SESSION_ID (sutra_app/orchestrator/ids.py). */
export const ORG_SESSION_ID = 'cs_org'

/** POST /api/chats/cs_org/messages {text}: a line of the owner to the Chief of Staff (202: the answer comes in the chat). */
export function sendOrgMessage(text: string): Promise<SendResult> {
  return api.post<SendResult>(`/api/chats/${ORG_SESSION_ID}/messages`, { text })
}
