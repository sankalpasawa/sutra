// The layout audit's knobs: which pages, which widths, which selectors, which thresholds. Nothing here measures anything;
// page-audit.mjs reads the selectors, rules.mjs reads the thresholds. A new screen adds a route here, a new component
// class adds a selector here — never a rule.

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
    '/vault',
    '/vault?note=departments%2Fweb%2Fruns%2Fr1%2Freport.md',
    '/raw',
    '/settings',
    '/logs',
    '/new',
    '/chat/cs_org',
    '/chat/cs_org_files',
    '/project/prj_0a1b2c3d4e5f',
    '/team/bean-there?tab=page',
    '/team/web-design',
    '/team/studio-docs',
  ],
  /** What each fixture state serves: folders under src/test/fixtures, laid over each other in this order (a later folder's URL replaces an earlier one's; see
   *  fixture-server.mjs loadFixtures). `empty` is `full` with the URLs a server answers differently when it has nothing to show. */
  states: { full: ['live'], empty: ['live', 'live-empty'] },
  /** Routes audited ONLY in the empty state (LAYOUT_STATE=empty): screens whose empty state needs an id the full fixtures do not give (a team that has not run yet). */
  emptyRoutes: ['/team/sutra-pulse'],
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
    { name: 'section menu open', route: '/attention', states: ['full'], steps: [{ click: { role: 'button', name: 'More for section Clients' } }] },
    { name: 'project menu open', route: '/attention', states: ['full'], steps: [{ click: { role: 'button', name: 'More for sutra-pulse' } }] },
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
    // ---- the Session view of a chat that used tools (the golden Claude transcript), conversation and raw
    { name: 'company chat session, conversation', route: '/', states: ['full'], steps: [{ click: { role: 'button', name: 'Session' } }] },
    { name: 'company chat session, raw', route: '/', states: ['full'], steps: [{ click: { role: 'button', name: 'Session' } }, { click: { role: 'button', name: 'Raw' } }] },
    // ---- Team page (a team with a run): the header, the live line, Asha's chat and decision card, an agent's session
    { name: 'header menu open', route: '/team/web-design', states: ['full'], steps: [{ click: { role: 'button', name: 'More actions' } }] },
    { name: 'live line decisions popover open', route: '/team/web-design', states: ['full'], steps: [{ click: { role: 'button', name: 'Waiting for your answer' } }] },
    { name: 'chat with Asha open', route: '/team/web-design', states: ['full'], steps: [{ click: { role: 'button', name: 'Chat with Asha' } }] },
    { name: 'Asha session, conversation', route: '/team/web-design', states: ['full'], steps: [{ click: { role: 'button', name: 'Chat with Asha' } }, { click: { role: 'button', name: 'Session' } }] },
    { name: 'Asha session, raw', route: '/team/web-design', states: ['full'], steps: [{ click: { role: 'button', name: 'Chat with Asha' } }, { click: { role: 'button', name: 'Session' } }, { click: { role: 'button', name: 'Raw' } }] },
    { name: 'Asha agent panel open', route: '/team/web-design', states: ['full'], steps: [{ click: { role: 'button', name: 'Asha · Client Lead', contains: true } }] },
    // ---- Team page with documents (a finished run): a tab per document, the Digest, the viewer with its bar, the Markdown source, the tests view
    { name: 'document tab', route: '/team/studio-docs', states: ['full'], steps: [{ click: { role: 'tab', name: 'PRD' } }] },
    { name: 'document tab, Markdown source and outline', route: '/team/studio-docs', states: ['full'], steps: [{ click: { role: 'tab', name: 'PRD' } }, { click: { role: 'button', name: 'Markdown' } }] },
    { name: 'digest tab', route: '/team/studio-docs', states: ['full'], steps: [{ click: { role: 'tab', name: 'Digest' } }] },
    { name: 'files tab, a document opened with its bar', route: '/team/studio-docs', states: ['full'], steps: [{ click: { role: 'tab', name: 'Files' } }, { click: { role: 'button', name: 'Product requirements', contains: true } }] },
    { name: 'files tab, code opened with its tests strip', route: '/team/studio-docs', states: ['full'], steps: [{ click: { role: 'tab', name: 'Files' } }, { click: { role: 'button', name: 'agent.py', contains: true } }] },
    { name: 'files tab, the tests view', route: '/team/studio-docs', states: ['full'], steps: [{ click: { role: 'tab', name: 'Files' } }, { click: { role: 'button', name: 'Tests', contains: true } }] },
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
    // D569: the Files tab's "What the team made" with Audit's word on each file it judged
    {
      name: 'files tab, what the team made open with the results',
      route: '/project/prj_0a1b2c3d4e5f',
      states: ['full'],
      steps: [{ click: { role: 'tab', name: 'Files' } }, { click: { role: 'button', name: 'What the team made', contains: true } }],
      assertions: [
        {
          name: 'each made file Audit judged carries a result chip at the end of its row',
          expr: `(() => {
            const chips = Array.from(document.querySelectorAll('.mf .ft-row .aud-chip'))
            if (chips.length !== 2) return chips.length + ' result chips on the made files, the fixture judged 2'
            const row = chips[0].closest('.ft-row').getBoundingClientRect()
            const c = chips[0].getBoundingClientRect()
            return c.right <= row.right + 1 && c.left >= row.left ? true : 'the chip is outside its row'
          })()`,
        },
      ],
    },
    { name: 'agent record dialog open', route: '/project/prj_0a1b2c3d4e5f', steps: [{ click: { role: 'button', name: 'See everything it did', nth: 0 } }] },
    { name: 'agent record, raw', route: '/project/prj_0a1b2c3d4e5f', steps: [{ click: { role: 'button', name: 'See everything it did', nth: 0 } }, { click: { role: 'button', name: 'Raw' } }] },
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
    { card: '.lib-card', slots: ['.cname', '.cmeta', '.foot-row'] },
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
  },

  /** Page settling before the DOM is measured. */
  settle: { quietMs: 500, capMs: 8000, afterMs: 250 },
}
