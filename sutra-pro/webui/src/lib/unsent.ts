import { createStore } from './store'

/** A line the owner wrote in a chat, until the chat itself has it. */
export interface UnsentLine {
  key: string
  text: string
  /** To the team at work (`aside`), to the team, which starts to work with it (`team`), to the model of this chat (`ask`: which then changes nothing), or
   *  as a note to one agent. */
  via: 'aside' | 'team' | 'chat' | 'ask' | 'note'
  files?: ReadonlyArray<{ id: string; name: string }>
  send: 'pending' | 'sent' | 'failed'
  serverId?: number
  error?: string
  /** The work it was for had ended: it is the owner's to say where the words go now. */
  over?: boolean
}

/** They stand here and not in the page: a line that did not arrive is still there, with its "Try again", when the owner comes back to the chat. */
const lines = createStore<ReadonlyMap<string, readonly UnsentLine[]>>(new Map())
const NONE: readonly UnsentLine[] = []
export const useUnsent = (chat: string | undefined): readonly UnsentLine[] => lines.use().get(chat ?? '') ?? NONE
export function changeUnsent(chat: string, change: (now: readonly UnsentLine[]) => readonly UnsentLine[]): void {
  lines.set(new Map(lines.get()).set(chat, change(lines.get().get(chat) ?? NONE)))
}
