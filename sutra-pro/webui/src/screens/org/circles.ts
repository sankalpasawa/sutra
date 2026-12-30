import type { State } from '../../components/ui/Mark'
import { RING } from '../../three/nest/pack'
import type { NestCircle } from '../../three/nest/circle'
import { NO_SECTION } from './teams'
import type { OrgGroup, OrgTeam } from './teams'

/** The company as circles: every group is a circle that holds its teams, and a team in no section stands by itself. */
export const COMPANY = 'company'
export const groupCircle = (id: string): string => `group:${id}`

const LOUD: readonly State[] = ['ask', 'bad', 'live', 'wait', 'stop', 'next', 'done']
const loudest = (teams: readonly OrgTeam[]): State => LOUD.find((s) => teams.some((t) => t.state === s)) ?? 'next'
export const manyTeams = (n: number): string => (n === 1 ? '1 team' : `${n} teams`)

const team = (t: OrgTeam): NestCircle => ({ id: t.id, name: t.name, tag: '', state: t.state, word: t.word, done: 0, total: 1, files: 0, fileWord: '', part: t.part, open: t.open, news: t.news, kids: [] })
const holding = (id: string, name: string, teams: readonly OrgTeam[], kids: NestCircle[]): NestCircle => {
  const done = teams.filter((t) => t.state === 'done').length
  return { id, name, tag: '', state: loudest(teams), word: manyTeams(teams.length), done, total: teams.length, files: 0, fileWord: '', news: teams.some((t) => t.news), kids }
}

export function companyCircles(groups: readonly OrgGroup[]): NestCircle {
  const named = groups.filter((g) => g.id !== ''), loose = groups.find((g) => g.id === '')?.teams ?? []
  const kids = named.map((g) => holding(groupCircle(g.id), g.name, g.teams, g.teams.map(team)))
  // more circles than fit on one ring lose the picture's middle: then the teams of no section share a circle too
  if (named.length && named.length + loose.length > RING) kids.push(holding(groupCircle(''), NO_SECTION, loose, loose.map(team)))
  else kids.push(...loose.map(team))
  return holding(COMPANY, 'Your company', groups.flatMap((g) => g.teams), kids)
}
