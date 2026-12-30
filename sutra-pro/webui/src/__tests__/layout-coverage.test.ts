// @vitest-environment node
import config from '../../scripts/layout/config.mjs'
import { pagesOf } from '../../scripts/layout/steps.mjs'

/** WHAT THE LAYOUT AUDIT LOOKS AT (FIX2-AUDIT). The audit used to load 13 routes at first paint, so the screens the owner complained about (a team page with a
 *  run, the project page, a Vault note, the Library's Skills / Catalog / Rules tabs, the Agent Org views, every opened menu and every Session view) were never
 *  measured in a browser. This list is the contract: a page named here that the config stops visiting is a red test, not a quiet gap. */

const REQUIRED_ROUTES = [
  '/team/web-design',
  '/team/web-design?tab=plan&side=workflow&of=W-3',
  '/team/web-design?tab=plan&side=agent&of=identity',
  '/team/web-design?tab=plan&side=decisions',
  '/team/web-design/knows',
  '/team/studio-docs',
  '/team/bean-there?tab=page',
  '/team/quarterly-report?tab=result',
  '/project/prj_0a1b2c3d4e5f',
  '/project/prj_0a1b2c3d4e5f?tab=plan',
  '/project/prj_0a1b2c3d4e5f?side=activity',
  '/vault?note=departments%2Fweb%2Fruns%2Fr1%2Freport.md',
  '/library?tab=skills',
  '/library?tab=artifacts',
  '/vault?view=links&note=departments%2Fweb%2Fruns%2Fr1%2Freport.md',
  '/agent-org?view=list',
  '/agent-org?view=changes',
  '/agent-org?node=web-design',
]

/** `route [name]`: the interactions the briefs name (the screens' own "the layout audit does not cover X" lists). */
const REQUIRED_INTERACTIONS = [
  // Start
  '/ [project picker open]',
  '/ [project picker with a recent project and a search]',
  '/ [budget open]',
  '/ [options open]',
  '/ [company chat open]',
  '/?chat=1 [company chat menu open]',
  '/?chat=1 [company chat session, conversation]',
  '/?chat=1 [company chat session, raw]',
  // Attention (WS-3), Agent Org, Library, Vault
  '/attention [finished row with a long title, start-from form open]',
  '/agent-org?view=list [a team opened from the list]',
  '/agent-org?node=web-design [the menu of a team]',
  '/agent-org?node=web-design [the record of an agent]',
  '/library?tab=skills [a skill with many rules opened]',
  '/vault [a run open]',
  '/vault [a long shelf open]',
  '/vault [a search with a match]',
  // New project
  '/new?folder=%2Fwork%2FPilates%20studio&name=Pilates%20studio&files=24 [a folder the owner has]',
  // Sidebar
  '/team/web-design [collapsed rail with the hover peek open]',
  '/attention [archived projects open]',
  '/attention [the find window with a match]',
  '/attention [a section being renamed]',
  // Team and project pages
  '/team/web-design [menu of a run open]',
  '/team/web-design?side=chat [menu of the chat of a run open]',
  '/team/web-design?side=chat [session of the chat of a run, conversation]',
  '/team/web-design?side=chat [session of the chat of a run, raw]',
  '/team/web-design?tab=plan&side=workflow&of=W-3 [what a workflow asked, unfolded]',
  '/team/web-design?tab=plan&side=agent&of=identity [terminal of an agent]',
  '/team/web-design/knows [what goes to the model, unfolded]',
  '/team/studio-docs [the result as Markdown]',
  '/team/studio-docs [files tab, a document opened with its bar]',
  '/team/studio-docs [files tab, the tests view]',
  '/team/quarterly-report?tab=result [a long log, the page before the last]',
  '/team/bean-there?tab=page [page tab, phone switch on]',
  '/team/bean-there?tab=page [page tab, the parts to change open]',
  '/project/prj_0a1b2c3d4e5f [menu of a project open]',
  '/project/prj_0a1b2c3d4e5f [the question before it stops]',
  '/project/prj_0a1b2c3d4e5f?tab=plan [the plan of a team, its workflows scored]',
]

/** The states only an EMPTY server draws (what the full fixtures cannot show: nothing there yet). */
const REQUIRED_EMPTY_INTERACTIONS = [
  '/?chat=1 [company chat session, no session yet]',
  // New project after Create, when the first request was refused (the only page that writes: layout-scopes)
  '/new [made: request refused]',
]

const labels = (state: string): string[] => pagesOf(config, { state }).map((p) => p.label)

