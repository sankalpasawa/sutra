/** Save what an address answers as a file of this computer; the page stays where it is. Without a name the server's own is used. */
export function saveFile(url: string, name = ''): void {
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
}
