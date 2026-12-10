/** The status dot means what the concept deck's dots mean (screens 02 to 09): amber asks, green is done, a spinning ring is being made,
 *  a hollow ring has not started. ONE component draws it for the sidebar, the Agent Org cards and list, and the team page; a team's
 *  tone comes from `teamTone` only. Colours and the spin are CSS, so those are read from the stylesheet. */
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { DOT_LEGEND, StatusDot } from '../components/shell/StatusDot'
import { TeamCards } from '../components/org/TeamCards'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'
import shellCss from '../styles/shell.css?raw'

const css = shellCss.replace(/\/\*[\s\S]*?\*\//g, '')
/** The declarations of the first rule whose selector is exactly `selector`, outside any @media. */
const rule = (selector: string): string => {
  const flat = css.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '')
  const m = new RegExp(`(?:^|\\})\\s*${selector.replace(/[.\\[\]()]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(flat)
  return m?.[1] ?? ''
}

describe('StatusDot: one dot, five meanings', () => {
  it.each([
    ['needs', 'dot needs', 'Needs your answer'],
    ['making', 'dot making', 'Being made'],
    ['done', 'dot done', 'Done'],
    ['idle', 'dot idle', 'Not started yet'],
    ['problem', 'dot problem', 'Something broke'],
  ] as const)('the %s tone is "%s" and says "%s" to a screen reader', (tone, cls, words) => {
    render(<StatusDot tone={tone} />)
    const dot = screen.getByRole('img')
    expect(dot.className).toBe(cls)
    expect(dot).toHaveAttribute('aria-label', words)
  })

  it('a tooltip says what the dot means, and the legend names all five', () => {
    render(<StatusDot tone="making" />)
    const title = screen.getByRole('img').getAttribute('title') ?? ''
    expect(title).toBe(`Being made. ${DOT_LEGEND}`)
    for (const word of ['Amber', 'Green', 'Spinning ring', 'Hollow ring', 'Red']) expect(DOT_LEGEND).toContain(word)
  })

  it('draws the words it is given, and a plan is the same dot (running is being made, attention asks)', () => {
    const { rerender } = render(<StatusDot tone="idle" word="Resting" />)
    expect(screen.getByRole('img')).toHaveAttribute('aria-label', 'Resting')
    rerender(<StatusDot status="running" />)
    expect(screen.getByRole('img').className).toBe('dot making')
    rerender(<StatusDot status="attention" />)
    expect(screen.getByRole('img').className).toBe('dot needs')
    rerender(<StatusDot status="idle" />)
    expect(screen.getByRole('img').className).toBe('dot idle')
  })

  it('a decorative dot (the words beside it say the state) is hidden from a screen reader and has no tooltip', () => {
    const { container } = render(<StatusDot tone="needs" small decorative />)
    const dot = container.querySelector('.dot') as HTMLElement
    expect(dot.className).toBe('dot needs small')
    expect(dot).toHaveAttribute('aria-hidden', 'true')
    expect(dot).not.toHaveAttribute('title')
    expect(screen.queryByRole('img')).toBeNull()
  })
})

describe('the dot looks like the deck', () => {
  it('amber asks, green is done: solid fills from the status tokens', () => {
    expect(rule('.dot.needs')).toContain('background: var(--dot-warn)')
    expect(rule('.dot.done')).toContain('background: var(--dot-ok)')
  })

  it('a hollow ring has not started: no fill, a grey border', () => {
    const idle = rule('.dot.idle')
    expect(idle).toContain('background: transparent')
    expect(idle).toMatch(/border: [\d.]+px solid var\(--dot-idle\)/)
  })

  it('a ring that spins is being made, and it spins only for a person who has not asked for reduced motion', () => {
    expect(rule('.dot.making')).toContain('background: transparent')
    expect(rule('.dot.making')).toContain('border-right-color: transparent') // the gap that makes it a spinner
    expect(rule('.dot.making')).not.toContain('animation')
    const motion = /@media \(prefers-reduced-motion: no-preference\) \{\s*\.dot\.making:not\(\.still\) \{([^}]*)\}/.exec(css)
    expect(motion?.[1]).toContain('animation: dot-spin')
    expect(css).toMatch(/@keyframes dot-spin \{[^}]*to \{[^}]*rotate\(360deg\)/)
    // reduced motion: a still, whole ring (the gap closed), blue and thick where idle is grey and thin
    const still = /@media \(prefers-reduced-motion: reduce\) \{\s*\.dot\.making \{([^}]*)\}/.exec(css)
    expect(still?.[1]).toContain('border-right-color: var(--blue)')
  })

  it('a team being made that has nothing active (D621, Waiting) has the still, whole ring and never the spin, whatever the person asked for', () => {
    expect(rule('.dot.making.still')).toContain('border-right-color: var(--blue)')
    expect(rule('.dot.making.still')).not.toContain('animation')
    // the spin rule leaves it out: a `still` dot is not matched by the animated selector
    expect(css).not.toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.dot\.making \{/)
  })

  it('draws no colour of its own: every fill is a token', () => {
    const all = [rule('.dot'), rule('.dot.needs'), rule('.dot.done'), rule('.dot.problem'), rule('.dot.idle'), rule('.dot.making')].join('\n')
    expect(all).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(/)
  })
})

describe('the Agent Org cards draw the same dot', () => {
  let net: Harness
  afterEach(() => {
    const stray = net.unmatched()
    net.restore()
    expect(stray).toEqual([])
  })

  it('a team that asks has the amber dot beside "Needs your answer", and its function agents have the small dots', async () => {
    net = routeFetch({
      'GET /api/departments': [
        {
          id: 'web-design',
          name: 'sutra-pulse',
          purpose: 'Makes a site',
          node_status: 'idle',
          live_task_id: null,
          last_status: null,
          session_id: null,
          functions: [{ fn: 'identity', status: 'running' }],
        },
      ],
      'GET /api/needs-you': [{ id: 'm1', kind: 'question', dept_id: 'web-design', dept: 'web-design', text: 'Which?', session_id: 'cs_dept_web-design' }],
    })
    render(
      <MemoryRouter>
        <TeamCards />
      </MemoryRouter>,
    )
    const card = await screen.findByRole('link', { name: /sutra-pulse, Needs your answer/ })
    const state = card.querySelector('.orgstate') as HTMLElement
    expect(state.querySelector('.dot.needs')).not.toBeNull()
    expect(state).toHaveTextContent('Needs your answer')
    const chips = within(card).getAllByText(/./, { selector: '.orgagent' })
    expect(chips.length).toBeGreaterThan(0)
    expect(card.querySelector('.orgagent .dot.small.making')).not.toBeNull()
    expect(card.querySelector('.oc-dot')).toBeNull() // the old second dot is gone
  })
})
