import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { DEPARTMENTS, PACKS, teamRules } from '../test/fixtures/library'
import { mountLibrary, teardownLibrary, where } from '../test/libraryKit'

/** The Rules tab has its own search: it hides the standing rules and the picked pack's lines that do not match. */

afterEach(() => {
  vi.useRealTimers()
  teardownLibrary()
})

const RULES = [
  { tag: 'always', text: 'Keep the brand voice plain and warm.' },
  { tag: 'ask', text: 'Ask before emailing a client.' },
  { tag: 'never', text: 'Publish nothing without a review.' },
]
const table = (extra: Record<string, unknown> = {}) => ({
  'GET /api/departments': DEPARTMENTS,
  'GET /api/needs-you': [],
  'GET /api/packs': PACKS,
  'GET /api/departments/web/rules': teamRules(RULES, 'money-movement'),
  ...extra,
})
const ruleTexts = (): (string | null | undefined)[] => [...document.querySelectorAll('.rl-list .rl-text')].map((e) => e.textContent)
const lineTexts = (): (string | null | undefined)[] => [...document.querySelectorAll('.rl-packlines li')].map((e) => e.textContent)

async function typeSearch(text: string): Promise<void> {
  vi.useFakeTimers()
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search rules' }), { target: { value: text } })
  act(() => {
    vi.advanceTimersByTime(300)
  })
  vi.useRealTimers()
}

describe('Rules search', () => {
  it('shows every rule and the pack lines when there is no search', async () => {
    await mountLibrary('/library?tab=rules&team=web', table())
    await screen.findByText('Ask before emailing a client.')
    expect(ruleTexts()).toHaveLength(3)
    expect(lineTexts()).toHaveLength(1)
  })

  it('a word hides the rules that do not hold it, and the pack lines that do not', async () => {
    await mountLibrary('/library?tab=rules&team=web', table())
    await screen.findByText('Ask before emailing a client.')
    await typeSearch('client')
    await waitFor(() => expect(where()).toBe('/library?tab=rules&team=web&q=client'))
    await waitFor(() => expect(ruleTexts()).toEqual(['Ask before emailing a client.']))
    expect(lineTexts()).toEqual([])
  })

  it('a word of a pack line keeps that line and hides every rule', async () => {
    await mountLibrary('/library?tab=rules&team=web', table())
    await screen.findByText('Ask before emailing a client.')
    await typeSearch('transfer')
    await waitFor(() => expect(lineTexts()).toHaveLength(1))
    expect(ruleTexts()).toEqual([])
    expect(screen.queryByText(/No rules or pack lines match/)).toBeNull()
  })

  it('nothing matching says so with the exact copy', async () => {
    await mountLibrary('/library?tab=rules&team=web&q=zzz', table())
    expect(await screen.findByText('No rules or pack lines match “zzz”.')).toBeInTheDocument()
    expect(ruleTexts()).toEqual([])
  })

  it('Remove on a filtered row takes out THAT rule, not the one at its place in the filtered list', async () => {
    const { net } = await mountLibrary('/library?tab=rules&team=web&q=review', {
      ...table(),
      'PUT /api/departments/web/rules': teamRules(RULES.slice(0, 2), 'money-movement'),
    })
    await screen.findByText('Publish nothing without a review.')
    expect(ruleTexts()).toEqual(['Publish nothing without a review.'])
    fireEvent.click(within(document.querySelector('.rl-list') as HTMLElement).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(net.calls().some((c) => c.method === 'PUT')).toBe(true))
    expect(net.calls().find((c) => c.method === 'PUT')).toEqual({
      method: 'PUT',
      url: '/api/departments/web/rules',
      body: { rules: RULES.slice(0, 2), rev: 'rev-1' },
    })
  })
})
