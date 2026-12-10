// The layout audit's knobs: which pages, which widths, which selectors, which thresholds. Nothing here measures anything;
// page-audit.mjs reads the selectors, rules.mjs reads the thresholds. A new screen adds a route here, a new component
// class adds a selector here — never a rule.

/** An assertion of the New project confirmation (the "Project made" card drawn after Create). `body` is the rest of a function body that reads `card`, `text(selector)`,
 *  `open` (the Open the project button) and `org` (is See it in Agent Org offered); it returns true, or the sentence that says what is wrong. */
const confirmation = (body) => `(() => {
  const card = document.querySelector('.npf-done')
  if (!card) return 'the Project made card is not on the page: Create did not reach the confirmation'
  const text = (sel) => (card.querySelector(sel)?.textContent ?? '').replace(/\\s+/g, ' ').trim()
  const buttons = Array.from(card.querySelectorAll('.npf-acts button'))
  const open = buttons.find((b) => b.textContent.trim() === 'Open the project')
  const org = buttons.some((b) => b.textContent.trim() === 'See it in Agent Org')
  if (!open) return 'there is no Open the project button'
  if (text('.npf-badge') !== 'Project made') return 'the badge says ' + JSON.stringify(text('.npf-badge'))
  if (text('#npf-done-h') !== 'Pilates studio') return 'the heading says ' + JSON.stringify(text('#npf-done-h'))
  ${body}
})()`

/** The steps that make a project with a first request: the name, the request, Create. The scopes of the interaction answer the two writes this makes (POST /api/teams, POST /api/projects). */
const MAKE_WITH_REQUEST = [
  { type: { into: { role: 'textbox', name: 'Untitled project' }, text: 'Pilates studio' } },
  { type: { into: { role: 'textbox', name: 'What should we make first?' }, text: 'Plan the autumn class timetable and a gentle pricing page.' } },
  { click: { role: 'button', name: 'Create and start' } },
]

/** An assertion of the Agent Org node drawer (the right-hand sheet over a dim layer, NodeDrawer.tsx). `body` is the rest of a function body that reads `panel` (the drawer), `text(selector)`
 *  and `tab` (the name of the open tab); it returns true, or the sentence that says what is wrong. */
const drawer = (body) => `(() => {
  const panel = document.querySelector('aside.nodedrawer[role="dialog"]')
  if (!panel) return 'the node drawer is not on the page: the click in the list did not open it'
  const text = (sel) => (panel.querySelector(sel)?.textContent ?? '').replace(/\\s+/g, ' ').trim()
  const tab = (panel.querySelector('[role="tab"][aria-selected="true"]')?.textContent ?? '').trim()
  ${body}
})()`

/** The steps that open the Agent Org list down to the team and its agents: the list, the root (closed at first), the team. A branch row opens and closes on a click. */
const OPEN_LIST_TO_TEAM = [
  { click: { role: 'button', name: 'List' } },
  { click: { role: 'treeitem', name: 'Sutra Pro', contains: true } },
]
/** ... and the drawer of the team (the "Open <team>" button beside its row), and of its Identity agent (a leaf row under the open team). */
const OPEN_TEAM_NODE = [...OPEN_LIST_TO_TEAM, { click: { role: 'button', name: 'Open sutra-pulse' } }]
const OPEN_AGENT_NODE = [...OPEN_LIST_TO_TEAM, { click: { role: 'treeitem', name: 'sutra-pulse', contains: true } }, { click: { role: 'treeitem', name: 'Identity', contains: true } }]

/** The check of an open "..." menu of the left pane: it holds exactly `items` (the first line of each), all of it is inside the window, and EVERY item takes the click: the middle of
 *  the item and the middle of each of its four edges hit-test to the item itself. A menu cut off by a fold, painted over by the next rows or run off the window fails here. Only the
 *  menu's OWN scroll box is moved to reach an item (never `scrollIntoView`, which would also scroll a box that hides its overflow and so hide the very fault). */
const menuTakesClicks = (items) => ({
  name: 'every item of the open menu is inside the window and takes the click',
  expr: `(() => {
    const menu = document.querySelector('nav.sidebar [role="menu"]')
    if (!menu) return 'no menu is open in the sidebar'
    const all = Array.from(menu.querySelectorAll('[role^="menuitem"]'))
    const label = (i) => i.firstChild.textContent.trim()
    const want = ${JSON.stringify(items)}
    if (all.map(label).join(' | ') !== want.join(' | ')) return 'the menu holds ' + all.map(label).join(' | ') + ', not ' + want.join(' | ')
    const box = menu.getBoundingClientRect()
    if (box.top < 0 || box.left < 0 || box.right > innerWidth || box.bottom > innerHeight) return 'the menu is at ' + [box.left, box.top, box.right, box.bottom].map(Math.round) + ' in a window ' + innerWidth + 'x' + innerHeight
    const scrolls = /auto|scroll/.test(getComputedStyle(menu).overflowY)
    for (const item of all) {
      if (scrolls) {
        const r = item.getBoundingClientRect()
        if (r.top < box.top) menu.scrollTop -= box.top - r.top + 2
        if (r.bottom > box.bottom) menu.scrollTop += r.bottom - box.bottom + 2
      }
      const r = item.getBoundingClientRect()
      const cx = r.left + r.width / 2
      const cy = r.top + r.height / 2
      for (const [x, y] of [[cx, cy], [cx, r.top + 2], [cx, r.bottom - 2], [r.left + 2, cy], [r.right - 2, cy]]) {
        const hit = document.elementFromPoint(x, y)
        if (hit !== item && !item.contains(hit)) {
          return '"' + label(item) + '" is covered or cut off: the point ' + Math.round(x) + ',' + Math.round(y) + ' lands on ' + (hit ? hit.tagName.toLowerCase() + '.' + String(hit.className).split(' ')[0] : 'nothing')
        }
      }
    }
    menu.scrollTop = 0
    return true
  })()`,
})

/** The items of a project's menu: in All projects (or the Archived group) it offers the sections; in a section it also offers No section. */
const PROJECT_ITEMS = ['Open', 'Rename', 'Clients', 'New section…', 'Archive', 'Delete']
const SECTIONED_ITEMS = ['Open', 'Rename', 'Clients', 'No section', 'New section…', 'Archive', 'Delete']
const ARCHIVED_ITEMS = ['Open', 'Rename', 'Clients', 'New section…', 'Unarchive', 'Delete']
const OPEN_ALL = { click: { role: 'button', name: 'All projects(12)' } }
const OPEN_ARCHIVED = { click: { role: 'button', name: 'Archived(2)' } }
const OPEN_PLANS = { click: { role: 'button', name: 'Multi-team plans(3)' } }

/** One page of the audit that opens a menu of the left pane on a long sidebar (the scope's reads: a section, twelve projects in All projects, an archived project and section, three plans). */
const menuPage = (name, steps, items) => ({ name, route: '/attention', states: ['full'], scopes: ['sidebar-menus'], steps, assertions: [menuTakesClicks(items)] })
const openMore = (name) => ({ click: { role: 'button', name: `More for ${name}` } })

