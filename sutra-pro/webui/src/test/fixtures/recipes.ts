/** Recipes fixtures for TESTS ONLY (src/test/fixtures: never imported from production source). The Recipes hook reads the
 *  network and nothing else; a test serves these through `routeFetch`. Wire-shaped (LiveRecipe), so the same mappers run as
 *  in the app. The four starters are the real ones (sutra_app/orchestrator/recipes_starter.py). */
import type { LiveRecipe, RecipeBody, RecipeKind, RecipeStatus } from '../../api/recipes'

/** One row of GET /api/recipes: RecipeService.list (recipes.py:169-176), the owner's first
 *  (newest change first), then the starters (only when `archived` is off). */
interface LiveRecipeRow {
  id: string
  title: string
  kind: RecipeKind
  status: RecipeStatus
  version: number
  overview: string
  updated_at: string | null
  used: number
  last_used: string | null
}

const NEVER_CHANGE = ['Do not change, create or delete any file in the folder.', 'Do not run anything that changes the folder.']

export const STARTERS: LiveRecipe[] = [
  {
    id: 'starter-review-my-last-commits',
    title: 'Review my last commits',
    body: {
      overview: 'Read the most recent commits in your folder and say what looks wrong or risky. Nothing is changed.',
      procedure: [
        'Look at the last $1 commits in the folder (read only).',
        'For each one, say in a sentence what it changed.',
        'List anything that looks like a bug, a risk or a missing test, with the file and the line.',
        'Give the list with the most serious first.',
      ],
      specifications: ['Read only: this recipe never changes a file.'],
      advice: ['If a commit is too big to follow, say so instead of guessing.'],
      forbidden: NEVER_CHANGE,
      needs: [{ label: 'How many commits to look at (a number, for example 10)' }],
    },
  },
  {
    id: 'starter-weekly-folder-health',
    title: 'Weekly folder health',
    body: {
      overview: 'A short report on how your folder is doing: what changed this week and anything odd.',
      procedure: [
        'List what changed in the last 7 days (read only).',
        'Point out very big files, folders nobody has touched for a long time, and files whose purpose is not clear.',
        'Give three things that would be worth tidying, with the reason for each.',
      ],
      specifications: ['Keep it to one page.'],
      advice: ['Say what is fine too, not only what is wrong.'],
      forbidden: NEVER_CHANGE,
      needs: [],
    },
  },
  {
    id: 'starter-write-release-notes',
    title: 'Write release notes',
    body: {
      overview: 'Turn recent work into short release notes for the people who use the app.',
      procedure: [
        'Read the commits since $1.',
        'Group the changes under New, Better and Fixed.',
        'Write each change as one plain sentence with no jargon and no file names.',
        'Put the notes in a new file called release-notes-draft.md in the folder.',
      ],
      specifications: ['Write for someone who has never seen the code.'],
      advice: ['Leave out changes nobody outside the team would notice.'],
      forbidden: ['Do not change any existing file.', 'Do not overwrite release-notes-draft.md if it is already there: ask first.'],
      needs: [{ label: 'Where to start from (a version, a date or a commit)' }],
    },
  },
  {
    id: 'starter-explain-this-folder',
    title: 'Explain this folder',
    body: {
      overview: 'A plain guide to what is in your folder and how its parts fit together.',
      procedure: [
        'List the main parts of the folder and say in a sentence what each one is for.',
        'Say how the parts depend on each other.',
        'Say how to start it, test it and build it, if the folder says so.',
        'Name the three files someone new should read first.',
      ],
      specifications: ['Every claim names the file it came from.'],
      advice: ['If something is not clear from the files, say so instead of guessing.'],
      forbidden: NEVER_CHANGE,
      needs: [],
    },
  },
].map((s) => ({ ...s, kind: 'starter' as const, status: 'active' as const, version: 1, versions: [], updated_at: null }))

const UPDATE_V3: RecipeBody = {
  overview: 'A short monthly update for investors, from what the folder says happened in $1.',
  procedure: [
    'Read the notes and commits from $1 (read only).',
    'Write three wins, one miss and what comes next, one sentence each.',
    'Add the numbers from metrics.md, with last month beside them.',
    'Put the draft in a new file called update-draft.md.',
  ],
  specifications: ['Under 250 words.', 'Numbers written as figures, never rounded up.'],
  advice: ['A miss said plainly reads better than a miss hidden.'],
  forbidden: ['Do not send anything to anyone.', 'Do not change metrics.md.'],
  needs: [{ label: 'Which month (for example November 2026)' }],
}

const UPDATE_V2: RecipeBody = {
  ...UPDATE_V3,
  overview: 'A monthly update for investors, from what the folder says happened last month.',
  procedure: UPDATE_V3.procedure.map((l) => l.replace('$1', 'last month')),
  specifications: ['Under 400 words.'],
  needs: [],
}

const UPDATE_V1: RecipeBody = { ...UPDATE_V2, advice: [], specifications: [] }

