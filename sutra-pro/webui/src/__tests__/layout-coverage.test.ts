// @vitest-environment node
import config from '../../scripts/layout/config.mjs'
import { pagesOf } from '../../scripts/layout/steps.mjs'

/** WHAT THE LAYOUT AUDIT LOOKS AT (FIX2-AUDIT). The audit used to load 13 routes at first paint, so the screens the owner complained about (a team page with a
 *  run, the project page, a Vault note, the Library's Skills / Catalog / Rules tabs, the Agent Org views, every opened menu and every Session view) were never
 *  measured in a browser. This list is the contract: a page named here that the config stops visiting is a red test, not a quiet gap. */

const REQUIRED_ROUTES = [
  '/team/web-design',
  '/team/studio-docs',
  '/team/bean-there?tab=page',
  '/team/quarterly-report?tab=result',
  '/project/prj_0a1b2c3d4e5f',
  '/vault?note=departments%2Fweb%2Fruns%2Fr1%2Freport.md',
  '/library?tab=skills',
  '/library?tab=catalog',
  '/library?tab=rules',
  '/agent-org?view=chart',
]

/** `route [name]`: the interactions the briefs name (the screens' own "the layout audit does not cover X" lists). */
const REQUIRED_INTERACTIONS = [
  // Start
  '/ [questions tray open]',
  '/ [project picker open]',
  '/ [project picker with a recent project and a search]',
  '/ [decided disclosure open]',
  '/ [calm style]',
  '/ [asha style]',
  '/ [company chat session, conversation]',
  '/ [company chat session, raw]',
  // Attention (WS-3), Agent Org, Library, Vault
  '/attention [finished row with a long title, start-from form open]',
  '/agent-org [workflow list]',
  '/agent-org [org chart list]',
  '/agent-org [map]',
  // R6-AUDIT-COVERAGE / SNODE-f: the Agent Org node drawer, on each of its tabs
  '/agent-org [node drawer, an agent: details]',
  '/agent-org [node drawer, a team: chat]',
  '/agent-org [node drawer, a team: session]',
  '/library [how the library works open]',
  '/vault [a run with an agent group open]',
  '/vault [a long group open with its pager]',
  // New project
  '/new [conversation: asked where]',
  '/new [conversation: asked what to make]',
  '/new [conversation: the summary card]',
  '/new [form: where menu open]',
  // Sidebar
  '/vault [collapsed rail with the hover peek open]',
  '/attention [archived group open]',
  '/attention [a section being renamed]',
  // every "..." menu of the left pane, each item hit-tested (the broken menu that could not be deleted from)
  '/attention [section menu open]',
  '/attention [project menu open]',
  '/attention [menu: the first project of All projects]',
  '/attention [menu: the last project of a scrolled list]',
  '/attention [menu: a project in a section]',
  '/attention [menu: an archived project at the bottom of the pane]',
  '/attention [menu: a section]',
  '/attention [menu: an archived section at the bottom of the pane]',
  '/attention [menu: a plan]',
  '/attention [menu: the last plan at the bottom of the pane]',
  '/attention [menu: taller than the window with many sections to move to]',
  '/vault [menu: in the peeking sidebar]',
  // Team and project pages
  '/team/web-design [header menu open]',
  '/team/web-design [live line decisions popover open]',
  '/team/web-design [chat with Asha open]',
  '/team/web-design [Asha session, conversation]',
  '/team/web-design [Asha session, raw]',
  '/team/studio-docs [document tab, Markdown source and outline]',
  '/team/studio-docs [digest tab]',
  '/team/studio-docs [files tab, the tests view]',
  '/team/quarterly-report?tab=result [a long log, the page before the last]',
  '/team/bean-there?tab=page [page tab, phone switch on, parts of the page open]',
  '/project/prj_0a1b2c3d4e5f [a step opened]',
  '/project/prj_0a1b2c3d4e5f [agent record dialog open]',
  '/project/prj_0a1b2c3d4e5f [agent record, raw]',
]

