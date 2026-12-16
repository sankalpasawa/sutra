import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { DEPARTMENTS, PACKS, libraryPage, teamRules, wireSkill } from '../test/fixtures/library'
import { mountLibrary, teardownLibrary, where } from '../test/libraryKit'

/** The Skills tab lists a skill only when the server proved an agent wrote it. Today the server lists none. */

afterEach(teardownLibrary)

const S = 'GET /api/vault/library?kind=skill&offset=0&limit=12'

describe('Skills tab', () => {
  it('shows the exact empty state when the server lists no skill, and no skill card', async () => {
    await mountLibrary('/library?tab=skills', { [S]: libraryPage('skill', [], 0, 0, 12) })
    expect(await screen.findByText('No skills yet.')).toBeInTheDocument()
    expect(screen.getByText('A skill appears here when a run writes one for its builders, or takes one from a source you listed.')).toBeInTheDocument()
    expect(screen.getByText('Workflow skills are on by default: the next run whose parts need know-how makes the first skills here.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open the engine settings' })).toHaveAttribute('href', '/settings?group=engine')
    expect(document.querySelectorAll('.card')).toHaveLength(0)
    expect(screen.queryByText('Money movement')).toBeNull()
    expect(screen.queryByText('Product build')).toBeNull()
  })

  it('the Rules shortcut switches to the Rules tab', async () => {
    await mountLibrary('/library?tab=skills&team=web', {
      [S]: libraryPage('skill', [], 0, 0, 12),
      'GET /api/departments': DEPARTMENTS,
      'GET /api/needs-you': [],
      'GET /api/packs': PACKS,
      'GET /api/departments/web/rules': teamRules([]),
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Practice packs you can pick for a team are under Rules' }))
    expect(screen.getByRole('tab', { name: 'Rules' })).toHaveAttribute('aria-selected', 'true')
    expect(where()).toBe('/library?tab=rules&team=web')
    await screen.findByText('Standing rules')
  })

  it('a skill card says how often the server counted it reused and when it is new today, and never "not reused yet": no run records which skill it used (LIB-10)', async () => {
    const now = Math.floor(Date.now() / 1000)
    await mountLibrary('/library?tab=skills', {
      [S]: libraryPage('skill', [wireSkill(1, 2, { reused: 4, mtime: now - 5 * 86400 }), wireSkill(2, 2, { reused: 0, mtime: now - 60 }), wireSkill(3, 2, { reused: 0, mtime: now - 9 * 86400 })], 3, 0, 12, { agent: 3 }),
    })
    await screen.findByText('Skill 1')
    const foot = (title: string): string => (screen.getByText(title).closest('.card') as HTMLElement).querySelector('.foot-row .reuse')?.textContent ?? ''
    expect([foot('Skill 1'), foot('Skill 2'), foot('Skill 3')]).toEqual(['reused 4×', 'new today', ''])
    expect((screen.getByText('Skill 3').closest('.card') as HTMLElement).querySelector('.reuse')).toBeNull()
  })

  it('a skill with 14 rules shows 4 and "+10 more rules", which opens the rest', async () => {
    await mountLibrary('/library?tab=skills', { [S]: libraryPage('skill', [wireSkill(1, 14)], 1, 0, 12, { agent: 1 }) })
    await screen.findByText('Skill 1')
    const card = screen.getByText('Skill 1').closest('.card') as HTMLElement
    expect(card.querySelectorAll(':scope > .rules > .rule')).toHaveLength(4)
    const more = within(card).getByRole('button', { name: '+10 more rules' })
    expect(more).toHaveAttribute('aria-expanded', 'false')
    expect(within(card).queryByText(/Rule number 5\b/)).toBeNull()
    fireEvent.click(more)
    expect(within(card).getByText(/Rule number 5\b/)).toBeInTheDocument()
    expect(within(card).getByText(/Rule number 12\b/)).toBeInTheDocument()
    expect(within(card).getByText('2 more not listed here.')).toBeInTheDocument()
    expect(within(card).getByText('audit, identity')).toBeInTheDocument()
  })

  it('the pill names the function; three or more are named two and then counted; no function is "Skill"; the card carries its version only when the server sent one', async () => {
    await mountLibrary('/library?tab=skills', {
      [S]: libraryPage(
        'skill',
        [
          wireSkill(1, 1, { functions: ['payments'], version: 2 }),
          wireSkill(2, 1, { functions: ['audit', 'identity', 'payments', 'design'] }),
          wireSkill(3, 1, { functions: [] }),
        ],
        3,
        0,
        12,
      ),
    })
    await screen.findByText('Skill 1')
    const card = (n: number): HTMLElement => screen.getByText(`Skill ${n}`).closest('.card') as HTMLElement
    expect(card(1).querySelector('.pill')?.textContent).toBe('payments')
    expect(card(1).querySelector('.ver')?.textContent).toBe('v2')
    expect(card(2).querySelector('.pill')?.textContent).toBe('audit, identity +2')
    expect(card(2).querySelector('.pill')).toHaveAttribute('title', 'audit, identity, payments, design')
    expect(card(2).querySelector('.ver')).toBeNull()
    expect(card(3).querySelector('.pill')?.textContent).toBe('Skill')
  })

  it('has a closed "How the library works" explainer with the skills’ own steps, in the order a run follows (round 3 F6)', async () => {
    await mountLibrary('/library?tab=skills', { [S]: libraryPage('skill', [], 0, 0, 12) })
    const head = await screen.findByRole('button', { name: 'How the library works' })
    expect(head).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Create')).toBeNull()
    fireEvent.click(head)
    const panel = screen.getByRole('region', { name: 'How the library works' })
    expect(panel.querySelectorAll('.lib-step')).toHaveLength(3)
    expect([...panel.querySelectorAll('.lib-how-text b')].map((b) => b.textContent)).toEqual(['Reuse', 'Find', 'Write'])
    expect(panel.textContent).toContain('A text close to an existing skill becomes that skill’s next version.')
    expect(panel.textContent).not.toContain('generic base')
    expect([...panel.querySelectorAll('.lib-how-tag')].map((p) => p.textContent)).toEqual([
      'A skill is what a builder reads before it works. A part’s “Runs on” row names the skills its builder read.',
      'A new skill is on trial until it does better than a build without it. You start that test, because it spends model calls.',
    ])
  })

  it('a skill with 4 rules has no "more" row; the maker is the run, and the rule words are the three tags', async () => {
    await mountLibrary('/library?tab=skills', { [S]: libraryPage('skill', [wireSkill(2, 4)], 1, 0, 12) })
    await screen.findByText('Skill 2')
    const card = screen.getByText('Skill 2').closest('.card') as HTMLElement
    expect(within(card).queryByRole('button')).toBeNull()
    expect([...card.querySelectorAll('.rule-tag')].map((t) => t.textContent)).toEqual(['always', 'ask', 'never', 'always'])
    expect(within(card).getByText('Run j2-2026-skill-2')).toBeInTheDocument()
  })

  it('never shows a skill the server did not mark as made by an agent', async () => {
    await mountLibrary('/library?tab=skills', {
      [S]: libraryPage('skill', [wireSkill(3, 2, { origin: 'base' }), wireSkill(4, 2, { origin: undefined })], 2, 0, 12),
    })
    await waitFor(() => expect(screen.queryByText('Loading skills…')).toBeNull())
    expect(document.querySelectorAll('.card')).toHaveLength(0)
    expect(screen.queryByText('Skill 3')).toBeNull()
    expect(screen.queryByText('Skill 4')).toBeNull()
  })

  it('searches skills with the skill URL, 12 a page, and says when nothing matches', async () => {
    const { net } = await mountLibrary('/library?tab=skills&q=audit', {
      'GET /api/vault/library?kind=skill&q=audit&offset=0&limit=12': libraryPage('skill', [], 0, 0, 12),
    })
    expect(await screen.findByText('No skills match “audit”. Try a shorter word, or clear the search.')).toBeInTheDocument()
    expect(net.calls()).toEqual([{ method: 'GET', url: '/api/vault/library?kind=skill&q=audit&offset=0&limit=12' }])
  })

  it('pages 12 a page', async () => {
    const rows = Array.from({ length: 12 }, (_, i) => wireSkill(i + 1, 1))
    const { net } = await mountLibrary('/library?tab=skills', {
      [S]: libraryPage('skill', rows, 30, 0, 12),
      'GET /api/vault/library?kind=skill&offset=12&limit=12': libraryPage('skill', [wireSkill(13, 1)], 30, 12, 12),
    })
    await screen.findByText('Skill 1')
    expect(screen.getByText('1–12 of 30')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }))
    await screen.findByText('Skill 13')
    expect(screen.getByText('13–24 of 30')).toBeInTheDocument()
    expect(net.calls().at(-1)?.url).toBe('/api/vault/library?kind=skill&offset=12&limit=12')
  })
})

