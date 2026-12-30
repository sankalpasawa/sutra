/** "Save as a recipe" on finished work: the draft that the editor opens with. Nothing is saved here. */
import { fetchStanding } from '../../api/org'
import { fetchProjectSnapshot } from '../../api/project'
import { saveAsRecipe } from '../../api/recipes'
import type { RecipeImported } from '../../api/recipes'
import { fetchRunMap } from '../../api/runMap'
import { fetchTeamState } from '../../api/teamRun'
import { buildNest } from '../team/map/nest'
import type { NestNode } from '../team/map/nest'

const OVER = { busy: new Set<string>(), asks: new Set<string>(), live: false }

/** "$5" in a recipe stands for the fifth thing it asks you for: a dollar sign is written twice. */
const plain = (text: string): string => text.replace(/\$(?=[$1-9])/g, '$$$$')

/** The pieces of work that count at the end, in the order of the plan. A kind of work only gathers many of them, so its own stand in its place. */
const stepsOf = (at: NestNode): string[] => at.kids.flatMap((n) => (n.state === 'off' ? [] : n.kind === 'kind' ? stepsOf(n) : [plain(n.name)]))

/** What a finished run of a team did, as a recipe: what it was for, its workflows as the steps, and what was asked for as what the result must be
 *  like. Work that several teams shared is one recipe with the teams as its steps, which the server makes. Every line stays as the run has it; what
 *  a recipe is too small for, the editor says when you save. `run` names an earlier run, which the team may have done alone, before that project. */
export async function draftOfRun(dept: string, name: string, run?: string): Promise<RecipeImported> {
  const plan = (await fetchStanding()).get(dept)?.project?.id
  if (plan && (!run || (await fetchProjectSnapshot(plan)).nodes.some((n) => n.run_id === run))) return saveAsRecipe(plan)
  const [map, { state }] = await Promise.all([fetchRunMap(dept, run), fetchTeamState(dept, 0, run)])
  const procedure = map ? stepsOf(buildNest(map, name, OVER).root) : []
  return { title: name, body: { overview: plain(state.goal), procedure, specifications: state.wanted.map(plain), advice: [], forbidden: [], needs: [] }, draft: true }
}
