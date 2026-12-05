/** The live-shaped fixtures (src/test/fixtures/live/*.json): ONE table of `GET <path?query>` -> response body, merged from every file.
 *
 *  A file is a JSON object whose keys are exact request URLs and whose values are the bodies the real server sends, sanitised (no
 *  owner name, no home path). The same files feed the layout audit's fixture server (scripts/layout/fixture-server.mjs), which is why
 *  the format is a plain `{url: body}` map. Two files naming one URL is an error: a fixture has one owner.
 *
 *  Test-only: nothing in production source imports this. */
import type { Json, RouteTable } from './liveHarness'

const files = import.meta.glob('./fixtures/live/*.json', { eager: true, import: 'default' }) as Record<string, Record<string, unknown>>

function merge(): Record<string, unknown> {
  const table: Record<string, unknown> = {}
  const owner: Record<string, string> = {}
  for (const [file, body] of Object.entries(files)) {
    for (const [url, value] of Object.entries(body)) {
      if (url in table) throw new Error(`live fixture ${url} is in both ${owner[url]} and ${file}`)
      table[url] = value
      owner[url] = file
    }
  }
  return table
}

/** url -> body, for every fixture file. */
export const LIVE_FIXTURES: Record<string, unknown> = merge()

/** The table `routeFetch` takes for exactly these URLs ("GET <url>" keys). A URL that no fixture holds is a thrown error here, so a
 *  route list cannot name a read nobody recorded. */
export function tableFor(urls: readonly string[]): RouteTable {
  const table: RouteTable = {}
  for (const url of urls) {
    if (!(url in LIVE_FIXTURES)) throw new Error(`no live fixture for GET ${url}`)
    table[`GET ${url}`] = LIVE_FIXTURES[url] as Json
  }
  return table
}