describe('Skills tab: the card is the shared primitive', () => {
  it('draws each skill as a `.card` in the grid, its footer as the `.card-foot` that closes it, and no `.lib-card`', async () => {
    await mountLibrary('/library?tab=skills', { [S]: libraryPage('skill', [wireSkill(1, 2), wireSkill(2, 2)], 2, 0, 12, { agent: 2 }) })
    await screen.findByText('Skill 1')
    const drawn = [...document.querySelectorAll('.grid-skl > .card')]
    expect(drawn).toHaveLength(2)
    for (const card of drawn) {
      expect(card.tagName).toBe('ARTICLE')
      expect(card.className).toBe('card')
      expect(card.lastElementChild).toHaveClass('foot-row', 'card-foot')
    }
    expect(document.querySelector('.lib-card')).toBeNull()
  })
})

describe('Skills tab: a workflow skill is shown with where it stands and its record (D679)', () => {
  const WHEN = 'How to read every page of a paged web service. Use when a builder lists more items than one reply holds.'
  const trial = (n: number, over: Record<string, unknown> = {}): Record<string, unknown> =>
    wireSkill(n, 0, { title: `skill-${n}`, functions: [], version: 1, description: WHEN, status: 'provisional', used: 0, passed: 0, ready: false, from: 'written', ...over })
  const cardOf = (title: string): HTMLElement => screen.getByText(title).closest('.card') as HTMLElement

  it('a skill on trial says so, says when to use it, and that no build has used it yet; it lists no rules', async () => {
    await mountLibrary('/library?tab=skills', { [S]: libraryPage('skill', [trial(1)], 1, 0, 12, { agent: 1 }) })
    const card = cardOf((await screen.findByText('skill-1')).textContent ?? '')
    expect(within(card).getByText('On trial')).toHaveClass('pill', 'pill-amber')
    expect(card.querySelector('.ver')?.textContent).toBe('v1')
    expect(within(card).getByText(WHEN)).toBeInTheDocument()
    expect(within(card).getByText('Not used in a build yet')).toBeInTheDocument()
    expect(within(card).getByText('Written by a run’s planner for a need')).toBeInTheDocument()
    expect(within(card).getByText('On trial until it does better than a build without it.')).toBeInTheDocument()
    expect(within(card).queryByText('No rules are listed on this skill.')).toBeNull()
    expect(within(card).queryByText(/Ready for its test/)).toBeNull()
    expect(card.querySelector('code')).toBeNull()
    expect(card.querySelector('.foot-row')?.textContent).toContain('j2-2026-skill-1')
    expect(within(card).getByRole('link', { name: 'skill-1' })).toHaveAttribute('href', '/vault?note=library%2Fskills%2Fskill-1.md')
    expect(within(card).getByRole('link', { name: 'Read the skill' })).toHaveAttribute('href', '/vault?note=library%2Fskills%2Fskill-1.md')
  })

  it('a proven skill says so with its record, and where its text came from', async () => {
    await mountLibrary('/library?tab=skills', {
      [S]: libraryPage(
        'skill',
        [
          trial(1, { status: 'proven', used: 3, passed: 2, from: 'internet', from_source: 'team-skills', ready: true, made_by: { run: 'j2-2026-skill-1', workflow: 'W-3' } }),
          trial(2, { used: 1, passed: 1, from: 'rewrite' }),
          trial(3, { from: 'internet' }),
          trial(4, { from: 'written', need: 'how the service pages its lists', made_by: { run: 'j2-2026-skill-4', workflow: 'W-2' } }),
        ],
        4,
        0,
        12,
        { agent: 4 },
      ),
    })
    await screen.findByText('skill-1')
    const proven = cardOf('skill-1')
    expect(within(proven).getByText('Proven')).toHaveClass('pill', 'pill-passed')
    expect(within(proven).getByText('3 builds used it. 2 passed their checks.')).toBeInTheDocument()
    expect(within(proven).getByText('It did better than a build without it')).toBeInTheDocument()
    expect(within(proven).getByText('Taken from a listed source: team-skills')).toBeInTheDocument()
    expect(within(proven).queryByText(/Ready for its test|On trial until/)).toBeNull()
    expect(proven.querySelector('.foot-row .by')?.textContent).toBe('W-3 of run j2-2026-skill-1')
    expect(within(cardOf('skill-2')).getByText('1 build used it. It passed its checks.')).toBeInTheDocument()
    expect(within(cardOf('skill-2')).getByText('Corrected from a builder’s notes')).toBeInTheDocument()
    expect(within(cardOf('skill-2')).queryByText('It did better than a build without it')).toBeNull()
    expect(within(cardOf('skill-3')).getByText('Taken from a listed source')).toBeInTheDocument()
    expect(within(cardOf('skill-4')).getByText('Written by a run’s planner for this need: how the service pages its lists')).toBeInTheDocument()
  })

  it('a skill on trial that was used enough says it is ready for its test, what the test is, that it spends, and the command the server sent for this computer', async () => {
    const command = 'python -m sutra_app.engine.wf_skills_promote skill-1 --data-dir ~/.sutra-pro-beta'
    await mountLibrary('/library?tab=skills', {
      [S]: libraryPage('skill', [trial(1, { used: 2, passed: 1, ready: true, test_command: command }), trial(2, { used: 2, passed: 1, ready: true })], 2, 0, 12, { agent: 2 }),
    })
    await screen.findByText('skill-1')
    const card = cardOf('skill-1')
    const head = within(card).getByRole('button', { name: 'Start its test' })
    expect(head).toHaveAttribute('aria-expanded', 'false')
    expect(card.querySelector('code')).toBeNull()
    fireEvent.click(head)
    expect(within(card).getByText(/It tests version 1: one build with it, one without, on the folder of an earlier build\. It stays only if it does better\. The test spends model calls, so you start it: run the command in a terminal\. If the skill or that build changes first, the command stops before it spends anything\./)).toBeInTheDocument()
    const copy = within(card).getByRole('button', { name: /Copy the command/ })
    expect(copy.compareDocumentPosition(card.querySelector('code') as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(card.querySelector('code')?.textContent).toBe(command)
    expect(within(card).getByRole('button', { name: /Copy the command/ })).toBeInTheDocument()
    fireEvent.click(within(cardOf('skill-2')).getByRole('button', { name: 'Start its test' }))
    expect(cardOf('skill-2').querySelector('code')?.textContent).toBe("python -m sutra_app.engine.wf_skills_promote skill-2 --data-dir <the app's data folder>")
  })

  it('a dropped skill says so and why, and is never called ready to test', async () => {
    await mountLibrary('/library?tab=skills', {
      [S]: libraryPage('skill', [trial(1, { status: 'dropped', used: 3, passed: 0, ready: true, why: 'it failed 3 uses and passed none' }), trial(2, { status: 'dropped' })], 2, 0, 12, { agent: 2 }),
    })
    await screen.findByText('skill-1')
    expect(within(cardOf('skill-1')).getByText('Dropped')).toHaveClass('pill', 'pill-neutral')
    expect(within(cardOf('skill-1')).getByText('No builder gets it any more: it failed 3 uses and passed none.')).toBeInTheDocument()
    expect(within(cardOf('skill-1')).queryByText(/Ready for its test|On trial until/)).toBeNull()
    expect(cardOf('skill-1').querySelector('code')).toBeNull()
    expect(within(cardOf('skill-2')).getByText('No builder gets it any more.')).toBeInTheDocument()
  })

  it('never shows more passes than uses, and a status it does not know is no trial: the skill is drawn as a skill of rules', async () => {
    await mountLibrary('/library?tab=skills', {
      [S]: libraryPage('skill', [trial(1, { used: 2, passed: 9 }), trial(2, { status: 'retired' }), trial(3, { status: undefined })], 3, 0, 12, { agent: 3 }),
    })
    await screen.findByText('skill-1')
    expect(within(cardOf('skill-1')).getByText('2 builds used it. All passed their checks.')).toBeInTheDocument()
    for (const name of ['skill-2', 'skill-3']) {
      expect(within(cardOf(name)).getByText('No rules are listed on this skill.')).toBeInTheDocument()
      expect(within(cardOf(name)).queryByText('On trial')).toBeNull()
    }
  })
})


describe('Skills tab: the arrival from a part, the waiting reason and the version (round 3)', () => {
  const trial = (n: number, over: Record<string, unknown> = {}): Record<string, unknown> =>
    wireSkill(n, 0, { title: `skill-${n}`, path: `library/workflow-skills/skill-${n}.md`, functions: [], version: 2, description: 'd. Use when x.', status: 'provisional', used: 3, passed: 2, version_used: 1, version_passed: 1, ready: false, ...over })
  const E = 'GET /api/vault/library?kind=skill&q=skill-1&offset=0&limit=12'

  it('opened from a part that used version 1 of a skill now at version 2: says so, links to version 1, and offers all skills', async () => {
    await mountLibrary('/library?tab=skills&entry=skill-1%401', { [E]: libraryPage('skill', [trial(1, { waiting: 'It needs one build to keep its folder whole.' })], 1, 0, 12, { agent: 1 }) })
    const card = (await screen.findByText('skill-1')).closest('.card') as HTMLElement
    expect(card).toHaveAttribute('aria-current', 'true')
    expect(within(card).getByText('Used in this part: version 1')).toBeInTheDocument()
    expect(within(card).getByText('The rest of this card is the newest, version 2.')).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'Read version 1, as its builder read it' })).toHaveAttribute('href', '/vault?note=library%2Fworkflow-skills%2Fskill-1%2Fv1.md')
    expect(screen.getByText(/Showing the skill skill-1, as a part’s “Runs on” row named it\./)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'All skills' }))
    expect(where()).toBe('/library?tab=skills')
  })

  it('says what a skill on trial still needs, and what the version shown did on its own', async () => {
    await mountLibrary('/library?tab=skills', { [S]: libraryPage('skill', [trial(1, { waiting: 'It needs 1 more build to use it before it can be tested.' })], 1, 0, 12, { agent: 1 }) })
    const card = (await screen.findByText('skill-1')).closest('.card') as HTMLElement
    expect(within(card).getByText(/It needs 1 more build to use it before it can be tested\./)).toBeInTheDocument()
    expect(within(card).getByText('This version: 1 build, 1 passed. Across its trial: 3 builds used it. 2 passed their checks.')).toBeInTheDocument()
    expect(card.querySelector('.reuse')).toBeNull()
  })
})


describe('Skills tab: the test names the version it tests and the shell (round 4)', () => {
  it('on Windows it says to open PowerShell, and names the earlier version the kept build used', async () => {
    const t = wireSkill(1, 0, { title: 'skill-1', functions: [], version: 2, description: 'd. Use when x.', status: 'provisional', used: 2, passed: 2, version_used: 0, ready: true,
      replay_version: 1, replay_workflow: 'List every message', test_shell: 'PowerShell', test_command: '& "C:/py/python.exe" -m sutra_app.engine.wf_skills_promote skill-1 --version 2 --replay r-1 --data-dir "C:/data"' })
    await mountLibrary('/library?tab=skills', { [S]: libraryPage('skill', [t], 1, 0, 12, { agent: 1 }) })
    const card = (await screen.findByText('skill-1')).closest('.card') as HTMLElement
    fireEvent.click(within(card).getByRole('button', { name: 'Start its test' }))
    expect(within(card).getByText(/It tests version 2: one build with it, one without, on the folder of an earlier build of the workflow “List every message” that used version 1\./)).toBeInTheDocument()
    expect(within(card).getByText(/open PowerShell and run the command\./)).toBeInTheDocument()
    expect(card.querySelector('code')?.textContent).toContain('--version 2')
  })
})
