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
    { name: 'calm style, questions line open', route: '/', states: ['full'], storage: { 'sutra:start-style': 'calm' }, steps: [{ click: { role: 'button', name: '1 question waits for you' } }] },
    { name: 'project picker open', route: '/', steps: [{ click: { role: 'button', name: 'or pick a project' } }] },
    {
      name: 'project picker with a recent project and a search',
      route: '/',
      states: ['full'],
      storage: { 'sutra:start-recent': '["web-design"]' },
      steps: [{ click: { role: 'button', name: 'or pick a project' } }, { type: { into: { role: 'textbox', name: 'Find a project' }, text: 'sut' } }],
    },
    { name: 'budget menu open', route: '/', steps: [{ click: { role: 'button', name: '$20 budget, default, API price' } }] },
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
  ],
  /** Per route, checks on the page as it first paints (route -> [{ name, expr }]); an `expr` reads `ctx` ({ theme, width, state }) and passes on `true`. */
  assertions: {},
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
    { selector: 'pre, .md-pre, .msg-code, .as-pre, .rc-pre, .pcx-pre, .tr-text', reason: 'code and plain-text blocks keep their line breaks and scroll sideways rather than wrap' },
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
