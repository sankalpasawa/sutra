/* The words for the files a team made, shared by a step's "Files it made" and the Files tab's "What the team made". Pure. */
import type { MadeFile, MadeGroup } from '../../api/agentStory'

export const GROUP_WORD: Record<MadeGroup, string> = { documents: 'Documents', code: 'Code', results: 'Results' }
export const GROUPS: readonly MadeGroup[] = ['documents', 'code', 'results']

/** "W-3", "W-6, W-7, W-8" or "W-1, W-2, W-3 and 2 more": the workflows that wrote the file, as the run recorded them; '' when it recorded none. */
export function makers(f: Pick<MadeFile, 'workflows'>): string {
  const w = f.workflows
  return w.length <= 3 ? w.join(', ') : `${w.slice(0, 3).join(', ')} and ${w.length - 3} more`
}

/** The line under a file's name: who made it, its version, else its path. */
export function madeSub(f: MadeFile): string {
  return [makers(f), f.version ? `version ${f.version}` : ''].filter(Boolean).join(' · ') || f.file
}

/** The files in group order (documents, code, results), each group in the order the run listed it. */
export function inGroups(files: readonly MadeFile[]): MadeFile[] {
  return GROUPS.flatMap((g) => files.filter((f) => f.group === g))
}
