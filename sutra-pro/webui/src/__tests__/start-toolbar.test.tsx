/** The Start composer's toolbar (START-LAYOUT): one wrapping `.tb` of equal `.ctl` controls, the output pick's hint on its own
 *  line. jsdom does no layout, so this proves the STRUCTURE the layout primitives (styles/layout.css) act on: the toolbar class,
 *  six direct `.ctl` children, the label inside `.lbl`, the hint a sibling of the controls and not inside one. The served
 *  app is mounted by exact URL (the harness throws on any other), and every call is a GET: nothing starts a run. */
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import { sessionWire } from '../test/fixtures/chatWire'

import { StartScreen } from '../screens/StartScreen'

let h: Harness

const TYPES = [
  { name: 'website', label: 'Website', form: 'site', pin: true },
  { name: 'report', label: 'Report', form: 'doc', pin: true },
]

/** Exactly the URLs the Start screen calls today (the brief's six, plus the first-run welcome read <Welcome> makes and the project last picked, S02-LAST). */
const table = {
  'GET /api/engine/settings': { output_types: TYPES, effective: { output: 'auto', usd_budget: 20 } },
  'GET /api/chats/cs_org': sessionWire({ id: 'cs_org' }),
  'GET /api/chats/cs_org/messages?after=0&limit=200': { messages: [], next_after: 0 },
  'GET /api/sections': { version: 1, sections: [] },
  'GET /api/departments': [],
  'GET /api/needs-you': [],
  'GET /api/decided?limit=20': { total: 0, rows: [] },
  'GET /api/ops/welcome': { seen: true, facts: null },
  'GET /api/teams/last': { dept: '' },
}

async function mount(): Promise<HTMLElement> {
  h = routeFetch(table)
  const { container } = render(
    <MemoryRouter>
      <StartScreen />
    </MemoryRouter>,
  )
  // the output pick has read its types and the budget pill has read its default: the toolbar is complete
  await screen.findByRole('option', { name: 'Website' })
  await screen.findByRole('button', { name: /budget, default, API price/ })
  return container
}

afterEach(() => {
  h?.restore()
  // the stub rejects a URL that is not in its table, and app code may swallow that: assert none was asked for.
  expect(h?.unmatched() ?? []).toEqual([])
})

describe('the Start composer toolbar', () => {
  it('is one .tb holding exactly six .ctl controls, each a direct child or the pill inside its one wrapper', async () => {
    const root = await mount()
    const tools = root.querySelector('.composer-tools') as HTMLElement
    expect(tools.classList.contains('tb')).toBe(true)

    const attach = screen.getByRole('button', { name: /Add files/ })
    const output = screen.getByRole('combobox').closest('.outpick') as HTMLElement
    const budget = screen.getByRole('button', { name: /budget, default, API price/ })
    const decide = await screen.findByRole('switch', { name: 'Decide for me' })
    const scope = screen.getByRole('button', { name: /All projects/ })
    const send = screen.getByRole('button', { name: 'Start' })
    const six = [attach, output, budget, decide, scope, send]
    // every one of the six is a control, and nothing else in the toolbar is
    for (const el of six) expect(el.classList.contains('ctl'), el.outerHTML.slice(0, 80)).toBe(true)
    expect(Array.from(tools.querySelectorAll('.ctl'))).toEqual(six)
    // each takes part in the toolbar's own flex row: a direct child, or the one pill inside a direct-child wrapper (.bchip, .scope-wrap)
    for (const el of six) expect(el.parentElement === tools || el.parentElement?.parentElement === tools).toBe(true)

    // send is the square primary action that stays at the right end of the last row
    expect(send.classList.contains('ctl-icon')).toBe(true)
    expect(send.classList.contains('tb-end')).toBe(true)
    expect(send.parentElement).toBe(tools)
  })

  it('draws the output pick as ONE control: its label in .lbl, the hint a sibling line and not inside it', async () => {
    const root = await mount()
    const tools = root.querySelector('.composer-tools') as HTMLElement
    const select = screen.getByRole('combobox')
    const control = select.closest('.outpick') as HTMLElement
    expect(control.classList.contains('ctl')).toBe(true)
    expect(control.parentElement).toBe(tools)
    const label = screen.getByText('What should we make?')
    expect(label.classList.contains('lbl')).toBe(true)
    expect(control.contains(label)).toBe(true)

    const note = document.getElementById('outpick-note') as HTMLElement
    expect(note.getAttribute('role')).toBe('status')
    expect(note.parentElement).toBe(tools)
    expect(note.classList.contains('tb-note')).toBe(true)
    expect(control.contains(note)).toBe(false)
    expect(select.getAttribute('aria-describedby')).toBe('outpick-note')
  })
})
