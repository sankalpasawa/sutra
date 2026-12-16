/** The composer's draft store (components/chat/draft.ts) and the Composer that uses it.
 *
 *  A draft is per-chat, per-viewer and lives only in this browser's localStorage (migration of
 *  sutra_app/ui/static/js/chat_draft.js). These tests assert the stored shape, the 14-day expiry, the
 *  30-chat prune, and that the Composer really writes/restores/clears through it — break the wiring
 *  (stop saving on change, stop loading on mount, stop clearing on send) and they fail.
 */
import { fireEvent, render, screen } from '@testing-library/react'
import { clearDraft, loadDraft, loadMode, saveDraft, saveMode } from '../components/chat/draft'
import { Composer } from '../components/chat/Composer'

const KEY = (sid: string): string => `sutra:draft:${sid}`
const MODE_KEY = (sid: string): string => `sutra:mode:${sid}`
const DAY = 24 * 60 * 60 * 1000

/** A real Storage, in memory. This runner's `window.localStorage` is an empty object with none of
 *  the Storage methods (Node's own web storage shadows jsdom's), so the draft store has to be given
 *  a working one to be exercised at all. Insertion order is kept, as `key(i)`/`length` require. */
class MemoryStorage implements Storage {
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

let store: MemoryStorage
const realStorage = Object.getOwnPropertyDescriptor(window, 'localStorage')

beforeEach(() => {
  store = new MemoryStorage()
  Object.defineProperty(window, 'localStorage', { value: store, configurable: true, writable: true })
})

afterEach(() => {
  if (realStorage) Object.defineProperty(window, 'localStorage', realStorage)
})

/* ---------------- the store ---------------- */

describe('draft.ts', () => {
  it('saves under sutra:draft:<sid> with a timestamp and loads it back', () => {
    saveDraft('cs_x', 'half a thought')
    const raw = window.localStorage.getItem(KEY('cs_x'))
    expect(raw).toBeTruthy()
    const parsed = JSON.parse(raw as string) as { t: string; at: number }
    expect(parsed.t).toBe('half a thought')
    expect(typeof parsed.at).toBe('number')
    expect(loadDraft('cs_x')).toBe('half a thought')
  })

  it('keeps one draft per chat, and an empty draft clears instead of storing blank', () => {
    saveDraft('cs_a', 'for A')
    saveDraft('cs_b', 'for B')
    expect(loadDraft('cs_a')).toBe('for A')
    expect(loadDraft('cs_b')).toBe('for B')

    saveDraft('cs_a', '   ')
    expect(window.localStorage.getItem(KEY('cs_a'))).toBeNull()
    expect(loadDraft('cs_a')).toBe('')
    expect(loadDraft('cs_b')).toBe('for B')
  })

  it('clearDraft removes only that chat', () => {
    saveDraft('cs_a', 'for A')
    saveDraft('cs_b', 'for B')
    clearDraft('cs_a')
    expect(window.localStorage.getItem(KEY('cs_a'))).toBeNull()
    expect(loadDraft('cs_b')).toBe('for B')
  })

  it('drops a draft older than the 14-day TTL, and removes the stale key', () => {
    window.localStorage.setItem(KEY('cs_old'), JSON.stringify({ t: 'stale', at: Date.now() - 15 * DAY }))
    window.localStorage.setItem(KEY('cs_fresh'), JSON.stringify({ t: 'fresh', at: Date.now() - 13 * DAY }))
    expect(loadDraft('cs_old')).toBe('')
    expect(window.localStorage.getItem(KEY('cs_old'))).toBeNull()
    expect(loadDraft('cs_fresh')).toBe('fresh')
  })

  it('ignores a key that is not the stored shape (and clears it)', () => {
    window.localStorage.setItem(KEY('cs_junk'), 'not json')
    expect(loadDraft('cs_junk')).toBe('')
    expect(window.localStorage.getItem(KEY('cs_junk'))).toBeNull()
    window.localStorage.setItem(KEY('cs_noat'), JSON.stringify({ t: 'x' }))
    expect(loadDraft('cs_noat')).toBe('')
  })

  it('refuses a session id that is not an opaque chat id (no key written, nothing read)', () => {
    saveDraft('../etc/passwd', 'nope')
    expect(window.localStorage.length).toBe(0)
    expect(loadDraft('../etc/passwd')).toBe('')
  })

  it('prunes to the 30 newest chats on save, oldest first', () => {
    const now = Date.now()
    for (let i = 0; i < 31; i += 1) {
      // at ascending: cs_00 is the oldest
      window.localStorage.setItem(KEY(`cs_${String(i).padStart(2, '0')}`), JSON.stringify({ t: `d${i}`, at: now - (31 - i) * 1000 }))
    }
    expect(window.localStorage.length).toBe(31)

    saveDraft('cs_new', 'the newest')

    const keys = Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i) as string).filter((k) => k.startsWith('sutra:draft:'))
    expect(keys).toHaveLength(30)
    expect(loadDraft('cs_new')).toBe('the newest')
    // the two oldest went, the newest of the pre-existing ones stayed
    expect(window.localStorage.getItem(KEY('cs_00'))).toBeNull()
    expect(window.localStorage.getItem(KEY('cs_01'))).toBeNull()
    expect(loadDraft('cs_30')).toBe('d30')
  })