describe('the layout audit visits the screens the owner complained about', () => {
  it('lists every required route', () => {
    for (const r of REQUIRED_ROUTES) expect(config.routes, r).toContain(r)
  })

  it.each(['full', 'empty'])('names every required interaction in the %s state, or says why it needs the other (a team, a question, a project)', (state) => {
    const has = new Set(labels(state))
    const onlyFull = REQUIRED_INTERACTIONS.filter((l) => !has.has(l))
    if (state === 'full') expect(onlyFull).toEqual([])
    else {
      // the empty state has no team, question, project or section: what needs one is audited in the full state only
      for (const l of onlyFull) {
        const it = config.interactions.find((i) => `${i.route} [${i.name}]` === l)
        expect(it, l).toBeDefined()
        expect(it!.states, l).toEqual(['full'])
      }
    }
  })

  it('audits the states drawn on an empty server (the Session view with no session yet, the page of a refused first request), in the empty state only', () => {
    expect(labels('empty')).toEqual(expect.arrayContaining(REQUIRED_EMPTY_INTERACTIONS))
    for (const l of REQUIRED_EMPTY_INTERACTIONS) expect(labels('full'), l).not.toContain(l)
  })

  it('audits the Session view at the 340px column (a team page chat) and in the panel of an agent (its terminal), in conversation and in raw', () => {
    const names = config.interactions.map((i) => `${i.route} [${i.name}]`)
    for (const l of ['/team/web-design?side=chat [session of the chat of a run, conversation]', '/team/web-design?side=chat [session of the chat of a run, raw]', '/team/web-design?tab=plan&side=agent&of=identity [terminal of an agent]']) expect(names).toContain(l)
  })

  it('checks the first paint of the built app: the Vault opens closed, the rows of the skills are one height, a team link is #/team/<id> under /webui/', () => {
    expect(Object.keys(config.assertions).sort()).toEqual(['/', '/library?tab=skills', '/project/prj_0a1b2c3d4e5f', '/vault', '/vault?note=departments%2Fweb%2Fruns%2Fr1%2Freport.md'])
    expect(config.assertions['/vault']![0]!.name).toBe('the Vault first paints with zero open groups and zero note rows')
    expect(config.assertions['/library?tab=skills']![0]!.name).toBe('the rows of the skills are all as tall as each other')
    expect(config.assertions['/']![0]!.name).toBe('the sidebar link of a team is #/team/<id> under /webui/, in the chosen theme')
  })

  it('checks that a Vault deep link opens exactly the ancestors of its note, on the route the audit visits for it (ACC-1)', () => {
    const route = '/vault?note=departments%2Fweb%2Fruns%2Fr1%2Freport.md'
    expect(config.routes).toContain(route)
    expect(config.assertions[route]!.map((a) => a.name)).toEqual(['a Vault deep link opens exactly the ancestors of its note, and marks the note'])
    // a plain route's assertions are the ones of its own address: pagesOf gives the deep link its assertion at first paint, and a live server none
    const page = pagesOf(config, { state: 'full' }).find((p) => p.label === route)!
    expect(page.assertions.map((a) => a.name)).toEqual(['a Vault deep link opens exactly the ancestors of its note, and marks the note'])
    expect(pagesOf(config, { state: 'full', live: true }).find((p) => p.label === route)!.assertions).toEqual([])
  })

  it('opens the record of an agent from its team, with an assertion that it drew what the fixtures hold', () => {
    const record = config.interactions.find((i) => i.name === 'the record of an agent')!
    expect([record.route, record.states, record.assertions!.length]).toEqual(['/agent-org?node=web-design', ['full'], 1])
  })

  it('checks that a shelf of more than 50 notes comes in parts after it is opened, and the click on a team in the sidebar', () => {
    const shelf = config.interactions.find((i) => i.name === 'a long shelf open')!
    expect(shelf.assertions!.map((a) => a.name)).toEqual(['a shelf of 60 notes draws 50 of them, and a row that brings the others'])
    const click = config.interactions.find((i) => i.name === 'sidebar click on a team')!
    expect(click.steps).toEqual([{ click: ':is(.projrow, .iconbtn)[href="#/team/web-design"]' }])
    expect(click.assertions!.map((a) => a.name)).toEqual(['the click opens #/team/web-design under /webui/ in the chosen theme, with the team page drawn'])
  })

  it('checks the pager of a long result (PAG-11): reachable and clickable, counting its page, with nothing that grows in place', () => {
    const it = config.interactions.find((i) => i.name === 'a long log, the page before the last')!
    expect(it.route).toBe('/team/quarterly-report?tab=result')
    expect(it.steps).toEqual([{ click: { role: 'button', name: 'The page before' } }])
    expect(it.assertions!.map((a) => a.name)).toEqual(['the pager of a result of more than one page can be scrolled into the window and clicked, counts the bytes of its page, and nothing on the page grows in place'])
  })
})
