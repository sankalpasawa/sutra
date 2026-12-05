import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { RulesEditor, packLineMatches, ruleMatches } from '../screens/library/RulesEditor'
import { PACKS_FIXTURE, RULES_FIXTURE } from '../test/fixtures/library'
import { routeFetch } from '../test/liveHarness'
import type { Harness } from '../test/liveHarness'

vi.mock('../api/config', async () => (await import('../test/liveHarness')).liveConfig())

/** The Rules tab's search hides rules and pack lines that do not match; a rule keeps its place in the whole list. */

let h: Harness | null = null
afterEach(() => {
  h?.restore()
  h = null
})

const TABLE = { 'GET /api/departments/web/rules': RULES_FIXTURE, 'GET /api/packs': PACKS_FIXTURE }

const renderRules = (query?: string) =>
  render(
    <MemoryRouter>
      <RulesEditor deptId="web" query={query} />
    </MemoryRouter>,
  )

const ruleTexts = (): string[] => Array.from(document.querySelectorAll('.rl-text')).map((n) => n.textContent ?? '')
const packLines = (): string[] => Array.from(document.querySelectorAll('.rl-packlines li')).map((n) => n.textContent ?? '')

describe('Rules search', () => {
  it('without a search every rule and every line of the chosen pack shows', async () => {
    h = routeFetch(TABLE)
    renderRules()
    await screen.findByText('Standing rules')
    expect(ruleTexts()).toHaveLength(3)
    expect(packLines()).toHaveLength(2)
  })

  it('a search hides the rules and the pack lines that do not match', async () => {
    h = routeFetch(TABLE)
    renderRules('publish')
    await screen.findByText('Standing rules')
    expect(ruleTexts()).toEqual(['Never publish without a human review.'])
    expect(packLines()).toEqual([])
    expect(screen.getByText('3 of 20 rules')).toBeInTheDocument() // the count is the whole list's
  })

  it('finds a pack line by its text, its function and its tag, and a rule by its tag word', async () => {
    h = routeFetch(TABLE)
    const view = renderRules('transfer')
    await screen.findByText('Standing rules')
    expect(packLines()).toHaveLength(1)
    expect(packLines()[0]).toContain('Record every transfer')
    view.unmount()
    renderRules('ask me first')
    await screen.findByText('Standing rules')
    expect(ruleTexts()).toEqual(['Ask me before emailing a client.'])
  })

  it('says what was searched when nothing matches', async () => {
    h = routeFetch(TABLE)
    renderRules('zzz')
    await screen.findByText('No rules or pack lines match “zzz”.')
    expect(ruleTexts()).toEqual([])
  })

  it('Remove still removes the rule it names, not the one at its place in the filtered list', async () => {
    h = routeFetch({
      ...TABLE,
      'PUT /api/departments/web/rules': (init) => {
        const body = JSON.parse(String(init.body)) as { rules: { text: string }[] }
        return { ...RULES_FIXTURE, rules: body.rules, rev: 'rev2' }
      },
    })
    renderRules('human review')
    await screen.findByText('Never publish without a human review.')
    fireEvent.click(within(document.querySelector('.rl-list') as HTMLElement).getByRole('button', { name: 'Remove' }))
    await screen.findByText('Saved.')
    const put = h.calls().find((c) => c.method === 'PUT')
    expect((put?.body as { rules: { text: string }[] }).rules.map((r) => r.text)).toEqual([
      'Keep the brand voice: plain, warm, no hype.',
      'Ask me before emailing a client.',
    ])
  })

  it('the matchers are case-insensitive and need every word', () => {
    expect(ruleMatches({ tag: 'never', text: 'Pay an unknown account' }, 'NEVER pay')).toBe(true)
    expect(ruleMatches({ tag: 'never', text: 'Pay an unknown account' }, 'never email')).toBe(false)
    expect(packLineMatches({ function: 'audit', tag: 'always', text: 'Record it' }, 'audit always')).toBe(true)
  })
})
