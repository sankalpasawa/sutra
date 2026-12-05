/** Client-side mock data for the flat screens.
 *
 *  TODO(chunk-4): replace with the real endpoints once the backend exposes them
 *  (GET /api/projects, /api/projects/:id, /api/library/*, a live Attention count).
 *  Values mirror the concept deck (screens 00/03/04/10). Keep USE_MOCK as the
 *  single switch screens read. */
import type {
  Agent,
  AttentionItem,
  AppInfo,
  ProviderStatus,
  Usage,
  GraphData,
  ProjectDetail,
  Project,
  Section,
  Skill,
  Template,
  VaultNote,
  VaultTreeDept,
} from '../api/types'

export const USE_MOCK = true

export const mockSections: Section[] = [{ id: 'people-hr', name: 'People & HR' }]

export const mockProjects: Project[] = [
  { id: 'gmail-slack', name: 'Gmail to Slack digest agent', status: 'running' },
  { id: 'q3-pricing', name: 'Q3 pricing website', status: 'attention' },
  { id: 'onboarding', name: 'Onboarding flow spec', status: 'idle' },
]

export const mockAttention = 17

/** The owner's cross-project inbox (deck intent: "Everything waiting on you").
 *  Mirrors the three mock projects + their agents so the screen reads true. */
export const mockAttentionItems: AttentionItem[] = [
  {
    id: 'att-approval-q3',
    kind: 'approval',
    projectId: 'q3-pricing',
    projectName: 'Q3 pricing website',
    from: 'Priority',
    worker: 'W-5',
    title: 'Approve $20 budget to fund all 11 workflows',
    detail: 'The plan is estimated at $18.40. Approving starts the build; nothing is spent until you do.',
    waited: '4m',
  },
  {
    id: 'att-decision-q3',
    kind: 'decision',
    projectId: 'q3-pricing',
    projectName: 'Q3 pricing website',
    from: 'Asha',
    title: 'Pick the pricing layout',
    detail: 'Three-tier cards, or a single comparison table? It changes the hero and the CTA.',
    waited: '22m',
  },
  {
    id: 'att-question-gmail',
    kind: 'question',
    projectId: 'gmail-slack',
    projectName: 'Gmail to Slack digest agent',
    from: 'Identity',
    worker: 'W-6',
    title: 'Which Slack channel should the digest post to?',
    waited: '1h',
  },
  {
    id: 'att-blocked-onboarding',
    kind: 'blocked',
    projectId: 'onboarding',
    projectName: 'Onboarding flow spec',
    from: 'Coordination',
    worker: 'W-8',
    title: 'Waiting on your access to read the current onboarding flow',
    detail: 'Grant read access, or paste the steps here and the team continues.',
    waited: '3h',
  },
]

/* ---- settings & logs mocks (shown until the app is served by the backend) ---- */

export const mockProviders: ProviderStatus[] = [
  {
    name: 'claude',
    installed: true,
    version: '2.1.308',
    signedIn: true,
    method: 'subscription',
    detail: 'Signed in',
    health: { state: 'ok' },
    today: { calls: 128, tokens: 184000, usd: 2.14 },
  },
  {
    name: 'codex',
    installed: true,
    version: '0.146.0',
    signedIn: true,
    method: 'ChatGPT',
    detail: 'Signed in with ChatGPT',
    health: { state: 'ok' },
    today: { calls: 12, tokens: 9400, usd: 0 },
  },
]

export const mockUsage: Usage = {
  totals: { calls: 140, usd: 2.14, tokensIn: 150200, tokensOut: 42800 },
  rows: [
    { provider: 'claude', model: 'sonnet', usd: 0.21, tokensIn: 12400, tokensOut: 3200, seconds: 8.4, how: 'live', ok: true },
    { provider: 'claude', model: 'sonnet', usd: 0.18, tokensIn: 9800, tokensOut: 2600, seconds: 6.1, how: 'live', ok: true },
    { provider: 'codex', model: 'gpt-5.6-luna', usd: 0, tokensIn: 2100, tokensOut: 540, seconds: 3.2, how: 'live', ok: true },
  ],
}

