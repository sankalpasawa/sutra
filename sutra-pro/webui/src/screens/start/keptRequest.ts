/** A first request that did not reach its project yet. The page that made the project keeps it here and the project's own page takes it, files and all:
 *  a file cannot travel in an address. */
export interface KeptRequest {
  text: string
  /** The files that did not arrive. */
  files: File[]
  /** The folder of the project and what the team may do there, in one line. */
  folder: string
}

const kept = new Map<string, KeptRequest>()

export const keepRequest = (project: string, request: KeptRequest): void => void kept.set(project, request)
export const keptRequest = (project: string): KeptRequest | undefined => kept.get(project)
export const dropRequest = (project: string): void => void kept.delete(project)