  it('stores the composer mode per chat, with the same TTL', () => {
    saveMode('cs_x', 'team')
    expect(JSON.parse(window.localStorage.getItem(MODE_KEY('cs_x')) as string).m).toBe('team')
    expect(loadMode('cs_x')).toBe('team')
    saveMode('cs_x', 'nonsense' as unknown as 'team')
    expect(loadMode('cs_x')).toBe('team')
    window.localStorage.setItem(MODE_KEY('cs_old'), JSON.stringify({ m: 'direct', at: Date.now() - 15 * DAY }))
    expect(loadMode('cs_old')).toBe('')
  })
})

/* ---------------- the Composer that uses it ---------------- */

const composer = (sid: string | undefined, onSendTeam = vi.fn()): { onSendTeam: ReturnType<typeof vi.fn>; rendered: ReturnType<typeof render> } => ({
  onSendTeam,
  rendered: render(
    <Composer
      sid={sid}
      who="Pulse"
      canSend
      canAskModel={false}
      isAgentChat={false}
      replying={false}
      onSendTeam={onSendTeam}
      onAskModel={vi.fn()}
      onSteer={vi.fn()}
      onStop={vi.fn()}
    />,
  ),
})

describe('Composer draft persistence', () => {
  it('writes what the owner types into this chat’s draft, and restores it on a later mount', () => {
    const first = composer('cs_x')
    fireEvent.change(screen.getByLabelText('Message Pulse'), { target: { value: 'half a thought' } })
    expect(loadDraft('cs_x')).toBe('half a thought')

    first.rendered.unmount()
    composer('cs_x')
    expect((screen.getByLabelText('Message Pulse') as HTMLTextAreaElement).value).toBe('half a thought')
  })

  it('D638: never cuts a pasted brief: the box has no maxLength, and an 8,289-character brief is sent whole', () => {
    const { onSendTeam } = composer('cs_x')
    const area = screen.getByLabelText('Message Pulse') as HTMLTextAreaElement
    expect(area.hasAttribute('maxlength')).toBe(false)
    const brief = 'Build Pulse. '.repeat(700).slice(0, 8289)
    fireEvent.change(area, { target: { value: brief } })
    fireEvent.keyDown(area, { key: 'Enter' })
    expect(onSendTeam).toHaveBeenCalledWith(brief.trim())
  })

  it('clears the draft once the line is sent', () => {
    const { onSendTeam } = composer('cs_x')
    const area = screen.getByLabelText('Message Pulse')
    fireEvent.change(area, { target: { value: 'ship it' } })
    expect(loadDraft('cs_x')).toBe('ship it')

    fireEvent.keyDown(area, { key: 'Enter' })
    expect(onSendTeam).toHaveBeenCalledWith('ship it')
    expect(loadDraft('cs_x')).toBe('')
    expect((area as HTMLTextAreaElement).value).toBe('')
  })

  it('keeps each chat’s draft apart, and writes none without a session id', () => {
    const a = composer('cs_a')
    fireEvent.change(screen.getByLabelText('Message Pulse'), { target: { value: 'for A' } })
    a.rendered.unmount()

    const b = composer('cs_b')
    expect((screen.getByLabelText('Message Pulse') as HTMLTextAreaElement).value).toBe('')
    fireEvent.change(screen.getByLabelText('Message Pulse'), { target: { value: 'for B' } })
    b.rendered.unmount()

    expect(loadDraft('cs_a')).toBe('for A')
    expect(loadDraft('cs_b')).toBe('for B')

    composer(undefined)
    fireEvent.change(screen.getByLabelText('Message Pulse'), { target: { value: 'nowhere' } })
    expect(window.localStorage.length).toBe(2)
  })
})
