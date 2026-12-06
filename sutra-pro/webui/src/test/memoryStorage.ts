/** A real Storage, in memory. This runner's `window.localStorage` has none of the Storage methods (Node's own web storage shadows
 *  jsdom's), so a store that keeps a per-viewer choice in it is given this one. Test-only. */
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

/** Put a fresh MemoryStorage on `window.localStorage`; the returned function puts the runner's own back. */
export function installMemoryStorage(): { store: MemoryStorage; restore: () => void } {
  const real = Object.getOwnPropertyDescriptor(window, 'localStorage')
  const store = new MemoryStorage()
  Object.defineProperty(window, 'localStorage', { value: store, configurable: true, writable: true })
  return {
    store,
    restore: () => {
      if (real) Object.defineProperty(window, 'localStorage', real)
    },
  }
}