export const mockAppInfo: AppInfo = {
  version: '0.9.0',
  schema: 11,
  dataDir: '~/.sutra-pro',
  connector: 'auto',
  engine: 'process',
  offline: false,
}

/** The five function agents (architecture doc), with the General-tab states. */
const AGENTS: Agent[] = [
  { key: 'identity', name: 'Identity', worker: 'W-6', blurb: 'Talks with you, keeps the team on your brief.', state: 'done' },
  { key: 'adaptation', name: 'Adaptation', worker: 'W-4', blurb: 'Planned 11 workflows: research, PRD, HLD, LLD, the agent.', state: 'done' },
  { key: 'priority', name: 'Priority', worker: 'W-5', blurb: 'Priced it and funded all 11 within $20.', state: 'done' },
  { key: 'coordination', name: 'Coordination', worker: 'W-8', blurb: 'Running W-8 Slack message. 7 done, 3 waiting.', state: 'working' },
  { key: 'audit', name: 'Audit', worker: 'W-9', blurb: 'Checking W-7 sorting against the LLD and its tests.', state: 'working' },
]

const gmailSlack: ProjectDetail = {
  id: 'gmail-slack',
  name: 'Gmail to Slack digest agent',
  breadcrumb: 'Pulse · MailToSlack',
  type: 'agent',
  status: 'Building',
  statusTone: 'building',
  partsDone: 7,
  partsTotal: 11,
  spent: 9.8,
  budget: 20,
  agents: AGENTS,
  files: [
    { id: 'prd', name: 'agent_prd.md', group: 'documents', meta: 'W-3 · Audit 0.91' },
    { id: 'hld', name: 'agent_hld.md', group: 'documents', meta: 'W-4 · 0.88' },
    { id: 'lld', name: 'agent_lld.md', group: 'documents', meta: 'W-5 · 0.90' },
    { id: 'research', name: 'research.md', group: 'documents', meta: 'W-1 · 0.86' },
    { id: 'agentpy', name: 'agent.py', group: 'code', meta: 'being built' },
    { id: 'tests', name: 'Tests', group: 'code', meta: '9 so far' },
    { id: 'reqs', name: 'requirements.txt', group: 'code', meta: 'W-9 · 0.95' },
    { id: 'fetched', name: 'What the agent fetched', group: 'results', meta: 'Not run yet' },
  ],
  doc: {
    id: 'prd',
    title: 'Agent product requirements',
    version: 'W-3',
    byline: 'Version 8 · written by W-3 · checked by Audit',
    check: 'Passed · 0.9',
    sections: [
      {
        heading: 'Problem',
        body: [
          'Important email threads go quiet and nobody follows them to closure. Pulse finds mail in five team mailboxes that still needs a real reply, and helps the lead follow it up.',
        ],
      },
      {
        heading: 'Users',
        body: ['The lead gets the digest. Mailbox owners: their mail is read, and they receive nothing from Pulse.'],
      },
      {
        heading: 'Must never do',
        body: ['Reply to, forward, label or delete any email. Message anyone except the lead.'],
      },
    ],
  },
  work: [
    {
      label: 'Research',
      atoms: [
        { n: '01', title: 'Research Gmail read-only access', worker: 'Dev', state: 'done' },
        { n: '02', title: 'Research Slack lookup and one direct message', worker: 'Dev', state: 'done' },
      ],
    },
    {
      label: 'Design documents',
      atoms: [
        { n: '03', title: 'Product requirements (PRD)', worker: 'Mira', state: 'done' },
        { n: '04', title: 'High-level design (HLD)', worker: 'Kabir', state: 'done' },
        { n: '05', title: 'Low-level design (LLD)', worker: 'Kabir', state: 'done' },
      ],
    },
    {
      label: 'The agent',
      atoms: [
        { n: '06', title: 'Gmail reading in agent.py', worker: 'Dev', state: 'done' },
        { n: '07', title: 'Sorting and the digest', worker: 'Dev', state: 'done' },
        { n: '08', title: 'Slack message and main flow', worker: 'Dev', state: 'working' },
        { n: '09', title: 'requirements.txt', worker: 'Dev', state: 'todo' },
      ],
    },
  ],
  chat: {
    who: 'Identity',
    blurb: 'Talks with you, keeps the team on your brief',
    messages: [
      {
        id: 'm1',
        role: 'user',
        text: 'Build an agent that reads my Gmail and sends me a short digest on Slack: what needs me, who is waiting, and anything urgent.',
      },
      {
        id: 'm2',
        role: 'agent',
        text: 'Got it. I wrote a charter with 12 must-haves. Adaptation planned 11 workflows and Priority funded them within $20. You can watch each agent above.',
      },
    ],
    log: [],
  },
  asha: {
    who: 'Asha',
    blurb: 'Waiting for you',
    messages: [
      {
        id: 'a1',
        role: 'user',
        text: 'Build an agent that reads my Gmail and sends me a short digest on Slack: what needs me, who is waiting, and anything urgent.',
      },
      {
        id: 'a2',
        role: 'agent',
        text: "Here's the plan: 11 parts, $20. Dev researches, Kabir and Mira write the PRD, HLD and LLD, Dev builds, Nora checks.",
      },
    ],
    log: [
      { id: 'l1', text: 'Kabir finished the PRD, HLD and LLD' },
      { id: 'l2', text: 'Dev built agent.py and its tests' },
      { id: 'l3', text: 'Nora checked 10 parts: 8 passed, 2 went back for fixes' },
    ],
    decision: {
      title: 'The same problem came back twice. How should we finish?',
      options: [
        { title: 'Keep going', detail: 'Add your digest instructions to the plan, save the agent and run it once on your mailbox. More time and money.' },
        { title: 'Leave out the unfinished part', detail: 'You get the 10 finished parts. Nothing more is spent.' },
        { title: 'Finish as it is', detail: 'The work as it is, not saved in your folder and not run.' },
      ],
    },
  },
}

