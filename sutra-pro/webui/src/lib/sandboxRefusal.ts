/** A real run that was refused for want of a ready sandbox says this (sutra_app/engine/llm.py REAL_RUN_REFUSAL_MARK; `__tests__/sandbox-words.test.ts`
 *  compares the two), so the project chat can draw the sandbox card under it (D571). */
export const SANDBOX_REFUSAL_MARK = 'this PC has no sandbox ready'
/** The server's sentences say "sandbox"; every page says "closed room", so that one thing has one name. */
export const closedRoom = (text: string): string => text.replace(/\bsandbox\b/g, 'closed room').replace(/\bSandbox\b/g, 'Closed room')
export const isSandboxRefusal = (text: string): boolean => text.includes(SANDBOX_REFUSAL_MARK)
