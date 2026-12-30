import { api } from './client'

/** The newest safe copy in the data folder: when it was made, and how big it is. */
export interface SafeCopy {
  at: string
  bytes: number
}
/** GET and POST /api/ops/backup (sutra_app/ops/api.py): both answer `{last: {at, bytes} | null}`. */
const last = (raw: unknown): SafeCopy | null => (raw as { last?: SafeCopy | null } | null)?.last ?? null
export const fetchSafeCopy = async (): Promise<SafeCopy | null> => last(await api.get('/api/ops/backup'))
export const makeSafeCopy = async (): Promise<SafeCopy | null> => last(await api.post('/api/ops/backup'))
