/** A real Storage, in memory, for the tests of what a screen keeps in this browser (the Start style, the recent projects, the hidden questions).
 *  Some runners' `window.localStorage` has none of the Storage methods (Node's own web storage shadows jsdom's); a test puts this one in its place for
 *  its own run and calls the returned function to put the real one back. Test-only. */
export class MemoryStorage implements Storage {
  private map = new Map<string, string>()
  get length(): number {
    return this.map.size
  }
  clear(): void {
    this.map.clear()
  }
  getItem(k: string): string | null {
    return this.map.has(k) ? (this.map.get(k) as string) : null
  }
  key(i: number): string | null {
    return Array.from(this.map.keys())[i] ?? null
  }
  removeItem(k: string): void {
    this.map.delete(k)
  }
  setItem(k: string, v: string): void {
    this.map.set(k, String(v))
  }
}

/** Install a fresh MemoryStorage as `window.localStorage`; returns it and the way to put the old one back. */
export function installMemoryStorage(): { store: MemoryStorage; restore: () => void } {
  const real = Object.getOwnPropertyDescriptor(window, 'localStorage')
  const store = new MemoryStorage()
  Object.defineProperty(window, 'localStorage', { configurable: true, value: store })
  return {
    store,
    restore: () => {
      if (real) Object.defineProperty(window, 'localStorage', real)
      else delete (window as unknown as { localStorage?: Storage }).localStorage
    },
  }
}
