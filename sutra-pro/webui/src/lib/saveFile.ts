/** Save a file on this computer: what an address answers, or what a page made; the page stays where it is. Without a name the server's own is used. */
export function saveFile(what: string | Blob, name = ''): void {
  const url = typeof what === 'string' ? what : URL.createObjectURL(what)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  if (url !== what) setTimeout(() => URL.revokeObjectURL(url), 10_000) // the browser reads it after the click
}
