/** The three Starts (S05-VARIANT, S06-ASHA, S06-HEAD): Combined (today), Calm (the heading, the box, the budget and one line when questions wait; no
 *  chat card) and Asha (Asha above the heading, the deck's words, no name guessed). The choice is the viewer's own: Settings > Appearance writes
 *  it to this browser's storage and the page follows. Every request is a read from an exact table. */
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { StartScreen } from '../screens/StartScreen'
import { AppearanceGroup } from '../screens/settings/AppearanceGroup'
import { ASHA_GREETING, ASHA_PLACEHOLDER } from '../screens/start/AshaGreeter'
import { START_STYLE_KEY, getStartStyle, setStartStyle } from '../lib/startPrefs'
import { installMemoryStorage } from '../test/memoryStorage'
import { routeFetch } from '../test/liveHarness'
import type { Harness, RouteTable } from '../test/liveHarness'
import { startReads } from '../test/startKit'

const NEEDS = [
  {
    message_id: 5,
    session_id: 'cs_dept_ops',
    kind: 'question',
    dept_id: 'ops',
    dept_name: 'Operations',
    text: 'Keep going?\nOption 1: Yes\nOption 2: No',
    options: ['Yes', 'No'],
    asked_at: '2026-12-04T09:00:00Z',
    waiting_s: 60,
    stale: false,
  },
]
const DECIDED = {
  total: 1,
  rows: [{ seq: 4, at: '2026-12-05T10:12:00Z', project_id: 'prj_0123456789ab', node_id: 'n', action: 'gate.decided', decision: 'allow', reason: 'decided_by rule:decide_for_me: tier: Read-only access', project_title: 'Cafe' }],
}

let net: Harness
let storage: ReturnType<typeof installMemoryStorage>
beforeEach(() => {
  storage = installMemoryStorage()
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})
afterEach(() => {
  const stray = net?.unmatched() ?? []
  net?.restore()
  storage.restore()
  expect(stray).toEqual([])
})

async function mount(style: string | null, over: RouteTable = {}) {
  if (style) storage.store.setItem(START_STYLE_KEY, style)
  net = routeFetch(startReads({ 'GET /api/needs-you': NEEDS, 'GET /api/decided?limit=20': DECIDED, ...over }))
  const view = render(
    <MemoryRouter>
      <StartScreen />
    </MemoryRouter>,
  )
  await screen.findByRole('textbox', { name: /describe what to make/i })
  return view
}
const heading = (): string => document.querySelector('.start-heading')?.textContent ?? ''
const composer = (): HTMLElement => document.querySelector('.composer-tools') as HTMLElement

describe('the Start style (pure store)', () => {
  it('is Combined until one is chosen, remembers Calm and Asha, and Combined clears the key', () => {
    expect(getStartStyle()).toBe('combined')
    setStartStyle('calm')
    expect(getStartStyle()).toBe('calm')
    expect(storage.store.getItem(START_STYLE_KEY)).toBe('calm')
    setStartStyle('asha')
    expect(getStartStyle()).toBe('asha')
    setStartStyle('combined')
    expect(storage.store.getItem(START_STYLE_KEY)).toBeNull()
  })

  it('reads an unknown stored value as Combined, and still works when storage throws', () => {
    storage.store.setItem(START_STYLE_KEY, 'neon')
    expect(getStartStyle()).toBe('combined')
    const real = window.localStorage
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: () => {
          throw new Error('blocked')
        },
        setItem: () => {
          throw new Error('blocked')
        },
        removeItem: () => {
          throw new Error('blocked')
        },
      },
    })
    try {
      expect(getStartStyle()).toBe('combined')
      setStartStyle('calm') // held for this page: the choice still shows
      expect(getStartStyle()).toBe('calm')
    } finally {
      Object.defineProperty(window, 'localStorage', { configurable: true, value: real })
      setStartStyle('combined')
    }
  })
})

