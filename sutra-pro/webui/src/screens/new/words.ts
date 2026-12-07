/** Words New project says in more than one of its screens (the form, the conversation with Asha, the confirmation). */

/** What the box says while Create works: one line per call it makes (useNewProject.ts `working` steps). */
export const STEP_WORDS = { project: 'Making the project…', files: 'Adding files…', start: 'Sending your request…' } as const

/** A sentence ends with a full stop: the server's own refusals sometimes do not. */
export const withStop = (s: string): string => (/[.!?]$/.test(s) ? s : `${s}.`)