/** The states only an EMPTY server draws (what the full fixtures cannot show: nothing there yet). */
const REQUIRED_EMPTY_INTERACTIONS = [
  '/ [company chat session, no session yet]',
  // New project AFTER Create: the "Project made" card in each state it can be in (the only pages that write: layout-scopes)
  '/new [made: request sent and the plan is being drafted]',
  '/new [made: the project is found]',
  '/new [made: the plan could not be made]',
  '/new [made: no first request]',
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

  it('audits the states drawn on an empty server (the Session view with no session yet, the confirmation after Create), in the empty state only', () => {
    expect(labels('empty')).toEqual(expect.arrayContaining(REQUIRED_EMPTY_INTERACTIONS))
    for (const l of REQUIRED_EMPTY_INTERACTIONS) expect(labels('full'), l).not.toContain(l)
  })

  it('audits the New project confirmation after Create in each of its four states, in the empty state (the card does not depend on the data around it, and the full-state shards are the long ones)', () => {
    expect(labels('empty').filter((l) => l.startsWith('/new [made: '))).toHaveLength(4)
    expect(labels('full').filter((l) => l.startsWith('/new [made: '))).toEqual([])
  })

  it('audits the Start page in all three styles, through the key the app reads', () => {
    const styles = config.interactions.filter((i) => i.route === '/' && i.storage?.['sutra:start-style']).map((i) => i.storage!['sutra:start-style'])
    expect(styles.sort()).toEqual(['asha', 'calm'])
  })

  it('audits the Session view at the 340px column (a team page chat) and at the panel width (an agent record), in conversation and in raw', () => {
    const names = config.interactions.map((i) => `${i.route} [${i.name}]`)
    for (const l of ['/team/web-design [Asha session, conversation]', '/team/web-design [Asha session, raw]', '/project/prj_0a1b2c3d4e5f [agent record dialog open]', '/project/prj_0a1b2c3d4e5f [agent record, raw]']) expect(names).toContain(l)
  })

  it('checks the first paint of the built app: the Vault opens closed, the Library disclosure starts closed, a team link is #/team/<id> under /webui/', () => {
    expect(Object.keys(config.assertions).sort()).toEqual(['/', '/library', '/project/prj_0a1b2c3d4e5f', '/vault', '/vault?note=departments%2Fweb%2Fruns%2Fr1%2Freport.md'])
    expect(config.assertions['/vault']![0]!.name).toBe('the Vault first paints with zero open groups and zero note rows')
    expect(config.assertions['/library']![0]!.name).toBe('the Library first paints with its disclosure closed')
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

  it('opens the Agent Org node drawer on its three tabs, each with an assertion that the drawer drew what the fixtures hold (R6-AUDIT-COVERAGE, SNODE-f)', () => {
    const drawer = config.interactions.filter((i) => i.name.startsWith('node drawer'))
    expect(drawer.map((i) => i.name)).toEqual(['node drawer, an agent: details', 'node drawer, a team: chat', 'node drawer, a team: session'])
    for (const i of drawer) {
      expect(i.route).toBe('/agent-org')
      expect(i.states).toEqual(['full'])
      expect(i.assertions!.length).toBeGreaterThan(0)
    }
    // the list is opened from the root down: the root, the team (an Open button, or the team row and then the agent), then the tab
    expect(drawer[0]!.steps.map((s) => JSON.stringify(s))).toEqual([
      JSON.stringify({ click: { role: 'button', name: 'List' } }),
      JSON.stringify({ click: { role: 'treeitem', name: 'Sutra Pro', contains: true } }),
      JSON.stringify({ click: { role: 'treeitem', name: 'sutra-pulse', contains: true } }),
      JSON.stringify({ click: { role: 'treeitem', name: 'Identity', contains: true } }),
    ])
    expect(drawer[1]!.steps.at(-1)).toEqual({ click: { role: 'tab', name: 'Chat' } })
    expect(drawer[2]!.steps.at(-1)).toEqual({ click: { role: 'tab', name: 'Session' } })
  })

  it('checks that the Start heading is one line where it fits, on the Start page as the built app draws it (V-HERO)', () => {
    expect(config.assertions['/']!.map((a) => a.name)).toContain('the Start heading is one line where it fits')
  })

  it('checks that the project header draws its status, its parts and its spend at every width the audit visits, on the plan page the audit visits (first paint, full state only)', () => {
    const route = '/project/prj_0a1b2c3d4e5f'
    expect(config.routes).toContain(route)
    expect(config.assertions[route]!.map((a) => a.name)).toEqual(['the project header draws its status, its parts and its spend at every width, inside the window'])
    const page = pagesOf(config, { state: 'full' }).find((p) => p.label === route)!
    expect(page.assertions.map((a) => a.name)).toEqual(['the project header draws its status, its parts and its spend at every width, inside the window'])
    expect(config.widths).toEqual([1280, 1024, 768])
    expect(pagesOf(config, { state: 'full', live: true }).find((p) => p.label === route)!.assertions).toEqual([])
  })

  it('checks the pager of a group of more than 50 rows after the group is opened, and the click on a team in the sidebar', () => {
    const pager = config.interactions.find((i) => i.name === 'a long group open with its pager')!
    expect(pager.assertions!.map((a) => a.name)).toEqual(['the pager of a group of more than 50 rows is inside the viewport'])
    const click = config.interactions.find((i) => i.name === 'sidebar click on a team')!
    expect(click.steps).toEqual([{ click: '.projrow[href="#/team/web-design"]' }])
    expect(click.assertions!.map((a) => a.name)).toEqual(['the click opens #/team/web-design under /webui/ in the chosen theme, with the team page drawn'])
  })

  it('checks the pager of a long result (PAG-11): reachable and clickable, counting its page, with nothing that grows in place', () => {
    const it = config.interactions.find((i) => i.name === 'a long log, the page before the last')!
    expect(it.route).toBe('/team/quarterly-report?tab=result')
    expect(it.steps).toEqual([{ click: { role: 'button', name: 'Prev' } }])
    expect(it.assertions!.map((a) => a.name)).toEqual(['the pager of a result of more than one page can be scrolled into the window and clicked, counts the bytes of its page, and nothing on the page grows in place'])
  })
})
