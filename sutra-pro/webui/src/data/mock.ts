/** Client-side mock data for the flat screens.
 *
 *  TODO(chunk-4): replace with the real endpoints once the backend exposes them
 *  (GET /api/projects, /api/projects/:id, /api/library/*, a live Attention count).
 *  Values mirror the concept deck (screens 00/03/04/10). Keep USE_MOCK as the
 *  single switch screens read. */
import type {
  AttentionItem,
  AppInfo,
  ProviderStatus,
  Usage,
  GraphData,
  Project,
  Section,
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

/** Planets for the Map / solar-system view: the projects orbiting Sutra. */
export const mapPlanets = mockProjects.map((p, i) => ({
  id: p.id,
  label: p.name,
  status: p.status,
  radius: 3.4 + i * 2.2,
  size: 0.5,
  speed: 0.26 - i * 0.05,
}))
