/** A stand-in for the engine's `GET /api/run-output/result?...&limit=&offset=` (`engine/runout.py` `_cut` and `chunk`), for tests: it starts a part at the first character
 *  that begins at or after `offset` (the tail of a character that began before it is dropped), ends it at the last WHOLE character that fits in `limit` bytes (a character
 *  cut at the end is left for the next part), and says where the next part starts (`next`). Never more than `RESULT_CHUNK` bytes a call. Test-only. */
import { RESULT_CHUNK } from '../api/teamResult'

const enc = new TextEncoder()
const dec = new TextDecoder()

export interface ServedPart {
  text: string
  offset: number
  next: number
  size: number
  eof: boolean
  name: string
}

export const bytesOf = (text: string): Uint8Array => enc.encode(text)

/** What the engine answers for the copy `bytes` at `offset` for at most `limit` bytes. */
export function serveResult(bytes: Uint8Array, offset: number, limit: number, name = 'report.md'): ServedPart {
  const size = bytes.length
  const at = Math.min(Math.max(0, offset), size)
  const data = bytes.slice(at, at + Math.max(1, Math.min(limit, RESULT_CHUNK)))
  let from = 0
  while (from < data.length && (data[from] & 0xc0) === 0x80) from += 1
  let end = data.length
  let j = end - 1
  while (j >= from && (data[j] & 0xc0) === 0x80) j -= 1
  if (j >= from) {
    const lead = data[j]
    const need = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1
    if (end - j < need) end = j
  }
  const next = at + end
  return { text: dec.decode(data.slice(from, end)), offset: at, next, size, eof: next >= size, name }
}
