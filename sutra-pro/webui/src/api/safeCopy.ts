import { api } from './client'

/** The newest safe copy in the data folder: when it was made, how big it is, and the command that brings it back. */
export interface SafeCopy {
  at: string
  bytes: number
  restore: string
}
/** GET and POST /api/ops/backup (sutra_app/ops/api.py): both answer `{last: {at, bytes, restore} | null}`. */
const last = (raw: unknown): SafeCopy | null => (raw as { last?: SafeCopy | null } | null)?.last ?? null
export const fetchSafeCopy = async (): Promise<SafeCopy | null> => last(await api.get('/api/ops/backup'))
export const makeSafeCopy = async (): Promise<SafeCopy | null> => last(await api.post('/api/ops/backup'))