const q3Pricing: ProjectDetail = {
  id: 'q3-pricing',
  name: 'Q3 pricing website',
  breadcrumb: 'Web Design · Q3 pricing',
  type: 'website',
  status: 'Building the plans table',
  statusTone: 'building',
  partsDone: 2,
  partsTotal: 5,
  spent: 7.4,
  budget: 20,
  agents: AGENTS,
  files: [],
  doc: {
    id: 'brief',
    title: 'Pricing page brief',
    version: 'W-7',
    byline: 'Version 2 · written by W-7 · checked by Audit',
    sections: [
      { heading: 'What it is', body: ['A one-page pricing site: a hero, three plans with a highlighted middle tier, and a short FAQ.'] },
    ],
  },
  work: [
    {
      label: 'Design',
      atoms: [
        { n: '01', title: 'Hero and headline', worker: 'Kabir', state: 'done' },
        { n: '02', title: 'Three plan cards', worker: 'Mira', state: 'working' },
      ],
    },
    {
      label: 'Build',
      atoms: [
        { n: '03', title: 'Plan comparison table', worker: 'Dev', state: 'todo' },
        { n: '04', title: 'FAQ and footer', worker: 'Dev', state: 'todo' },
        { n: '05', title: 'Responsive pass', worker: 'Dev', state: 'todo' },
      ],
    },
  ],
  chat: {
    who: 'Identity',
    blurb: 'Keeps the team on your brief',
    messages: [
      { id: 'm1', role: 'user', text: 'A clean pricing page for our new product — three plans, monthly and yearly, a short FAQ.' },
      { id: 'm2', role: 'agent', text: 'Written up as a 5-part plan within $20. The team is on the plans table now; you can watch it fill in on the left.' },
    ],
    log: [],
  },
  asha: {
    who: 'Asha',
    blurb: 'Working with the team',
    messages: [
      { id: 'a1', role: 'user', text: 'A clean pricing page for our new product — three plans, monthly and yearly, a short FAQ.' },
      { id: 'a2', role: 'agent', text: "Here's the plan: 5 parts, $20. Kabir designs, Mira writes, Dev builds, Nora checks it on a laptop and a phone." },
    ],
    log: [
      { id: 'l1', text: 'Kabir finished the hero and handed it to Mira' },
      { id: 'l2', text: 'Mira is laying out the three plans' },
    ],
  },
}

