/** Client-side mock data for the flat screens.
 *
 *  TODO(chunk-4): replace with the real endpoints once the backend exposes them
 *  (GET /api/projects, /api/projects/:id, /api/library/*, a live Attention count).
 *  Values mirror the concept deck (screens 00/03/04/10). Keep USE_MOCK as the
 *  single switch screens read. */
import type {
  Agent,
  ProjectDetail,
  Project,
  Section,
  Skill,
  Template,
} from '../api/types'

export const USE_MOCK = true

export const mockSections: Section[] = [{ id: 'people-hr', name: 'People & HR' }]

export const mockProjects: Project[] = [
  { id: 'gmail-slack', name: 'Gmail to Slack digest agent', status: 'running' },
  { id: 'q3-pricing', name: 'Q3 pricing website', status: 'attention' },
  { id: 'onboarding', name: 'Onboarding flow spec', status: 'idle' },
]

export const mockAttention = 17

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