export default {
  /** localStorage key the app reads its theme from (src/lib/theme.ts KEY). Set before boot so the theme is exact. */
  themeKey: 'sutra:theme',

  /** Hash routes of the webui (src/App.tsx). */
  routes: [
    '/',
    '/attention',
    '/agent-org',
    '/agent-org?view=chart',
    '/work',
    '/recipes',
    '/library',
    '/library?tab=skills',
    '/library?tab=catalog',
    '/library?tab=rules',
    // a step's story links a library entry: the Library opens on it (D570), and says so when it is not listed
    '/library?entry=Template%203%401&tab=templates',
    '/library?entry=Missing%20template%404&tab=templates',
    '/vault',
    '/vault?note=departments%2Fweb%2Fruns%2Fr1%2Freport.md',
    '/raw',
    '/settings',
    '/logs',
    '/new',
    '/chat/cs_org',
    '/chat/cs_org_files',
    '/project/prj_0a1b2c3d4e5f',
    '/project/prj_0a1b2c3d4e5f?tab=page',
    '/team/bean-there?tab=page',
    '/team/web-design',
    '/team/studio-docs',
    // PAG-11: a real run's 600,000-byte log, read one numbered page of bytes at a time: it opens on its last page with the pager above the text
    '/team/quarterly-report?tab=result',
  ],
  /** What each fixture state serves: folders under src/test/fixtures, laid over each other in this order (a later folder's URL replaces an earlier one's; see
   *  fixture-server.mjs loadFixtures). `empty` is `full` with the URLs a server answers differently when it has nothing to show. */
  states: { full: ['live'], empty: ['live', 'live-empty'] },
  /** Routes audited ONLY in the empty state (LAYOUT_STATE=empty): screens whose empty state needs an id the full fixtures do not give (a team that has not run yet). */
  emptyRoutes: ['/team/sutra-pulse'],
  /** Where the scopes an interaction names live (under src/test/fixtures): the only place the audit lets a page write, for that page alone (steps.mjs, fixture-server.mjs). */
  scopeDir: 'layout-scopes',
  /** Pages a still load never shows: a route, the localStorage it needs before boot, and an ordered list of READ-ONLY steps that opens what the page
   *  hides (see steps.mjs for the grammar). The audit measures the OPEN state, at every width and theme, in every state named in `states` (both when
   *  it names none). `assertions` are checked on the opened page. A step that finds nothing is a finding, never a silent no-op. */
  interactions: [
    // ---- Start (src/screens/start/*): the three styles, and what each closed control hides
    { name: 'calm style', route: '/', storage: { 'sutra:start-style': 'calm' }, steps: [] },
    { name: 'asha style', route: '/', storage: { 'sutra:start-style': 'asha' }, steps: [] },
    { name: 'questions tray open', route: '/', states: ['full'], steps: [{ click: { role: 'button', name: '1 question waits for you' } }] },
    { name: 'decided disclosure open', route: '/', states: ['full'], steps: [{ click: { role: 'button', name: 'Sutra decided 2 things for you' } }] },
    { name: 'project picker open', route: '/', states: ['full'], steps: [{ click: { role: 'button', name: 'or pick a project' } }] },
    {
      name: 'project picker with a recent project and a search',
      route: '/',
      states: ['full'],
      storage: { 'sutra:start-recent': '["web-design"]' },
      steps: [{ click: { role: 'button', name: 'or pick a project' } }, { type: { into: { role: 'textbox', name: 'Find a project' }, text: 'sut' } }],
    },
    { name: 'budget menu open', route: '/', states: ['full'], steps: [{ click: { role: 'button', name: '$20 budget, default, API price' } }] },
    // ---- Attention: a finished row with a very long title, and the Start-from-this form (WS-3)
    {
      name: 'finished row with a long title, start-from form open',
      route: '/attention',
      states: ['full'],
      steps: [{ click: { role: 'button', name: 'Finished lately (1)' } }, { click: { role: 'button', name: 'Start from this' } }],
    },
    { name: 'question expanded', route: '/attention', states: ['full'], steps: [{ click: { role: 'button', name: 'Show more' } }] },
    // ---- Agent Org: the three views, each as a graph and as a list
    { name: 'workflow list', route: '/agent-org', steps: [{ click: { role: 'button', name: 'List' } }] },
    { name: 'org chart list', route: '/agent-org', steps: [{ click: { role: 'button', name: 'Org chart' } }, { click: { role: 'button', name: 'List' } }] },
    { name: 'map', route: '/agent-org', steps: [{ click: { role: 'button', name: 'Map' } }] },
    { name: 'detail view', route: '/agent-org', steps: [{ click: { role: 'button', name: 'Detail' } }] },
    // R6-AUDIT-COVERAGE / SNODE-f: the node drawer, opened from the workflow list (the root, then the team, then its agent), on each of its three tabs. Full state only: the empty
    // server has no graph. The reads the drawer makes are recorded in live/agent-org.json (GET /api/graph/nodes/<id>) and, for the team's chat and session, in live/plan.json and live/team.json.
    {
      name: 'node drawer, an agent: details',
      route: '/agent-org',
      states: ['full'],
      steps: [...OPEN_AGENT_NODE],
      assertions: [
        {
          name: 'the drawer of the Identity agent is open on its Details tab with its goal, its work and its usage, over a page dimmed by the scrim token',
          expr: drawer(`
            if (tab !== 'Details') return 'the open tab is ' + JSON.stringify(tab)
            if (text('.nd-title') !== 'Identity · Client Lead') return 'the title says ' + JSON.stringify(text('.nd-title'))
            if (!text('.nd-sub').includes('idle')) return 'the status beside the title says ' + JSON.stringify(text('.nd-sub'))
            if (!text('.nd-details').includes('Keep every decision true to what the client asked for')) return 'the goal of the agent is not in the Details tab: ' + JSON.stringify(text('.nd-details').slice(0, 120))
            if (!text('.nd-usage').includes('12 calls')) return 'the usage line says ' + JSON.stringify(text('.nd-usage'))
            if (panel.querySelectorAll('.nd-atom').length !== 2) return panel.querySelectorAll('.nd-atom').length + ' work atom(s) listed, the fixture holds 2'
            const dim = getComputedStyle(panel.parentElement).backgroundColor
            if (dim !== 'rgba(31, 36, 33, 0.38)') return 'the layer behind the drawer paints ' + dim + ', not the --scrim token'
            return true`),
        },
      ],
    },
    {
      name: 'node drawer, a team: chat',
      route: '/agent-org',
      states: ['full'],
      steps: [...OPEN_TEAM_NODE, { click: { role: 'tab', name: 'Chat' } }],
      assertions: [
        {
          name: 'the drawer of the team is open on its Chat tab: the two messages of the team chat are drawn, with a composer to write in',
          expr: drawer(`
            if (tab !== 'Chat') return 'the open tab is ' + JSON.stringify(tab)
            const said = Array.from(panel.querySelectorAll('.lc-msg-body')).map((b) => b.textContent.replace(/\\s+/g, ' ').trim())
            if (said.length !== 2) return said.length + ' message bubble(s) in the drawer chat, the fixture holds 2'
            if (!said[0].includes('Take the decisions for me.') || !said[1].includes('I will read what you asked for')) return 'the messages say ' + JSON.stringify(said)
            if (!panel.querySelector('textarea.lc-area')) return 'the team chat has no composer in the drawer'
            return true`),
        },
      ],
    },
    {
      name: 'node drawer, a team: session',
      route: '/agent-org',
      states: ['full'],
      steps: [...OPEN_TEAM_NODE, { click: { role: 'tab', name: 'Session' } }],
      assertions: [
        {
          name: 'the drawer of the team is open on its Session tab: the Claude session of the team chat is drawn inside it',
          expr: drawer(`
            if (tab !== 'Session') return 'the open tab is ' + JSON.stringify(tab)
            if (!panel.querySelector('.as-turn, .as-msg')) return 'no turn and no sentence of the Claude session is drawn in the drawer'
            return true`),
        },
      ],
    },
    // ---- Library: how it works, a card's rules
    { name: 'how the library works open', route: '/library', steps: [{ click: { role: 'button', name: 'How the library works' } }] },
    { name: 'a skill with many rules opened', route: '/library?tab=skills', states: ['full'], steps: [{ click: { role: 'button', name: '+10 more rules' } }] },
    // ---- Vault: an agent group (a run two agents wrote notes in), and the pager of a group of more than 50 rows
    { name: 'a run with an agent group open', route: '/vault', states: ['full'], steps: [{ click: { role: 'treeitem', name: 'Web Design3' } }, { click: { role: 'treeitem', name: 'Take the decisions for me', contains: true } }] },
    {
      name: 'a long group open with its pager',
      route: '/vault',
      states: ['full'],
      steps: [{ click: { role: 'treeitem', name: 'Library60' } }, { click: { role: 'treeitem', name: 'Templates60' } }],
      // ACC-1: the pager of a group of more than 50 rows sits in the row under the tree, inside the window (the audit window is 800px tall)
      assertions: [
        {
          name: 'the pager of a group of more than 50 rows is inside the viewport',
          expr: `(() => {
            const p = document.querySelector('.vpager')
            if (!p || p.hidden) return 'no pager is shown for the open group of 60 rows'
            const r = p.getBoundingClientRect()
            return r.top >= 0 && r.bottom <= window.innerHeight ? true : 'the pager is at ' + Math.round(r.top) + '..' + Math.round(r.bottom) + ' in a window ' + window.innerHeight + 'px tall'
          })()`,
        },
      ],
    },
    // XA-1a: a click on a team in the sidebar lands on #/team/<id> inside /webui/, in the chosen theme, with the team's header on the page
    {
      name: 'sidebar click on a team',
      route: '/',
      states: ['full'],
      steps: [{ click: '.projrow[href="#/team/web-design"]' }],
      assertions: [
        {
          name: 'the click opens #/team/web-design under /webui/ in the chosen theme, with the team page drawn',
          expr: `(() => {
            if (location.hash !== '#/team/web-design') return 'the hash is ' + location.hash
            if (location.pathname !== '/webui/') return 'pathname is ' + location.pathname + ', not /webui/'
            const t = document.documentElement.getAttribute('data-theme')
            if (t !== ctx.theme) return 'data-theme is ' + t + ', the theme chosen before boot was ' + ctx.theme
            return document.querySelector('.team-mate-btn') ? true : 'the team page (its crew) is not on the page'
          })()`,
        },
      ],
    },
    // ---- Sidebar: the collapsed rail with its hover peek, the Archived group, a section being renamed, a project's menu, the Find box
    { name: 'collapsed rail with the hover peek open', route: '/vault', steps: [{ hover: { role: 'navigation', name: 'Projects and sections', at: { x: 2, y: 300 } } }, { wait: 700 }] },
    { name: 'archived group open', route: '/attention', states: ['full'], steps: [{ click: { role: 'button', name: 'Archived(1)' } }, { click: { role: 'button', name: 'Finished studio sites from the last three years(1)' } }] },
    { name: 'section menu open', route: '/attention', states: ['full'], steps: [openMore('section Clients')], assertions: [menuTakesClicks(['Rename', 'Archive section', 'Delete section'])] },
    { name: 'project menu open', route: '/attention', states: ['full'], steps: [openMore('sutra-pulse')], assertions: [menuTakesClicks(SECTIONED_ITEMS)] },
    // every "..." menu of the left pane, on a sidebar long enough to scroll: each item must be wholly visible and take the click
    menuPage('menu: the first project of All projects', [OPEN_ALL, openMore('Booking desk')], PROJECT_ITEMS),
    menuPage('menu: the last project of a scrolled list', [OPEN_ALL, openMore('Year review')], PROJECT_ITEMS),
    menuPage('menu: a project in a section', [openMore('sutra-pulse')], SECTIONED_ITEMS),
    menuPage('menu: an archived project at the bottom of the pane', [OPEN_ARCHIVED, openMore('Old pilot')], ARCHIVED_ITEMS),
    menuPage('menu: a section', [openMore('section Clients')], ['Rename', 'Archive section', 'Delete section']),
    menuPage('menu: an archived section at the bottom of the pane', [OPEN_ARCHIVED, openMore('section Finished studio sites from the last three years')], ['Unarchive section', 'Delete section']),
    menuPage('menu: a plan', [OPEN_PLANS, openMore('plan Onboarding flow spec')], ['Open', 'Delete']),
    menuPage('menu: the last plan at the bottom of the pane', [OPEN_PLANS, openMore('plan Build the booking tool as a real, locally running product')], ['Open', 'Delete']),
    {
      ...menuPage('menu: taller than the window with many sections to move to', [OPEN_ALL, openMore('Booking desk')], ['Open', 'Rename', 'Clients', ...Array.from({ length: 18 }, (_, i) => `Season ${i + 1}`), 'New section…', 'Archive', 'Delete']),
      scopes: ['sidebar-menus', 'sidebar-many-sections'],
    },
    {
      ...menuPage('menu: in the peeking sidebar', [{ hover: { role: 'navigation', name: 'Projects and sections', at: { x: 2, y: 300 } } }, { wait: 700 }, OPEN_ALL, openMore('Year review')], PROJECT_ITEMS),
      route: '/vault',
    },
    { name: 'a section being renamed', route: '/attention', states: ['full'], steps: [{ click: { role: 'button', name: 'More for section Clients' } }, { click: { role: 'menuitem', name: 'Rename' } }] },
    { name: 'the find box with a match', route: '/attention', states: ['full'], steps: [{ type: { into: { role: 'textbox', name: 'Find a project' }, text: 'sut' } }] },
    // ---- New project: the conversation style mid-dialogue and at the summary card, and the form's "where" menu
    { name: 'form: where menu open', route: '/new', steps: [{ click: { role: 'button', name: 'Saved in', contains: true } }] },
    { name: 'conversation: asked where', route: '/new', storage: { 'sutra:new-project-style': 'conversation' }, steps: [{ type: { into: { role: 'textbox', name: 'Untitled project' }, text: 'Pilates studio' } }, { click: { role: 'button', name: 'Next' } }] },
    {
      name: 'conversation: asked what to make',
      route: '/new',
      storage: { 'sutra:new-project-style': 'conversation' },
      steps: [
        { type: { into: { role: 'textbox', name: 'Untitled project' }, text: 'Pilates studio' } },
        { click: { role: 'button', name: 'Next' } },
        { click: { role: 'button', name: 'A new folder in Sutra', contains: true } },
      ],
    },
    {
      name: 'conversation: the summary card',
      route: '/new',
      storage: { 'sutra:new-project-style': 'conversation' },
      steps: [
        { type: { into: { role: 'textbox', name: 'Untitled project' }, text: 'Pilates studio' } },
        { click: { role: 'button', name: 'Next' } },
        { click: { role: 'button', name: 'A new folder in Sutra', contains: true } },
        { click: { role: 'button', name: 'Skip this' } },
      ],
    },
    // ---- New project AFTER Create: the "Project made" card in each state it can be in. The only pages of the audit that write: each names the scopes
    //      (src/test/fixtures/layout-scopes) that answer POST /api/teams and POST /api/projects; no other write is allowed on them or anywhere else (steps.mjs).
    //      Empty state only: the card does not depend on the data around it, a first project is made on an empty server, and the full-state shards are already the long ones
    {
      name: 'made: request sent and the plan is being drafted',
      route: '/new',
      states: ['empty'],
      scopes: ['new-project-made', 'new-project-sent'],
      steps: MAKE_WITH_REQUEST,
      assertions: [
        {
          name: 'the card waits for the plan: Open the project is a real disabled button with its reason beside it, and no project is offered yet',
          expr: confirmation(`
            if (!open.disabled) return 'Open the project is enabled while the plan is being drafted'
            if (open.getAttribute('aria-describedby') !== 'npf-open-why') return 'the disabled button does not point at its reason'
            if (text('#npf-open-why') !== 'Plan is being drafted. This opens the project when it is made.') return 'the hint says ' + JSON.stringify(text('#npf-open-why'))
            if (org) return 'See it in Agent Org is offered before a project exists'
            return true`),
        },
        {
          name: 'the card echoes the request, says a plan is being drafted, and lists what Sutra does on its own for this project (three settings)',
          expr: confirmation(`
            if (!text('.npf-echo blockquote').includes('Plan the autumn class timetable')) return 'the request is not echoed back: ' + JSON.stringify(text('.npf-echo'))
            if (!text('.npf-said').startsWith('Got it. A plan for Pilates studio is being drafted.')) return 'the status line says ' + JSON.stringify(text('.npf-said'))
            const promises = card.querySelectorAll('.npf-promises li').length
            return promises === 3 ? true : promises + ' promise line(s), not the 3 the settings of this project give'`),
        },
      ],
    },
    {
      name: 'made: the project is found',
      route: '/new',
      states: ['empty'],
      scopes: ['new-project-made', 'new-project-sent', 'new-project-found'],
      steps: MAKE_WITH_REQUEST,
      assertions: [
        {
          name: 'the card opens the project it found: Open the project is enabled, says so, and See it in Agent Org is offered',
          expr: confirmation(`
            if (open.disabled) return 'Open the project is disabled although the project exists'
            if (text('#npf-open-why') !== 'The plan is made. This opens the project.') return 'the hint says ' + JSON.stringify(text('#npf-open-why'))
            if (!org) return 'See it in Agent Org is not offered for a project that exists'
            if (!text('.npf-said').endsWith('The project is in the sidebar.')) return 'the status line says ' + JSON.stringify(text('.npf-said'))
            return true`),
        },
      ],
    },
    {
      name: 'made: the plan could not be made',
      route: '/new',
      states: ['empty'],
      scopes: ['new-project-made', 'new-project-sent', 'new-project-failed'],
      steps: MAKE_WITH_REQUEST,
      assertions: [
        {
          name: 'the card says the plan could not be made in the words the server gave, as an alert, and Open the project opens the team page now',
          expr: confirmation(`
            const said = card.querySelector('.npf-said')
            if (!said || said.getAttribute('role') !== 'alert') return 'the failure is not an alert: ' + JSON.stringify(text('.npf-said'))
            if (text('.npf-said') !== 'The plan could not be made: The planner could not read the folder, so no plan was made.') return 'the status line says ' + JSON.stringify(text('.npf-said'))
            if (open.disabled) return 'Open the project still waits for a plan that failed'
            if (text('#npf-open-why') !== 'No project was made, so this opens the team page.') return 'the hint says ' + JSON.stringify(text('#npf-open-why'))
            if (org) return 'See it in Agent Org is offered with no project'
            return true`),
        },
      ],
    },
    {
      name: 'made: no first request',
      route: '/new',
      states: ['empty'],
      scopes: ['new-project-made'],
      steps: [{ type: { into: { role: 'textbox', name: 'Untitled project' }, text: 'Pilates studio' } }, { click: { role: 'button', name: 'Create project' } }],
      assertions: [
        {
          name: 'a project made with no request says nothing about a plan: no status line, no hint, no promises, and Open the project opens the team at once',
          expr: confirmation(`
            if (open.disabled) return 'Open the project waits for a plan that was never asked for'
            if (card.querySelector('.npf-said')) return 'a status line is shown: ' + JSON.stringify(text('.npf-said'))
            if (card.querySelector('#npf-open-why')) return 'a hint is shown: ' + JSON.stringify(text('#npf-open-why'))
            if (card.querySelector('.npf-promises')) return 'promises are listed for a request that was not made'
            if (card.querySelector('.npf-echo')) return 'a request is echoed that was not written'
            if (org) return 'See it in Agent Org is offered with no project'
            return true`),
        },
      ],
    },
    // ---- the Session view of a chat that used tools (the golden Claude transcript), conversation and raw
    { name: 'company chat session, conversation', route: '/', states: ['full'], steps: [{ click: { role: 'button', name: 'Session' } }] },
    { name: 'company chat session, raw', route: '/', states: ['full'], steps: [{ click: { role: 'button', name: 'Session' } }, { click: { role: 'button', name: 'Raw' } }] },
    // the same Session view when there is no Claude session to show (the empty fixtures' transcript says `no_turn_yet`): the panel's honest sentence, drawn alone
    {
      name: 'company chat session, no session yet',
      route: '/',
      states: ['empty'],
      // a first-run server shows the welcome card over the page: "Not now" closes it for this load and writes nothing ("Got it" would POST)
      steps: [{ click: { role: 'button', name: 'Not now' } }, { click: { role: 'button', name: 'Session' } }],
      assertions: [
        {
          name: 'the Session panel says in one sentence that the chat has not started a Claude session yet: no skeleton, no error, no turns',
          expr: `(() => {
            const panel = document.querySelector('section[aria-label="Claude session"]')
            if (!panel) return 'the Session panel is not open'
            const said = (panel.querySelector('.as-msg')?.textContent ?? '').replace(/\\s+/g, ' ').trim()
            if (said !== 'This chat has not started a Claude session yet.') return 'the panel says ' + JSON.stringify(said || panel.textContent.replace(/\\s+/g, ' ').trim().slice(0, 120))
            if (panel.querySelector('.as-skeleton, [role="alert"], .as-turn')) return 'a skeleton, an error or a turn is drawn beside the sentence'
            return true
          })()`,
        },
      ],
    },
    // ---- Team page (a team with a run): the header, the live line, Asha's chat and decision card, an agent's session
    { name: 'header menu open', route: '/team/web-design', states: ['full'], steps: [{ click: { role: 'button', name: 'More actions' } }] },
    { name: 'live line decisions popover open', route: '/team/web-design', states: ['full'], steps: [{ click: { role: 'button', name: 'Waiting for your answer' } }] },
    { name: 'chat with Asha open', route: '/team/web-design', states: ['full'], steps: [{ click: { role: 'button', name: 'Chat with Asha' } }] },
    { name: 'Asha session, conversation', route: '/team/web-design', states: ['full'], steps: [{ click: { role: 'button', name: 'Chat with Asha' } }, { click: { role: 'button', name: 'Session' } }] },
    { name: 'Asha session, raw', route: '/team/web-design', states: ['full'], steps: [{ click: { role: 'button', name: 'Chat with Asha' } }, { click: { role: 'button', name: 'Session' } }, { click: { role: 'button', name: 'Raw' } }] },
    {
      name: 'Asha agent panel open',
      route: '/team/web-design',
      states: ['full'],
      steps: [{ click: { role: 'button', name: 'Asha · Client Lead', contains: true } }],
      // D578: the panel of a function says what it did in numbers, counted from the run's files (the fixture holds 12 charter items, 2 questions, 1 conflict decided)
      assertions: [
        {
          name: 'Identity’s panel holds its three counts as key/value rows, the figure on the right',
          expr: `(() => {
            const rows = Array.from(document.querySelectorAll('.team-ap-facts .agf-row'))
            const said = rows.map((r) => r.textContent.replace(/\\s+/g, ' ').trim())
            if (said.join('|') !== 'Charter items12|Questions to you2|Conflicts decided1') return 'the counts are ' + JSON.stringify(said)
            const bad = rows.find((r) => { const dt = r.querySelector('dt').getBoundingClientRect(); const dd = r.querySelector('dd').getBoundingClientRect(); return dd.left < dt.right - 1 || Math.abs((dd.top + dd.bottom) / 2 - (dt.top + dt.bottom) / 2) > 8 })
            return bad ? 'a figure is not to the right of its label on one line: ' + bad.textContent : true
          })()`,
        },
      ],
    },
    // D579: the Agent view is a PAGE the width of the team page: five function cards (the sentence and the counts of each), then the steps 12 to a page with the shared pager
    {
      name: 'agent view page',
      route: '/team/studio-docs',
      states: ['full'],
      steps: [{ click: { role: 'button', name: 'Agent view' } }],
      assertions: [
        {
          name: 'the page fills the width of the team page with no rail, no centre and no side column beside it',
          expr: `(() => {
            const body = document.querySelector('.team-body')
            const page = document.querySelector('.team-ag')
            if (!page) return 'the Agent view page is not on the page'
            if (!body.classList.contains('is-page')) return 'the body is not the page layout: ' + body.className
            if (document.querySelector('.team-side, .team-rail, .team-main')) return 'a rail, the centre or a side column is still drawn beside the Agent view'
            const bw = body.getBoundingClientRect().width
            const pw = page.getBoundingClientRect().width
            return pw >= bw - 2 ? true : 'the page is ' + Math.round(pw) + 'px wide in a body ' + Math.round(bw) + 'px wide'
          })()`,
        },
        {
          name: 'the five functions come first, each with its sentence, and Identity, Adaptation and Audit carry their counts',
          expr: `(() => {
            const cards = Array.from(document.querySelectorAll('section[aria-labelledby="team-ag-fn"] .team-ag-card'))
            if (cards.map((c) => c.getAttribute('data-agent')).join() !== 'identity,adaptation,priority,coordination,audit') return 'the functions are ' + cards.map((c) => c.getAttribute('data-agent')).join()
            const noAbout = cards.find((c) => !c.querySelector('.team-ag-about')?.textContent.trim())
            if (noAbout) return 'the card of ' + noAbout.getAttribute('data-agent') + ' says nothing of what it is for'
            const rows = (k) => Array.from(cards.find((c) => c.getAttribute('data-agent') === k).querySelectorAll('.agf-row')).map((r) => r.textContent.replace(/\\s+/g, ' ').trim()).join('|')
            if (rows('identity') !== 'Charter items9|Questions to you0|Conflicts decided0') return 'identity says ' + rows('identity')
            if (rows('adaptation') !== 'Workflows planned13|Fixes proposed1|Assumptions0') return 'adaptation says ' + rows('adaptation')
            if (rows('audit') !== 'Sent back1') return 'audit says ' + rows('audit')
            return rows('priority') === '' && rows('coordination') === '' ? true : 'priority or coordination has counts'
          })()`,
        },
        {
          name: 'the steps are 12 to a page with the shared pager, which is on the page and inside it',
          expr: `(() => {
            const steps = document.querySelectorAll('section[aria-labelledby="team-ag-steps"] .team-ag-card').length
            if (steps !== 12) return steps + ' step cards on the first page, not 12'
            const nav = document.querySelector('nav[aria-label="Steps pages"]')
            if (!nav) return 'no pager under the steps'
            const r = nav.getBoundingClientRect()
            const page = document.querySelector('.team-ag').getBoundingClientRect()
            return r.left >= page.left - 1 && r.right <= page.right + 1 ? true : 'the pager is outside the page: ' + Math.round(r.left) + '..' + Math.round(r.right)
          })()`,
        },
      ],
    },
    // ---- Team page with documents (a finished run): a tab per document, the Digest, the viewer with its bar, the Markdown source, the tests view
    { name: 'document tab', route: '/team/studio-docs', states: ['full'], steps: [{ click: { role: 'tab', name: 'PRD' } }] },
    { name: 'document tab, Markdown source and outline', route: '/team/studio-docs', states: ['full'], steps: [{ click: { role: 'tab', name: 'PRD' } }, { click: { role: 'button', name: 'Markdown' } }] },
    { name: 'digest tab', route: '/team/studio-docs', states: ['full'], steps: [{ click: { role: 'tab', name: 'Digest' } }] },
    { name: 'files tab, a document opened with its bar', route: '/team/studio-docs', states: ['full'], steps: [{ click: { role: 'tab', name: 'Files' } }, { click: { role: 'button', name: 'Product requirements', contains: true } }] },
    { name: 'files tab, code opened with its tests strip', route: '/team/studio-docs', states: ['full'], steps: [{ click: { role: 'tab', name: 'Files' } }, { click: { role: 'button', name: 'agent.py', contains: true } }] },
    { name: 'files tab, the tests view', route: '/team/studio-docs', states: ['full'], steps: [{ click: { role: 'tab', name: 'Files' } }, { click: { role: 'button', name: 'Tests', contains: true } }] },
    // ---- Team page with a long result (PAG-11): a log of 600,000 bytes opens on its last page; Prev reads the page before it. The pager sits ABOVE the text box and OUTSIDE every
    // scrolling region, so a long page scrolls inside its box and the pager stays reachable; the page is replaced, never grown: no Show more, no Show all. At 1024px and below this
    // tab is far down the page (the team's crew stacks above it), so "reachable" is measured by scrolling the pager into view and hit-testing it, not by where it is at first paint
    {
      name: 'a long log, the page before the last',
      route: '/team/quarterly-report?tab=result',
      states: ['full'],
      steps: [{ click: { role: 'button', name: 'Prev' } }],
      assertions: [
        {
          name: 'the pager of a result of more than one page can be scrolled into the window and clicked, counts the bytes of its page, and nothing on the page grows in place',
          expr: `(() => {
            const p = document.querySelector('.tr-body .ui-pager')
            if (!p) return 'no pager is shown for a log of 600,000 bytes'
            if (p.closest('.tr-text, .tr-codetext, .tr-table-wrap, .tr-doc')) return 'the pager is inside the region it pages: it would scroll away with the text'
            p.scrollIntoView({ block: 'center' })
            const r = p.getBoundingClientRect()
            if (!(r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth)) return 'the pager scrolled into view is at ' + Math.round(r.left) + ',' + Math.round(r.top) + ' to ' + Math.round(r.right) + ',' + Math.round(r.bottom) + ' in a window ' + window.innerWidth + 'x' + window.innerHeight
            const next = Array.from(p.querySelectorAll('button')).find((b) => b.textContent === 'Next')
            if (!next) return 'the pager has no Next'
            const at = next.getBoundingClientRect()
            const hit = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2)
            if (hit !== next && !next.contains(hit)) return 'Next is covered by ' + (hit ? hit.tagName.toLowerCase() + '.' + String(hit.className) : 'nothing')
            const said = (p.querySelector('.ui-pager-count')?.textContent ?? '').trim()
            if (said !== '100,001–350,000 of 600,000 bytes') return 'the pager counts ' + JSON.stringify(said)
            if (!document.querySelector('.tr-body .tr-text')?.textContent) return 'the page of the log is empty'
            const grows = Array.from(document.querySelectorAll('button')).find((b) => /show (more|all)|the part before/i.test(b.textContent ?? ''))
            return grows ? 'a button that grows the text in place is on the page: ' + grows.textContent.trim() : true
          })()`,
        },
      ],
    },
    // ---- Team page with a built page: the Phone switch, the parts of the page and of the plan
    { name: 'page tab, phone switch on, parts of the page open', route: '/team/bean-there?tab=page', states: ['full'], steps: [{ click: { role: 'button', name: 'Phone' } }, { click: { role: 'button', name: 'Parts of the page5 parts' } }] },
    { name: 'page tab, parts of the plan open', route: '/team/bean-there?tab=page', states: ['full'], steps: [{ click: { role: 'button', name: 'Parts of the plan2 of 5 made' } }] },
    // ---- Project page (a multi-team plan): the header, the live line, a step opened with an agent tag's role card, the agent record, the session
    { name: 'header menu open', route: '/project/prj_0a1b2c3d4e5f', steps: [{ click: { role: 'button', name: 'More actions' } }] },
    { name: 'live line popover open', route: '/project/prj_0a1b2c3d4e5f', steps: [{ click: { role: 'button', name: 'A step is working on “Build the digest”' } }] },
    { name: 'a step opened', route: '/project/prj_0a1b2c3d4e5f', steps: [{ click: { role: 'button', name: 'W-2Build the digest', contains: true } }] },
    // D569: the opened step's story holds the plan's score as a meter with the gate marked, a disclosure of each workflow's score (closed first, 12 to a page) and a result chip on each file it made
    {
      name: 'a step opened, its score and the workflows scored',
      route: '/project/prj_0a1b2c3d4e5f',
      states: ['full'],
      steps: [{ click: { role: 'button', name: 'W-2Build the digest', contains: true } }, { click: { role: 'button', name: 'Each workflow', contains: true } }],
      assertions: [
        {
          name: 'the plan score is a meter with its exact number and the gate on its bar, the workflows are paged 12 to a page, and the files carry Audit’s word',
          expr: `(() => {
            const m = document.querySelector('.aud-run [role="meter"]')
            if (!m) return 'no score meter in the step story'
            if (m.getAttribute('aria-valuenow') !== '0.62') return 'the meter says ' + m.getAttribute('aria-valuenow') + ', the fixture scored 0.62'
            if (!m.querySelector('.aud-gate')) return 'the gate is not marked on the bar'
            const rows = document.querySelectorAll('.aud-row').length
            if (rows !== 12) return rows + ' workflow rows on the first page, not 12'
            if (!document.querySelector('.ss-made .aud-chip')) return 'no result chip on the files the step made'
            return true
          })()`,
        },
      ],
    },
    {
      name: 'agent record dialog open',
      route: '/project/prj_0a1b2c3d4e5f',
      steps: [{ click: { role: 'button', name: 'See everything it did', nth: 0 } }],
      // D578: Identity's record holds what it is for, then its counts, then what it did newest first
      assertions: [
        {
          name: 'the record of Identity says its three counts between what it is for and what it did',
          expr: `(() => {
            const aside = document.querySelector('.ar-aside')
            if (!aside) return 'the record is not open'
            const said = Array.from(aside.querySelectorAll('.ar-facts .agf-row')).map((r) => r.textContent.replace(/\\s+/g, ' ').trim()).join('|')
            if (said !== 'Charter items12|Questions to you2|Conflicts decided1') return 'the counts are ' + JSON.stringify(said)
            const order = Array.from(aside.children).map((c) => c.className.split(' ')[0])
            return order.join() === 'ar-role,ar-about,agf,ar-log' || order.join() === 'ar-role,ar-about,ar-facts,ar-log' ? true : 'the record is ordered ' + order.join()
          })()`,
        },
      ],
    },
    // D578: a card's About is closed until it is clicked, then says what the agent is for
    {
      name: 'a card’s About open',
      route: '/project/prj_0a1b2c3d4e5f',
      steps: [{ click: { role: 'button', name: 'About', nth: 0 } }],
      assertions: [
        {
          name: 'the first card shows its counts and, once About is opened, its sentence; every other About stays closed',
          expr: `(() => {
            const cards = Array.from(document.querySelectorAll('.fs-card'))
            if (cards.length !== 5) return cards.length + ' agent cards, not 5'
            const open = cards.filter((c) => c.querySelector('.fs-about [aria-expanded="true"]'))
            if (open.length !== 1 || open[0] !== cards[0]) return open.length + ' About open'
            const text = cards[0].querySelector('.fs-about-text')?.textContent ?? ''
            if (!text.startsWith('The only agent that talks to you')) return 'the sentence is ' + JSON.stringify(text.slice(0, 40))
            const facts = Array.from(cards[0].querySelectorAll('.fs-facts .agf-row')).length
            return facts === 3 ? true : facts + ' facts on the Identity card, not 3'
          })()`,
        },
      ],
    },
    { name: 'agent record, raw', route: '/project/prj_0a1b2c3d4e5f', steps: [{ click: { role: 'button', name: 'See everything it did', nth: 0 } }, { click: { role: 'button', name: 'Raw' } }] },
    // the Page tab of a plan whose teams (bean-there, studio-site) both made a page: the choice of whose page, and the other team's page
    { name: 'page tab, the other team chosen', route: '/project/prj_0a1b2c3d4e5f?tab=page', states: ['full'], steps: [{ click: { role: 'radio', name: 'studio-site' } }] },
    // the chat is a column beside the work from 981px and a drawer that starts closed below it
    { name: 'identity chat session, conversation', route: '/project/prj_0a1b2c3d4e5f', steps: [{ click: { role: 'button', name: 'Chat with Identity', contains: true }, unless: '.proj-body > .lc' }, { click: { role: 'button', name: 'Session' } }] },
  ],
  /** Per route, checks on the page as it first paints (route -> [{ name, expr }]); an `expr` reads `ctx` ({ theme, width, state }) and passes on `true`. */
  assertions: {
    // XA-1a: the served shell. A team's sidebar link goes to `#/team/<id>` inside `/webui/`, and the page wears the theme chosen before boot
    '/': [
      {
        name: 'the sidebar link of a team is #/team/<id> under /webui/, in the chosen theme',
        expr: `(() => {
          if (ctx.state !== 'full') return true // no team yet: no link to check
          const a = document.querySelector('.projrow[href="#/team/web-design"]')
          if (!a) return 'no sidebar link to #/team/web-design'
          if (location.pathname !== '/webui/') return 'pathname is ' + location.pathname + ', not /webui/'
          const t = document.documentElement.getAttribute('data-theme')
          return t === ctx.theme ? true : 'data-theme is ' + t + ', the theme chosen before boot was ' + ctx.theme
        })()`,
      },
      // V-HERO: the Start heading is one line wherever it fits. "Fits" is measured, not assumed: the heading is cloned with white-space: nowrap and its natural width is compared with
      // the width of the page it sits in (the scroller less its padding). A heading that fits and still wraps is a finding; one that does not fit may wrap (a narrow window, a long project name).
      {
        name: 'the Start heading is one line where it fits',
        expr: `(() => {
          const h = document.querySelector('.start h1')
          if (!h) return 'no Start heading is on the page'
          const page = h.closest('.start')
          if (!page) return 'the heading is not inside the .start page'
          const cs = getComputedStyle(page)
          const room = page.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
          const probe = h.cloneNode(true)
          probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;flex-wrap:nowrap;width:max-content;max-width:none'
          h.parentElement.appendChild(probe)
          const natural = probe.getBoundingClientRect().width
          probe.remove()
          const tops = []
          const walker = document.createTreeWalker(h, NodeFilter.SHOW_TEXT)
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (!n.nodeValue.trim()) continue
            const range = document.createRange()
            range.selectNodeContents(n)
            for (const r of range.getClientRects()) if (r.width > 0 && !tops.some((t) => Math.abs(t - r.top) < 4)) tops.push(r.top)
          }
          const text = h.textContent.replace(/\\s+/g, ' ').trim()
          if (natural <= room && tops.length !== 1) return '"' + text + '" is ' + Math.round(natural) + 'px on one line and the page is ' + Math.round(room) + 'px wide, yet the heading is in ' + tops.length + ' lines'
          return true
        })()`,
      },
    ],
    // ACC-1: first paint of the BUILT app. The Vault opens with every group closed and no note listed; the Library's disclosure starts closed
    '/vault': [
      {
        name: 'the Vault first paints with zero open groups and zero note rows',
        expr: `(() => {
          const tree = document.querySelector('[role="tree"]')
          if (ctx.state === 'full' && !tree) return 'the tree is not on the page'
          if (!tree) return true
          const shown = (e) => e.getClientRects().length > 0
          const open = Array.from(tree.querySelectorAll('[aria-expanded="true"]')).filter(shown).length
          const notes = Array.from(tree.querySelectorAll('.vrow:not(.vgroup)')).filter(shown).length
          const groups = tree.querySelectorAll('.vgroup').length
          if (ctx.state === 'full' && groups === 0) return 'the tree holds no group, so the check proves nothing'
          return open === 0 && notes === 0 ? true : open + ' open group(s) and ' + notes + ' note row(s) at first paint'
        })()`,
      },
    ],
    // ACC-1: a deep link of the BUILT app. `?note=` opens exactly the ancestors of its note (the department, the run, the agent's group: depth less one of them) and nothing else,
    // and marks the note as the current row. Read from the rendered tree: the rows' aria-level says who is whose ancestor, aria-expanded says what is open.
    '/vault?note=departments%2Fweb%2Fruns%2Fr1%2Freport.md': [
      {
        name: 'a Vault deep link opens exactly the ancestors of its note, and marks the note',
        expr: `(() => {
          if (ctx.state !== 'full') return true // the empty server has no note to open
          const tree = document.querySelector('[role="tree"]')
          if (!tree) return 'the tree is not on the page'
          const items = Array.from(tree.querySelectorAll('[role="treeitem"]')).filter((e) => e.getClientRects().length > 0)
          const current = items.filter((e) => e.getAttribute('aria-current') === 'true')
          if (current.length !== 1) return current.length + ' row(s) are marked as the current note, not 1'
          const at = items.indexOf(current[0])
          const level = Number(current[0].getAttribute('aria-level'))
          if (!(level >= 3)) return 'the note is at level ' + level + ': a check of "its ancestors" needs a note under a group of a group'
          const ancestors = []
          for (let i = at - 1, want = level - 1; i >= 0 && want >= 1; i--) {
            if (Number(items[i].getAttribute('aria-level')) === want) {
              ancestors.push(items[i].getAttribute('data-node'))
              want--
            }
          }
          const open = items.filter((e) => e.getAttribute('aria-expanded') === 'true').map((e) => e.getAttribute('data-node'))
          const extra = open.filter((n) => !ancestors.includes(n))
          const missing = ancestors.filter((n) => !open.includes(n))
          if (ancestors.length !== level - 1) return 'found ' + ancestors.length + ' ancestor row(s) for a note at level ' + level
          return extra.length === 0 && missing.length === 0 ? true : 'open groups ' + JSON.stringify(open) + ', ancestors of the note ' + JSON.stringify(ancestors) + ' (too many open: ' + JSON.stringify(extra) + ', not open: ' + JSON.stringify(missing) + ')'
        })()`,
      },
    ],
    '/library': [
      {
        name: 'the Library first paints with its disclosure closed',
        expr: `(() => {
          const heads = Array.from(document.querySelectorAll('.ui-disc-head'))
          if (heads.length === 0) return 'no disclosure on the page'
          const open = heads.filter((h) => h.getAttribute('aria-expanded') !== 'false').length
          return open === 0 ? true : open + ' of ' + heads.length + ' disclosure(s) open at first paint'
        })()`,
      },
    ],
    // The project header keeps its status, its parts and its spend at every width. A rule from the first build hid the whole block below 1180px (the owner at 1024px or 768px saw no
    // status, no parts and no money spent, which deck screen 00 puts in the header); it now takes its own row. Measured in the built app, at the width the audit is at.
    '/project/prj_0a1b2c3d4e5f': [
      {
        name: 'the project header draws its status, its parts and its spend at every width, inside the window',
        expr: `(() => {
          if (ctx.state !== 'full') return true // the empty server has no plan to draw
          const mid = document.querySelector('.ph-mid')
          if (!mid || mid.getClientRects().length === 0) return 'the header status block is not drawn at ' + ctx.width + 'px'
          const text = mid.innerText
          if (!/\\d+ of \\d+ parts/.test(text)) return 'no parts count in ' + JSON.stringify(text)
          if (!/\\$\\d+(\\.\\d+)? of \\$\\d+/.test(text)) return 'no spend in ' + JSON.stringify(text)
          const r = mid.getBoundingClientRect()
          return r.left >= 0 && r.right <= window.innerWidth ? true : 'the block runs outside the window: ' + Math.round(r.left) + ' to ' + Math.round(r.right) + ' of ' + window.innerWidth
        })()`,
      },
    ],
  },
  widths: [1280, 1024, 768],
  themes: ['dark', 'light'],
  /** Viewport height. R9 only judges stages when the viewport is at least `minViewportHeight` tall. */
  height: 800,

  /** Boxes that are not on screen for a sighted user: exempt from every rule. */
  srOnly: '.sr-only, .visually-hidden, .wgsr',
  /** Text that may legitimately contain markdown markers, `null`, `undefined` (raw JSON, code, inputs). */
  rawExempt: 'pre, code, textarea, input, [data-raw], script, style, noscript',

  /** R7: the collapsed sidebar and its badges. */
  rail: { container: '[data-rail]', badge: '.badge-dot', anchor: '.badge-anchor' },
  /** R8: a declared toolbar and its controls; any other flex row with >= 3 controls is a warning. */
  toolbar: { container: '.tb', control: '.ctl', genericControl: 'button, select, input, a, label', minGenericControls: 3 },
  /** R9: elements that must never collapse to nothing. */
  stages: ['canvas', 'svg.wgsvg', '.org-stage-main', '.wgpane', '.vglobal-stage'],
  /** R10: grids of cards whose rows must line up. */
  cardGrids: [
    { card: '.grid > .card', slots: ['.cname', '.cmeta', '.foot-row'] },
    // Settings > Models: the Claude and Codex cards are one height and their On / Make first row (the card's pinned footer) starts at one y
    { card: '.sg-model', slots: ['.sg-model-acts'] },
  ],
  /** R11: bubbles that must not be empty, and the chat message whose only text is its author label. The node drawer's chat is the shared LiveChat
   *  (variant "node"), so its bubbles are these same classes: there is no drawer-only bubble class. */
  bubbles: ['.lc-msg-body', '.md'],
  messages: { message: '.lc-msg', head: '.lc-msg-head', media: 'img, svg, pre, table, video, canvas, ul' },
  /** R14: long text that must be clamped to a line limit unless the reader expanded it. */
  longText: [
    { selector: '.atc-q', maxLines: 6 },
    { selector: '.lc-msg-body', maxLines: 14 },
  ],

  /** R18: the boxes a message is written in (D576). Each one's resting border is told apart from what is behind it and from its own fill by `thresholds.fieldEdgeContrast`.
   *  The chat composer's textarea, the Start and New project composer card, the Asha dialogue's "make" box, the empty team's ask box, the Attention answer box and its
   *  Start-from box, and the one-line answer field of a decision card in the chat. A new box a person writes a message in is listed here, and takes `border: 1px solid var(--field-edge)`. */
  fieldBoxes: ['.lc-area', '.composer', '.npd-make textarea', '.team-ask-box', '.atc-box', '.atc-startfrom textarea', '.dc-input'],

  /** R16: elements that are MEANT to scroll sideways. Any other visible element with `overflow-x: auto|scroll` whose content is wider than
   *  its box is a finding (a row of chips or a card that runs out of its pane and hides the overflow behind a scrollbar). Every entry names
   *  the component and why its sideways scroll is the design; add one only with that reason, never to silence a finding. */
  hscrollers: [
    { selector: 'pre, .md-pre, .msg-code, .as-pre, .rc-pre, .pcx-pre, .tr-text, .tr-code', reason: 'code and plain-text blocks (the Files tab code view included) keep their line breaks and scroll sideways rather than wrap' },
    { selector: '.md-tw, .tr-table-wrap, .logs-table-wrap', reason: 'a table keeps its columns and scrolls sideways inside its own wrapper (a markdown table, a CSV, the logs table)' },
    { selector: '.lc-switch', reason: 'the chat switcher is one row of tabs (flex:none, nowrap) that scrolls sideways in a narrow pane' },
    { selector: '.agent-strip', reason: 'the project page agent strip is one row of agent cards that scrolls sideways (min-width 158px each)' },
    { selector: '.orgcards', reason: 'the Agent Org team strip is ONE horizontal row of team cards by design (workflow-graph.css)' },
    { selector: '.pw-graph', reason: 'the step graph is wider than a narrow pane and scrolls inside its own box' },
    { selector: '.sg-index', reason: 'the settings index becomes one sideways row of links under 900px' },
  ],

  /** R4: what counts as a control. A label inside one of these never wraps when it fits in 40 characters, whatever its word count (a
   *  button that says "Logs & diagnostics" in two lines is a defect; a two-word cap on the rule let it through). */
  controls: 'button, a.btn, .btn, [role="button"], [role="tab"], a.linkbtn, summary',

  /** Thresholds the rules judge with (CSS px unless stated). */
  thresholds: {
    pageScrollTolerance: 1, //          R1
    clipTolerance: 1, //                R2
    viewportTolerance: 1, //            R3
    label: { maxChars: 40, maxWords: 2, maxLines: 1 }, // R4: a label this short never spans 2+ lines
    narrow: { minLines: 3, minEm: 8 }, // R5: text over 3+ lines needs a column at least 8em wide
    iconCentre: 2, //                   R6
    railCentre: 1, //                   R7
    toolbarHeight: 1, //                R8
    minStageHeight: 120, //             R9
    minViewportHeight: 600, //          R9
    cardHeight: 1, //                   R10
    cardSlotTop: 1, //                  R10
    minFontPx: 11, //                   R15
    hscrollTolerance: 1, //             R16
    clipTopTolerance: 1, //            R17
    fieldEdgeContrast: 3, //           R18 (WCAG 1.4.11, non-text contrast of a control's boundary)
  },

  /** Page settling before the DOM is measured. */
  settle: { quietMs: 500, capMs: 8000, afterMs: 250 },
}