const DETAILS: Record<string, ProjectDetail> = {
  'gmail-slack': gmailSlack,
  'q3-pricing': q3Pricing,
}

/** The detail for a project id (mock). Falls back to the agent example renamed. */
export function projectDetail(id: string | undefined): ProjectDetail {
  if (id && DETAILS[id]) return DETAILS[id]
  const base = mockProjects.find((p) => p.id === id)
  return { ...gmailSlack, id: id ?? gmailSlack.id, name: base?.name ?? gmailSlack.name, breadcrumb: base?.name ?? gmailSlack.breadcrumb }
}

/* ---------------- library (deck screen 10) ---------------- */

export const mockTemplates: Template[] = [
  { id: 't1', type: 'PRD', name: 'Product brief — overview', meta: '14 fields · extends prd/overview@generic', version: 'v3', by: 'W-6 · reused 6×', action: 'extended' },
  { id: 't2', type: 'Website', name: 'Landing hero', meta: '9 fields · extends website/hero@generic', version: 'v2', by: 'W-7 · reused 11×', action: 'reused' },
  { id: 't3', type: 'HLD', name: 'Service architecture', meta: '18 fields · from hld/architecture@generic', version: 'v1', by: 'W-8 · new today', action: 'created' },
  { id: 't4', type: 'PRD', name: 'Pricing page brief', meta: '11 fields · extends prd/overview@generic', version: 'v2', by: 'W-7 · reused 3×', action: 'extended' },
]

export const mockSkills: Skill[] = [
  {
    id: 's1',
    fn: 'payments',
    name: 'Money movement',
    version: 'v2',
    by: 'W-6 · reused 4×',
    action: 'extended',
    rules: [
      { tag: 'always', text: 'confirm amount and recipient before any transfer' },
      { tag: 'ask', text: 'the team lead before moving over the daily cap' },
      { tag: 'never', text: 'hold funds between steps, or skip the receipt' },
    ],
  },
  {
    id: 's2',
    fn: 'build',
    name: 'Product build',
    version: 'v1',
    by: 'W-7 · reused 3×',
    action: 'reused',
    rules: [
      { tag: 'always', text: 'ship a test with every change, and run it before handoff' },
      { tag: 'ask', text: 'before adding a new dependency or service' },
      { tag: 'never', text: 'merge with a failing check' },
    ],
  },
]

/* ---------------- vault (deck screen 11) ----------------
   TODO(chunk-4): replace with the read-only GET /api/vault/* projection
   (tree / doc / links / graph) from the sutra-vault-be session. */

const DEPT_COLOR: Record<string, string> = {
  Payments: '#B3412E',
  'Pricing site': '#3D5A80',
  Onboarding: '#93500E',
}

export const vaultTree: VaultTreeDept[] = [
  {
    dept: 'Payments',
    icon: 'folder',
    agents: [
      { label: 'Identity · W-6', initials: 'ID', color: '#B3412E', notes: [{ id: 'prd-overview', title: 'prd-overview.md' }] },
      { label: 'Audit · W-9', initials: 'AU', color: '#2C6B45', notes: [{ id: 'recon-check', title: 'recon-check.md' }] },
    ],
  },
  {
    dept: 'Pricing site',
    icon: 'folder',
    agents: [
      {
        label: 'Design · W-7',
        initials: 'DS',
        color: '#3D5A80',
        notes: [
          { id: 'landing-hero', title: 'landing-hero.md' },
          { id: 'brand-notes', title: 'brand-notes.md' },
        ],
      },
    ],
  },
  { dept: 'Onboarding', icon: 'folder', collapsed: true, agents: [] },
  { dept: 'Unfiled', icon: 'unfiled', collapsed: true, agents: [] },
]

