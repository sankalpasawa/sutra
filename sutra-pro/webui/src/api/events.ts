/** SSE stream helper.
 *
 *  TODO(chunk-4): wire the real stream at /api/events. EventSource cannot set a
 *  custom header, so the X-Sutra-Token has to travel another way (query param,
 *  or the backend's chat_live scheme) — to be settled against the live backend.
 *  Until then this is a no-op so screens can depend on the interface now. */
export interface SutraEvent {
  type: string
  [key: string]: unknown
}

export function subscribeEvents(_onEvent: (event: SutraEvent) => void): () => void {
  // no-op unsubscribe
  return () => {}
}
