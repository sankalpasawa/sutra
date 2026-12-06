/** How long ago a time was, in a few words: "just now", "5m ago", "2h ago", "3d ago"; a month or more is its date. Pure. `seconds` is a Unix time in
 *  seconds (what the Vault serves); `nowMs` is the clock, injected so a test can pin it. A time in the future is "just now". */
export function agoLabel(seconds: number, nowMs: number): string {
  const diff = Math.max(0, Math.floor(nowMs / 1000 - seconds))
  if (diff < 60) return 'just now'
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`
  if (diff < 30 * 86400) return `${Math.floor(diff / 86400)}d ago`
  return new Date(seconds * 1000).toISOString().slice(0, 10)
}
