/** What the browser saves as a file: the zip for support, and any text a page makes. */
import { api } from './client'
import { isObj, text } from './logs'

const FALLBACK_NAME = 'sutra-pro-diagnostics.zip'

/** The file name from the response's Content-Disposition (`attachment; filename="sutra-pro-
 *  diagnostics-20261204T101500Z.zip"`, ops/api.py:401-403); a plain fallback otherwise. */
export function diagnosticsFileName(header: string | null): string {
  const m = header ? /filename="([^"]+)"/.exec(header) : null
  return m && /^[A-Za-z0-9._-]{1,120}$/.test(m[1]) ? m[1] : FALLBACK_NAME
}

/** GET /api/ops/diagnostics with the launch token in the header (the route refuses it otherwise:
 *  401 bad_token). A refusal throws the server's own words. */
export async function fetchDiagnostics(): Promise<{ blob: Blob; fileName: string }> {
  const res = await fetch('/api/ops/diagnostics', { headers: { 'X-Sutra-Token': api.token }, cache: 'no-store' })
  if (!res.ok) {
    let words = `the app answered ${res.status}`
    try {
      const body: unknown = await res.json()
      const message = isObj(body) && isObj(body.error) ? text(body.error.message) : null
      if (message) words = message
    } catch {
      // not JSON: keep the status
    }
    throw new Error(words)
  }
  return { blob: await res.blob(), fileName: diagnosticsFileName(res.headers.get('content-disposition')) }
}

/** Hand a blob to the browser as a download under `fileName`. */
export function saveBlob(blob: Blob, fileName: string, doc: Document = document): void {
  const url = URL.createObjectURL(blob)
  const a = doc.createElement('a')
  a.href = url
  a.setAttribute('download', fileName)
  a.rel = 'noopener'
  a.style.display = 'none'
  doc.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url)
    } catch {
      // the page is gone
    }
  }, 10_000)
}