const prdOverview: VaultNote = {
  id: 'prd-overview',
  title: 'Product brief — overview',
  crumb: 'Payments / Identity · W-6',
  chips: [
    { label: 'PRD', tone: 'type' },
    { label: 'Identity · W-6', tone: 'agent', initials: 'ID', color: '#B3412E' },
    { label: 'run r-241', tone: 'plain' },
    { label: 'v3', tone: 'plain' },
    { label: 'updated 2h ago', tone: 'plain' },
  ],
  lede: "The disbursal service the Payments team is building, in the owner's words. Written by the Identity agent from the charter facts.",
  body: `## What it is
A service that posts approved payouts to vendors on a daily cycle and reconciles them against the bank file the next morning. It fills the generic PRD overview shape, specialised for a money-movement team — see the standing rules in [[money-movement]].

## Who it's for
- Finance ops, who approve and watch the daily run
- Vendors, who receive the payout and a receipt

## How we'll know it works
Every payout traces to its source record, and the morning reconciliation in [[recon-check]] finds no break. The public-facing surface is specified in [[landing-hero]].

#money-movement #q3`,
  links: [
    { id: 'money-movement', title: 'money-movement', note: 'skill · the rules this brief follows' },
    { id: 'recon-check', title: 'recon-check', note: 'Audit · W-9' },
    { id: 'landing-hero', title: 'landing-hero', note: 'Design · W-7' },
  ],
  backlinks: [
    { id: 'hld-architecture', title: 'hld-architecture', note: '"…traces back to [[prd-overview]]"' },
    { id: 'brief-31', title: 'brief-31', note: '"this week picked up [[prd-overview]]"' },
  ],
  graph: {
    nodes: [
      { id: 'prd-overview', label: 'prd-overview', color: '#B3412E', size: 1.3 },
      { id: 'money-movement', label: 'money-movement', color: '#93500E' },
      { id: 'recon-check', label: 'recon-check', color: '#2C6B45' },
      { id: 'landing-hero', label: 'landing-hero', color: '#3D5A80' },
      { id: 'brief-31', label: 'brief-31', color: '#8A8D86', size: 0.85 },
    ],
    edges: [
      { source: 'prd-overview', target: 'money-movement', kind: 'wikilink' },
      { source: 'prd-overview', target: 'recon-check', kind: 'wikilink' },
      { source: 'prd-overview', target: 'landing-hero', kind: 'wikilink' },
      { source: 'prd-overview', target: 'brief-31', kind: 'relation' },
      { source: 'recon-check', target: 'landing-hero', kind: 'relation' },
    ],
  },
}

const VAULT_NOTES: Record<string, VaultNote> = { 'prd-overview': prdOverview }

const NOTE_CREW: Record<string, { crumb: string; kind: string; initials: string; color: string }> = {
  'recon-check': { crumb: 'Payments / Audit · W-9', kind: 'HLD', initials: 'AU', color: '#2C6B45' },
  'landing-hero': { crumb: 'Pricing site / Design · W-7', kind: 'Website', initials: 'DS', color: '#3D5A80' },
  'brand-notes': { crumb: 'Pricing site / Design · W-7', kind: 'note', initials: 'DS', color: '#3D5A80' },
  'money-movement': { crumb: 'Library / Skills', kind: 'skill', initials: 'SK', color: '#93500E' },
  'hld-architecture': { crumb: 'Payments / Adaptation · W-4', kind: 'HLD', initials: 'AD', color: '#93500E' },
  'brief-31': { crumb: 'Unfiled', kind: 'note', initials: 'UN', color: '#8A8D86' },
}

/** One vault note (mock). Fully specified notes come from VAULT_NOTES; everything
 *  a link points at resolves to a minimal generated note so navigation never dead-ends. */
export function vaultNote(id: string): VaultNote {
  const full = VAULT_NOTES[id]
  if (full) return full
  const crew = NOTE_CREW[id] ?? { crumb: 'Unfiled', kind: 'note', initials: '•', color: '#8A8D86' }
  const title = id.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  return {
    id,
    title,
    crumb: crew.crumb,
    chips: [
      { label: crew.kind, tone: 'type' },
      { label: crew.crumb.split(' / ').pop() ?? '', tone: 'agent', initials: crew.initials, color: crew.color },
    ],
    lede: 'A note in the vault — a read-only view of what an agent wrote.',
    body: `## ${title}\nThis note is part of the Payments corpus. It links back to [[prd-overview]] and follows the team's [[money-movement]] rules.`,
    links: [{ id: 'prd-overview', title: 'prd-overview', note: 'Identity · W-6' }],
    backlinks: [],
    graph: {
      nodes: [
        { id, label: id, color: crew.color, size: 1.3 },
        { id: 'prd-overview', label: 'prd-overview', color: '#B3412E' },
        { id: 'money-movement', label: 'money-movement', color: '#93500E' },
      ],
      edges: [
        { source: id, target: 'prd-overview', kind: 'wikilink' },
        { source: id, target: 'money-movement', kind: 'wikilink' },
      ],
    },
  }
}

