import { useSyncExternalStore } from 'react'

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
const lines = new Map<string, readonly UnsentLine[]>()
const NONE: readonly UnsentLine[] = []
const told = new Set<() => void>()
const watch = (f: () => void): (() => void) => {
  told.add(f)
  return () => void told.delete(f)
}
export const useUnsent = (chat: string | undefined): readonly UnsentLine[] => useSyncExternalStore(watch, () => (chat === undefined ? NONE : (lines.get(chat) ?? NONE)))
export function changeUnsent(chat: string, change: (now: readonly UnsentLine[]) => readonly UnsentLine[]): void {
  lines.set(chat, change(lines.get(chat) ?? NONE))
  told.forEach((f) => f())
}
