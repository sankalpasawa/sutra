/** hitlink.ts — the deep link an in-chat search hit opens.
 *
 *  A row of GET /api/chats/search (sutra_app/orchestrator/api/chat_v2.py, built by
 *  `ChatSearch.search`) names BOTH the chat and the message that matched. Opening a hit therefore
 *  goes to `/chat/<sid>?m=<message id>`: the route carries the matched message id, so <LiveChat>
 *  can put that line in view and mark it instead of dropping the reader at the newest message.
 *  The `m-<id>` key is the one `mapChatMessageFull` gives a stored message (api/chat.ts).
 */

/** The query key that carries the matched message id. */
export const MESSAGE_PARAM = 'm'

const okMessageId = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0

/** The route one search hit opens. The message id rides as `?m=<id>` when it is a stored id. */
export function chatHitHref(sid: string, messageId?: number | null): string {
  const base = `/chat/${encodeURIComponent(sid)}`
  return okMessageId(messageId) ? `${base}?${MESSAGE_PARAM}=${messageId}` : base
}

/** The `?m=` of a location: the message the chat should land on, or undefined when there is none
 *  (missing, blank, zero, negative or not a whole number — a link is never trusted blindly). */
export function focusMessageIdFrom(search: string | URLSearchParams | null | undefined): number | undefined {
  if (search == null) return undefined
  const params = typeof search === 'string' ? new URLSearchParams(search) : search
  const raw = params.get(MESSAGE_PARAM)
  if (raw == null || raw.trim() === '') return undefined
  const n = Number(raw)
  return okMessageId(n) ? n : undefined
}

/** The transcript's DOM key for a stored message (`data-mid`), matching `mapChatMessageFull`. */
export function messageKey(messageId: number): string {
  return `m-${messageId}`
}
/** The id behind such a key; 0 for a line that is not stored yet. */
export const storedId = (key: string): number => Number(/^m-(\d+)$/.exec(key)?.[1] ?? 0)