export const defaultVaultNoteId = 'prd-overview'

/** The whole corpus as one graph (deck screen 11 "Open graph"), clustered by dept. */
export const vaultGlobalGraph: GraphData = {
  nodes: [
    { id: 'prd-overview', label: 'prd-overview', color: DEPT_COLOR.Payments, size: 1.3, group: 'Payments' },
    { id: 'recon-check', label: 'recon-check', color: '#2C6B45', group: 'Payments' },
    { id: 'hld-architecture', label: 'hld-architecture', color: '#93500E', group: 'Payments' },
    { id: 'money-movement', label: 'money-movement', color: '#93500E', group: 'Library' },
    { id: 'landing-hero', label: 'landing-hero', color: DEPT_COLOR['Pricing site'], group: 'Pricing site' },
    { id: 'brand-notes', label: 'brand-notes', color: '#3D5A80', group: 'Pricing site' },
    { id: 'brief-31', label: 'brief-31', color: '#8A8D86', size: 0.85, group: 'Unfiled' },
  ],
  edges: [
    { source: 'prd-overview', target: 'money-movement', kind: 'wikilink' },
    { source: 'prd-overview', target: 'recon-check', kind: 'wikilink' },
    { source: 'prd-overview', target: 'landing-hero', kind: 'wikilink' },
    { source: 'hld-architecture', target: 'prd-overview', kind: 'relation' },
    { source: 'brief-31', target: 'prd-overview', kind: 'relation' },
    { source: 'landing-hero', target: 'brand-notes', kind: 'relation' },
    { source: 'recon-check', target: 'money-movement', kind: 'relation' },
  ],
}

/* ---------------- agent org (deck: the five agents) ---------------- */

export const agentOrgGraph: GraphData = {
  nodes: [
    { id: 'asha', label: 'Asha', color: '#9a4a2f', size: 1.6 },
    { id: 'identity', label: 'Identity', color: '#B3412E', size: 1.2 },
    { id: 'adaptation', label: 'Adaptation', color: '#93500E', size: 1.2 },
    { id: 'priority', label: 'Priority', color: '#3D5A80', size: 1.2 },
    { id: 'coordination', label: 'Coordination', color: '#2B4566', size: 1.2 },
    { id: 'audit', label: 'Audit', color: '#2C6B45', size: 1.2 },
    { id: 'W-6', label: 'W-6', color: '#8A8D86', size: 0.8 },
    { id: 'W-7', label: 'W-7', color: '#8A8D86', size: 0.8 },
    { id: 'W-8', label: 'W-8', color: '#8A8D86', size: 0.8 },
    { id: 'W-9', label: 'W-9', color: '#8A8D86', size: 0.8 },
  ],
  edges: [
    { source: 'asha', target: 'identity' },
    { source: 'asha', target: 'adaptation' },
    { source: 'asha', target: 'priority' },
    { source: 'asha', target: 'coordination' },
    { source: 'asha', target: 'audit' },
    { source: 'identity', target: 'W-6' },
    { source: 'adaptation', target: 'W-7' },
    { source: 'priority', target: 'W-7' },
    { source: 'coordination', target: 'W-8' },
    { source: 'audit', target: 'W-9' },
  ],
}

/** Planets for the Map / solar-system view: the projects orbiting Sutra. */
export const mapPlanets = mockProjects.map((p, i) => ({
  id: p.id,
  label: p.name,
  status: p.status,
  radius: 3.4 + i * 2.2,
  size: 0.5,
  speed: 0.26 - i * 0.05,
}))