export const OWN: Array<LiveRecipe & { bodies?: Record<number, RecipeBody> }> = [
  {
    id: 'rcp_0a1b2c3d4e5f',
    title: 'Monthly investor update',
    kind: 'own',
    status: 'active',
    version: 3,
    current_version: 3,
    body: UPDATE_V3,
    bodies: { 1: UPDATE_V1, 2: UPDATE_V2, 3: UPDATE_V3 },
    versions: [
      { version: 3, note: 'asks which month', created_at: '2026-11-28T09:12:00Z', sha256: 'c3' },
      { version: 2, note: 'shorter', created_at: '2026-11-14T16:40:00Z', sha256: 'b2' },
      { version: 1, note: 'From Landing page', created_at: '2026-11-02T10:05:00Z', sha256: 'a1' },
    ],
    updated_at: '2026-11-28T09:12:00Z',
    used: 2,
    last_used: '2026-11-29T09:12:00Z',
    last_time: { at: '2026-11-29T09:12:00Z', usd: 6.04, seconds: 1800 },
  },
  {
    id: 'rcp_5f4e3d2c1b0a',
    title: 'Tidy the docs folder',
    kind: 'own',
    status: 'active',
    version: 1,
    current_version: 1,
    body: {
      overview: 'Find what is out of date in docs/ and say what to fix.',
      procedure: ['Read every file in docs/ (read only).', 'List the pages that name a command or a file that no longer exists.'],
      specifications: [],
      advice: [],
      forbidden: NEVER_CHANGE,
      needs: [],
    },
    versions: [{ version: 1, note: 'first version', created_at: '2026-10-20T08:30:00Z', sha256: 'd4' }],
    updated_at: '2026-10-20T08:30:00Z',
  },
  {
    id: 'rcp_9c8b7a6f5e4d',
    title: 'Launch-day checklist',
    kind: 'own',
    status: 'archived',
    version: 2,
    current_version: 2,
    body: {
      overview: 'Walk through the launch list and say what is not ready.',
      procedure: ['Read launch.md.', 'For each line, say ready or not ready, and why.'],
      specifications: [],
      advice: [],
      forbidden: [],
      needs: [],
    },
    versions: [
      { version: 2, note: 'changed', created_at: '2026-09-30T12:00:00Z', sha256: 'f6' },
      { version: 1, note: 'first version', created_at: '2026-09-29T12:00:00Z', sha256: 'e5' },
    ],
    updated_at: '2026-10-01T12:00:00Z',
  },
]

const toRow = (r: LiveRecipe): LiveRecipeRow => ({
  id: r.id,
  title: r.title,
  kind: r.kind,
  status: r.status,
  version: r.current_version ?? r.version,
  overview: r.body.overview ?? '',
  updated_at: r.updated_at,
  used: r.used ?? 0,
  last_used: r.last_used ?? null,
})

/** GET /api/recipes[?archived=1], as the server orders it: the owner's, then the starters (never
 *  with `archived`). */
export function recipeRows(archived: boolean): LiveRecipeRow[] {
  const own = OWN.filter((r) => (r.status === 'archived') === archived).map(toRow)
  return archived ? own : [...own, ...STARTERS.map(toRow)]
}

/** `count` of the owner's recipes, titled `<prefix> 1` .. `<prefix> <count>`, ids `rcp_<12 hex>`; `status` as given. */
export function manyOwnRows(count: number, prefix: string, status: 'active' | 'archived' = 'active'): LiveRecipeRow[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `rcp_${(i + 1).toString(16).padStart(12, status === 'active' ? '0' : 'a')}`,
    title: `${prefix} ${i + 1}`,
    kind: 'own' as const,
    status,
    version: 1,
    overview: `What ${prefix} ${i + 1} does.`,
    updated_at: '2026-11-20T10:00:00Z',
    used: 0,
    last_used: null,
  }))
}

/** The four starters as list rows. */
export const starterRows = (): LiveRecipeRow[] => STARTERS.map(toRow)

/** GET /api/recipes/{id}[?version=n]; null where the server answers 404. */
export function recipeById(id: string, version?: number | null): LiveRecipe | null {
  const starter = STARTERS.find((s) => s.id === id)
  if (starter) return starter
  const own = OWN.find((r) => r.id === id)
  if (!own) return null
  const { bodies, ...recipe } = own
  if (!version || version === recipe.current_version) return recipe
  const body = bodies?.[version]
  return body ? { ...recipe, version, body } : null
}

/** Every read the Recipes page makes for these recipes, by exact `METHOD /path?query`. */
export function recipeReads(): Record<string, object> {
  const table: Record<string, object> = { 'GET /api/recipes': recipeRows(false), 'GET /api/recipes?archived=1': recipeRows(true) }
  for (const r of [...OWN, ...STARTERS]) {
    table[`GET /api/recipes/${r.id}`] = recipeById(r.id) as LiveRecipe
    for (const { version } of r.versions) if (version !== r.current_version) table[`GET /api/recipes/${r.id}?version=${version}`] = recipeById(r.id, version) as LiveRecipe
  }
  return table
}
