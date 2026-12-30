import type { PersonKey } from '../../api/teamRun'

/** Whose step it is: planning, pricing, rulings and the workable check are the Client Lead's, Audit is Nora's. Building (6) shows each
 *  builder's own live line instead. */
export const STEP_PERSON: Record<number, PersonKey> = { 1: 'asha', 2: 'asha', 3: 'asha', 4: 'asha', 5: 'asha', 7: 'nora', 8: 'asha' }

/** The step the run is on, in plain words (the engine's own step names are internal). Step 6, building, has no line of its own: each
 *  builder's live line says what they do. */
export const STEP_WORDS: Record<number, string> = {
  2: 'Planning the work',
  3: 'Pricing the plan',
  4: 'Settling the plan',
  5: 'Opening the parts',
  7: 'Checking the result',
  8: 'Checking it is ready to use',
}
