// The layout audit's knobs: which pages, which widths, which selectors, which thresholds. Nothing here measures anything;
// page-audit.mjs reads the selectors, rules.mjs reads the thresholds. A new screen adds a route here, a new component
// class adds a selector here — never a rule.

/** The steps that open the raw session of the chat on the page, from the menu under the name of who answers. */
const OPEN_CHAT_SESSION = [{ click: '.ch-who' }, { click: { role: 'menuitem', name: 'Every word of it', contains: true } }]

export default {
  /** localStorage key the app reads its theme from (src/lib/theme.ts KEY). Set before boot so the theme is exact. */
  themeKey: 'sutra:theme',

  /** Hash routes of the webui (src/App.tsx). */
  routes: [
    '/',
    '/attention',
    '/agent-org',
    '/agent-org?view=list',
    '/agent-org?view=changes',
    '/agent-org?node=web-design',
    '/work',
    '/recipes',
    '/recipes?new=1',
    '/recipes?edit=rcp_00112233aabb',
    '/library',
    '/library?tab=skills',
    '/library?tab=artifacts',
    '/library?tab=artifacts&entry=j2-20261106-032237-632e',
    '/library?tab=skills&entry=write-a-letter-that-arrives',
    '/library?tab=skills&entry=write-a-letter-that-arrives&read=1',
    // a step's story links a library entry: the template opens beside the list, or it says the Library does not list it
    '/library?entry=Template%203%401&tab=templates',
    '/library?entry=Missing%20template%404&tab=templates',
    '/vault',
    '/vault?note=departments%2Fweb%2Fruns%2Fr1%2Freport.md',
    '/vault?view=links&note=departments%2Fweb%2Fruns%2Fr1%2Freport.md',
    '/raw',
    '/settings',
    '/settings?group=usage',
    '/settings?group=workdir',
    '/settings?group=notices',
    '/settings?group=recurring',
    '/settings?group=notes',
    '/settings?group=engine',
    '/settings?group=look',
    '/settings?group=about',
    '/logs',
    '/logs?tab=health',
    '/settings/diagnostics',
    '/settings/diagnostics?run=tsk_00000000b002',
    '/settings/diagnostics?run=tsk_00000000b002&tab=work',
    '/settings/diagnostics?run=tsk_00000000b002&tab=time',
    '/settings/diagnostics?run=tsk_00000000b002&tab=agents',
    '/settings/diagnostics?run=tsk_00000000b002&tab=compare',
    '/settings/diagnostics?run=tsk_00000000b002&tab=record',
    '/new',
    '/chat/cs_org',
    '/chat/cs_org_files',
    '/project/prj_0a1b2c3d4e5f',
    '/project/prj_0a1b2c3d4e5f?tab=page',
    '/team/bean-there?tab=page',
    '/team/web-design',
    '/team/web-design?tab=plan&side=workflow&of=W-3',
    '/team/web-design?tab=plan&side=agent&of=identity',
    '/team/web-design?tab=plan&side=decisions',
    '/team/web-design/knows',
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
    // ---- Start (src/screens/start/*): what each closed control of the request box hides, and the chat beside it
    { name: 'project picker open', route: '/', states: ['full'], steps: [{ click: { role: 'button', name: 'New project' } }] },
    {
      name: 'project picker with a recent project and a search',
      route: '/',
      states: ['full'],
      storage: { 'sutra:start-recent': '["web-design"]' },
      steps: [{ click: { role: 'button', name: 'New project' } }, { type: { into: { role: 'textbox', name: 'Find a project' }, text: 'sut' } }],
    },
    { name: 'budget open', route: '/', states: ['full'], steps: [{ click: { role: 'button', name: '$20 budget' } }] },
    { name: 'options open', route: '/', states: ['full'], steps: [{ click: { role: 'button', name: 'Options' } }] },
    { name: 'company chat open', route: '/', states: ['full'], steps: [{ click: { role: 'button', name: 'Company chat' } }] },
    { name: 'company chat menu open', route: '/?chat=1', states: ['full'], steps: [{ click: '.ch-who' }] },
    // ---- Attention: finished work with a very long title, and the box to start again from it
    {
      name: 'finished row with a long title, start-from form open',
      route: '/attention',
      states: ['full'],
      steps: [{ click: { role: 'button', name: 'Tidy the shared drive', contains: true } }],
    },
    // ---- Work: one piece of work beside the list. Raw chat: what an agent is always told
    { name: 'a piece of work open', route: '/work', states: ['full'], steps: [{ click: '.wk [role="row"] button' }] },
    { name: 'the standing instructions of a call', route: '/raw', states: ['full'], steps: [{ click: { role: 'tab', name: 'Standing instructions' } }] },
    // ---- Agent Org: a team opened from the list, its menu, and the record of one of its five
    { name: 'a team opened from the list', route: '/agent-org?view=list', states: ['full'], steps: [{ click: { text: 'sutra-pulse', within: '.org-list' } }] },
    { name: 'the menu of a team', route: '/agent-org?node=web-design', states: ['full'], steps: [{ click: { role: 'button', name: 'More for sutra-pulse', within: '.rs' } }] },
    {
      name: 'the record of an agent',
      route: '/agent-org?node=web-design',
      states: ['full'],
      steps: [{ click: { role: 'button', name: 'Chief of Staff', contains: true, within: '.rs' } }],
      assertions: [
        {
          name: 'the record of the Chief of Staff is open with what they are for and their two pieces of work',
          expr: `(() => {
            const panel = document.querySelector('.rs .k-side')
            if (!panel || !panel.getAttribute('aria-label').startsWith('Chief of Staff')) return 'the record is not on the page'
            if (!panel.textContent.includes('Keep every decision true to what the client asked for')) return 'what they are for is not in the record'
            const did = panel.querySelectorAll('.org-did > li').length
            return did === 2 ? true : did + ' piece(s) of work listed, the fixture holds 2'
          })()`,
        },
      ],
    },
    // ---- Recipes: what a recipe's menu holds
    { name: 'recipe menu open', route: '/recipes', states: ['full'], steps: [{ click: { role: 'button', name: 'More' } }] },
    { name: 'recipe start open', route: '/recipes', states: ['full'], steps: [{ click: { role: 'button', name: 'Start' } }] },
    // ---- Library: a skill of rules, which has no record of its own, and the menu of a file
    { name: 'a skill with many rules opened', route: '/library?tab=skills', states: ['full'], steps: [{ click: { role: 'button', name: 'Money movement', contains: true } }] },
    { name: 'the menu of a file open', route: '/library?tab=artifacts&entry=j2-20261105-032237-632e', states: ['full'], steps: [{ click: { role: 'button', name: 'More for index.html' } }] },
    // ---- Vault: a run and its notes, a shelf of more than 50 notes, and a search
    { name: 'a run open', route: '/vault', states: ['full'], steps: [{ click: { role: 'treeitem', name: 'Web Design', contains: true } }, { click: { role: 'treeitem', name: 'Take the decisions for me', contains: true } }] },
    {
      name: 'a long shelf open',
      route: '/vault',
      states: ['full'],
      steps: [{ click: { role: 'treeitem', name: 'Library', contains: true } }, { click: { role: 'treeitem', name: 'Templates', contains: true } }],
      assertions: [
        {
          name: 'a shelf of 60 notes draws 50 of them, and a row that brings the others',
          expr: `(() => {
            const notes = document.querySelectorAll('.vt-tree .vt-row.note').length
            if (notes !== 50) return notes + ' notes are drawn, not 50'
            return document.querySelector('.vt-tree [role="treeitem"].more') ? true : 'no row brings the other 10'
          })()`,
        },
      ],
    },
    { name: 'a search with a match', route: '/vault', states: ['full'], steps: [{ type: { into: { role: 'textbox', name: 'Find in every note' }, text: 'site' } }, { wait: 600 }] },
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
    // ---- Sidebar: the strip with its hover peek, the archived projects, a section being renamed, a project's menu, the Find window
    { name: 'collapsed rail with the hover peek open', route: '/team/web-design', states: ['full'], steps: [{ hover: { role: 'navigation', name: 'Projects and sections', at: { x: 2, y: 300 } } }, { wait: 700 }] },
    { name: 'archived projects open', route: '/attention', states: ['full'], steps: [{ click: { role: 'button', name: 'Archived', contains: true } }] },
    { name: 'section menu open', route: '/attention', states: ['full'], steps: [{ click: { role: 'button', name: 'More for section Clients' } }] },
    { name: 'project menu open', route: '/attention', states: ['full'], steps: [{ click: { role: 'button', name: 'More for sutra-pulse' } }] },
    { name: 'a section being renamed', route: '/attention', states: ['full'], steps: [{ click: { role: 'button', name: 'More for section Clients' } }, { click: { role: 'menuitem', name: 'Rename' } }] },
    { name: 'the find window with a match', route: '/attention', states: ['full'], steps: [{ click: { role: 'button', name: 'Find', contains: true } }, { type: { into: { role: 'combobox', name: 'Find anything' }, text: 'sut' } }] },
    // ---- New project: a folder the owner has, and the project that is made while its request was refused
    { name: 'a folder the owner has', route: '/new?folder=%2Fwork%2FPilates%20studio&name=Pilates%20studio&files=24', steps: [] },
    // The only page of the audit that writes: it names the scopes (src/test/fixtures/layout-scopes) that answer POST /api/teams and POST /api/say; no other write is allowed on it
    // or anywhere else (steps.mjs). A request that arrives opens the project at once, so what the box itself draws after Create is the refusal. Empty state only: the page does not
    // depend on the data around it, a first project is made on an empty server, and the full-state shards are already the long ones.
    {
      name: 'made: request refused',
      route: '/new',
      states: ['empty'],
      scopes: ['new-project-made', 'new-project-refused'],
      steps: [
        { type: { into: { role: 'textbox', name: 'Name' }, text: 'Pilates studio' } },
        { type: { into: { role: 'textbox', name: 'What you want' }, text: 'Plan the autumn class timetable and a gentle pricing page.' } },
        { click: { role: 'button', name: 'Create and start' } },
      ],
      assertions: [
        {
          name: 'the page says that the project is made, why the request did not arrive, and offers both ways on',
          expr: `(() => {
            const page = document.querySelector('.nw.held')
            if (!page) return 'the page of a held request is not drawn: Create did not reach it'
            const said = page.textContent.replace(/\\s+/g, ' ')
            for (const words of ['The project is made. Your request did not reach the team.', 'Folder ~/Documents/Sutra Pro/Pilates studio', 'The team is busy with another request.']) if (!said.includes(words)) return JSON.stringify(words) + ' is not on the page: ' + JSON.stringify(said)
            const buttons = Array.from(page.querySelectorAll('.nw-foot button')).map((b) => b.textContent.trim())
            return buttons.join() === 'Open the project,Send it again' ? true : 'the buttons are ' + JSON.stringify(buttons)
          })()`,
        },
      ],
    },
    // ---- the Session view of a chat that used tools (the golden Claude transcript), conversation and raw
    { name: 'company chat session, conversation', route: '/?chat=1', states: ['full'], steps: OPEN_CHAT_SESSION },
    { name: 'company chat session, raw', route: '/?chat=1', states: ['full'], steps: [...OPEN_CHAT_SESSION, { click: { role: 'button', name: 'Raw' } }] },
    // the same Session view when there is no Claude session to show (the empty fixtures' transcript says `no_turn_yet`): the panel's honest sentence, drawn alone
    {
      name: 'company chat session, no session yet',
      route: '/?chat=1',
      states: ['empty'],
      // a first-run server shows the welcome card over the page: "Show this again next time" closes it for this load and writes nothing ("Start" would POST)
      steps: [{ click: { role: 'button', name: 'Show this again next time' } }, ...OPEN_CHAT_SESSION],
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
    // ---- The right column of a run: the menu, the chat, a workflow, somebody of the team and their terminal, and what the team knows
    { name: 'menu of a run open', route: '/team/web-design', states: ['full'], steps: [{ click: { role: 'button', name: 'More for', contains: true } }] },
    { name: 'menu of the chat of a run open', route: '/team/web-design?side=chat', states: ['full'], steps: [{ click: '.ch-who' }] },
    { name: 'session of the chat of a run, conversation', route: '/team/web-design?side=chat', states: ['full'], steps: OPEN_CHAT_SESSION },
    { name: 'session of the chat of a run, raw', route: '/team/web-design?side=chat', states: ['full'], steps: [...OPEN_CHAT_SESSION, { click: { role: 'button', name: 'Raw' } }] },
    { name: 'what a workflow asked, unfolded', route: '/team/web-design?tab=plan&side=workflow&of=W-3', states: ['full'], steps: [{ click: { role: 'button', name: 'What it asked, and told', contains: true } }] },
    {
      name: 'terminal of an agent',
      route: '/team/web-design?tab=plan&side=agent&of=identity',
      states: ['full'],
      steps: [{ click: { role: 'button', name: 'Open in a terminal' } }],
      assertions: [{ name: 'the terminal is open in the column, with the way back', expr: `document.querySelector('.rs .agent-session') && document.querySelector('.rs button[aria-label="Back to Chief of Staff"]') ? true : 'no terminal in the column'` }],
    },
    { name: 'what goes to the model, unfolded', route: '/team/web-design/knows', states: ['full'], steps: [{ click: { role: 'button', name: 'What goes to the model', contains: true } }] },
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
    { name: 'identity chat session, conversation', route: '/project/prj_0a1b2c3d4e5f', steps: [{ click: { role: 'button', name: 'Chat with Identity', contains: true }, unless: '.proj-body > .chat' }, { click: { role: 'button', name: 'Session' } }] },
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
          const h = document.querySelector('.st h1')
          if (!h) return 'no Start heading is on the page'
          const page = h.closest('.st-in')
          if (!page) return 'the heading is not inside the .st-in page'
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
    // ACC-1: first paint of the BUILT app. The Vault opens with every group closed and no note listed
    '/vault': [
      {
        name: 'the Vault first paints with zero open groups and zero note rows',
        expr: `(() => {
          const tree = document.querySelector('[role="tree"]')
          if (ctx.state === 'full' && !tree) return 'the tree is not on the page'
          if (!tree) return true
          const shown = (e) => e.getClientRects().length > 0
          const open = Array.from(tree.querySelectorAll('[aria-expanded="true"]')).filter(shown).length
          const notes = Array.from(tree.querySelectorAll('.vt-row.note')).filter(shown).length
          const groups = tree.querySelectorAll('[aria-expanded]').length
          if (ctx.state === 'full' && groups === 0) return 'the tree holds no group, so the check proves nothing'
          return open === 0 && notes === 0 ? true : open + ' open group(s) and ' + notes + ' note row(s) at first paint'
        })()`,
      },
    ],
    // ACC-1: a deep link of the BUILT app. `?note=` opens exactly the lines above its note (the project and the run) and nothing else,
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
              ancestors.push(items[i].textContent)
              want--
            }
          }
          const open = items.filter((e) => e.getAttribute('aria-expanded') === 'true').map((e) => e.textContent)
          const extra = open.filter((n) => !ancestors.includes(n))
          const missing = ancestors.filter((n) => !open.includes(n))
          if (ancestors.length !== level - 1) return 'found ' + ancestors.length + ' ancestor row(s) for a note at level ' + level
          return extra.length === 0 && missing.length === 0 ? true : 'open groups ' + JSON.stringify(open) + ', ancestors of the note ' + JSON.stringify(ancestors) + ' (too many open: ' + JSON.stringify(extra) + ', not open: ' + JSON.stringify(missing) + ')'
        })()`,
      },
    ],
    // A shelf is a list of rows of one height: a skill's long description stays on its line.
    '/library?tab=skills': [
      {
        name: 'the rows of the skills are all as tall as each other',
        expr: `(() => {
          if (ctx.state !== 'full') return true // nothing is on the shelf
          const tall = Array.from(document.querySelectorAll('.k-tbl [role="row"]')).slice(1).map((r) => Math.round(r.getBoundingClientRect().height))
          if (tall.length === 0) return 'no row on the page'
          return new Set(tall).size === 1 ? true : 'the rows are ' + tall.join(', ') + ' px tall'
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
  srOnly: '.sr-only, .visually-hidden',
  /** Text that may legitimately contain markdown markers, `null`, `undefined` (raw JSON, code, inputs). */
  rawExempt: 'pre, code, textarea, input, [data-raw], script, style, noscript',

  /** R7: the collapsed sidebar and its badges. */
  rail: { container: '[data-rail]', badge: '.badge-dot', anchor: '.badge-anchor' },
  /** R8: a declared toolbar and its controls; any other flex row with >= 3 controls is a warning. */
  toolbar: { container: '.tb', control: '.ctl', genericControl: 'button, select, input, a, label', minGenericControls: 3 },
  /** R9: elements that must never collapse to nothing. */
  stages: ['canvas'],
  /** R10: grids of cards whose rows must line up. */
  cardGrids: [
  ],
  /** R11: bubbles that must not be empty, and the chat message whose only text is the face and the time beside it. Every chat is the one LiveChat, so these are all of them. */
  bubbles: ['.ch-bubble', '.ch-said', '.md'],
  messages: { message: '.ch-msg', head: 'time', media: 'img, svg, pre, table, video, canvas, ul' },
  /** R14: long text that must be clamped to a line limit unless the reader expanded it. */
  longText: [
    { selector: '.ch-bubble', maxLines: 14 },
  ],

  /** R18: the boxes a message is written in (D576). Each one's resting border is told apart from what is behind it and from its own fill by `thresholds.fieldEdgeContrast`.
   *  The box of a chat, and the box of a request (Start, New project, a project that has not begun).
   *  A new box a person writes a message in is listed here, and takes `border: 1px solid var(--field-edge)`. */
  fieldBoxes: ['.ch-write', '.rq'],

  /** R16: elements that are MEANT to scroll sideways. Any other visible element with `overflow-x: auto|scroll` whose content is wider than
   *  its box is a finding (a row of chips or a card that runs out of its pane and hides the overflow behind a scrollbar). Every entry names
   *  the component and why its sideways scroll is the design; add one only with that reason, never to silence a finding. */
  hscrollers: [
    { selector: 'pre, .md-pre, .msg-code, .as-pre, .pcx-pre, .tr-text, .tr-code', reason: 'code and plain-text blocks (the Files tab code view included) keep their line breaks and scroll sideways rather than wrap' },
    { selector: '.md-tw, .tr-table-wrap, .tpl-table-wrap', reason: 'a table keeps its columns and scrolls sideways inside its own wrapper (a markdown table, a CSV, a template page’s tables)' },
    { selector: '.agent-strip', reason: 'the project page agent strip is one row of agent cards that scrolls sideways (min-width 158px each)' },
    { selector: '.pw-graph', reason: 'the step graph is wider than a narrow pane and scrolls inside its own box' },
    { selector: '.rc-parts .k-tabs', reason: 'the parts of a raw call stay one row of tabs on a phone' },
    { selector: '.st-index', reason: 'the settings index becomes one sideways row of links under 900px' },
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