describe('Start, Combined (the default)', () => {
  it('is today: every control, the questions, the decided list and the company chat', async () => {
    await mount(null)
    expect(heading()).toBe('What should we make next?')
    expect(document.querySelector('.start-asha')).toBeNull()
    expect(screen.getByRole('textbox', { name: /describe what to make/i })).toHaveAttribute('placeholder', 'Describe what you want: a café website, an inbox agent, a hiring report…')
    expect(within(composer()).getByRole('combobox')).toBeInTheDocument() // the output pick
    expect(within(composer()).getByRole('button', { name: /All projects/ })).toBeInTheDocument() // the scope chip
    expect(await screen.findByRole('button', { name: '1 question waits for you' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Sutra decided 1 thing for you' })).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: /chat with company/i })).toBeInTheDocument()
  })
})

describe('Start, Calm', () => {
  // mutation: make StartScreen's `calm` always false -> the chat card and every control are back and this goes red
  it('is the heading, the box, the budget and one line: no chat card, no output pick, no scope chip, no Decide for me, no list', async () => {
    await mount('calm')
    expect(heading()).toBe('What should we make next?')
    expect(screen.queryByRole('complementary', { name: /chat with company/i })).toBeNull()
    expect(within(composer()).queryByRole('combobox')).toBeNull()
    expect(within(composer()).queryByRole('button', { name: /All projects/ })).toBeNull()
    expect(screen.queryByRole('switch', { name: 'Decide for me' })).toBeNull()
    expect(within(composer()).getByRole('button', { name: /budget, default, API price/ })).toBeInTheDocument()
    expect(within(composer()).getByRole('button', { name: 'Start' })).toBeInTheDocument()
    expect(within(composer()).getByRole('button', { name: /Add files/ })).toBeInTheDocument()
    // nothing of the tray or the decided list
    expect(screen.queryByRole('button', { name: /wait for you|waits for you/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Sutra decided/ })).toBeNull()
  })

  // mutation: make the `line` variant draw the tray (variant ignored) -> a Disclosure shows instead of the link and this goes red
  it('says "N questions wait" in one line that links to Attention', async () => {
    await mount('calm')
    const line = await screen.findByRole('link', { name: '1 question waits' })
    expect(line.getAttribute('href')).toBe('/attention')
    expect(screen.queryByText(/Keep going\?/)).toBeNull() // the question itself is in Attention, not here
  })

  it('draws no line when nothing waits', async () => {
    await mount('calm', { 'GET /api/needs-you': [] })
    expect(screen.queryByRole('link', { name: /wait/ })).toBeNull()
  })

  it('sends no request the Combined page would not (no chat, no output list, no settings of the decide switch)', async () => {
    await mount('calm')
    const urls = [...new Set(net.calls().map((c) => `${c.method} ${c.url}`))]
    expect(urls.some((u) => u.includes('/api/chats/cs_org'))).toBe(false)
    expect(urls.some((u) => u.includes('/api/decided'))).toBe(false)
  })
})

describe('Start, Asha', () => {
  // mutation: draw AshaGreeter for every style -> Combined shows her too and the Combined test above goes red; make it never draw -> this goes red
  it('puts Asha above the heading: her name and role, and a greeting with no name in it', async () => {
    await mount('asha')
    const card = document.querySelector('.start-asha') as HTMLElement
    expect(card).not.toBeNull()
    expect(within(card).getByText('Asha')).toBeInTheDocument()
    expect(within(card).getByText('Your client lead')).toBeInTheDocument()
    expect(card.textContent).toContain(ASHA_GREETING)
    expect(ASHA_GREETING).toBe('Hi there.')
    // she comes before the heading and the composer
    expect(card.compareDocumentPosition(document.querySelector('.start-heading') as Element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  // mutation: ProjectPicker headline 'build' falls back to the 'make' wording -> the heading is the Combined one and this goes red
  it('words the heading and the box as deck 06 does', async () => {
    await mount('asha')
    expect(heading()).toBe('What are we building today?')
    expect(screen.getByRole('textbox', { name: /describe what to make/i })).toHaveAttribute('placeholder', ASHA_PLACEHOLDER)
    expect(ASHA_PLACEHOLDER).toBe('Tell me what you want, in your own words. I will ask if anything is unclear.')
  })

  it('names the picked project as an underlined picker inside the sentence', async () => {
    await mount('asha', {
      'GET /api/departments': [{ id: 'landing', name: 'Landing page', node_status: 'idle' }],
      'PUT /api/teams/last': { dept: 'landing' },
      'GET /api/engine/settings?dept=landing': startReads()['GET /api/engine/settings'],
    })
    fireEvent.click(await screen.findByRole('button', { name: /pick a project/i }))
    fireEvent.click(within(screen.getByRole('menu', { name: /where this goes/i })).getByRole('menuitemradio', { name: 'Landing page' }))
    const name = await screen.findByRole('button', { name: 'Landing page' })
    expect(name.className).toBe('pp-name')
    expect(heading()).toBe('What are we building in Landing page today?')
  })

  it('keeps everything Combined has: the controls, the tray and the chat', async () => {
    await mount('asha')
    expect(within(composer()).getByRole('combobox')).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: '1 question waits for you' })).toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: /chat with company/i })).toBeInTheDocument()
  })
})

describe('Settings > Appearance > Start screen', () => {
  // mutation: make the buttons call setStartStyle with the wrong key -> the stored style differs and this goes red
  it('writes the choice to this browser, shows which is on, and the Start page follows at once', async () => {
    net = routeFetch(startReads({ 'GET /api/appearance': { avatars: 'classic' }, 'GET /api/needs-you': [], 'GET /api/decided?limit=20': { total: 0, rows: [] } }))
    render(
      <MemoryRouter>
        <AppearanceGroup />
        <StartScreen />
      </MemoryRouter>,
    )
    await screen.findByRole('textbox', { name: /describe what to make/i })
    const group = screen.getByRole('group', { name: 'Start screen' })
    expect(within(group).getByRole('button', { name: 'Combined' })).toHaveAttribute('aria-pressed', 'true')
    expect(heading()).toBe('What should we make next?')

    fireEvent.click(within(group).getByRole('button', { name: 'Asha' }))
    expect(storage.store.getItem(START_STYLE_KEY)).toBe('asha')
    expect(within(group).getByRole('button', { name: 'Asha' })).toHaveAttribute('aria-pressed', 'true')
    expect(heading()).toBe('What are we building today?')

    fireEvent.click(within(group).getByRole('button', { name: 'Calm' }))
    expect(storage.store.getItem(START_STYLE_KEY)).toBe('calm')
    expect(screen.queryByRole('complementary', { name: /chat with company/i })).toBeNull()

    act(() => setStartStyle('combined'))
    expect(storage.store.getItem(START_STYLE_KEY)).toBeNull()
    expect(within(group).getByRole('button', { name: 'Combined' })).toHaveAttribute('aria-pressed', 'true')
  })
})
