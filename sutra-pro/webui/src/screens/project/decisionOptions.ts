/** What an option of an open question says, read from the words the engine wrote it with. The wire gives each option as one string; the
 *  engine marks two things inside it and nothing else:
 *    " (recommended)"   at the end: the option the engine recommends (j2.py P52, D468), which the card highlights
 *    " [adds $Z]"       at the end of a budget question's "continue" option (j2.py:2658): the money a yes adds, which the card says in a line under it
 *  The words the answer posts stay the wire's own string; this only decides what the owner reads. Pure. */
import { raiseFromText } from '../../api/attention'
import { moneyLimit } from '../../lib/money'
import { plainMessage } from '../../lib/addressed'

export interface DecisionOption {
  /** What the owner reads on the button. */
  label: string
  /** One line of what the option does, only when the wire says so and the label does not; '' otherwise. */
  note: string
  /** The engine recommends this one. */
  recommended: boolean
}

const RECOMMENDED = /\s*\(recommended\)\s*$/i
const ADDS_TAIL = / ?\[adds [^\]]*\]$/

export function decisionOption(raw: string): DecisionOption {
  const text = String(raw ?? '')
  const raise = raiseFromText(text)
  // the two marks may come in either order at the end; take each off wherever it stands
  let label = text
  let recommended = false
  for (let i = 0; i < 2; i += 1) {
    if (RECOMMENDED.test(label)) recommended = true
    label = label.replace(RECOMMENDED, '').replace(ADDS_TAIL, '')
  }
  label = plainMessage(label.trim())
  const told = [...label.matchAll(/\$([\d,]*\.?\d+)/g)].some((m) => Number(m[1]!.replace(/,/g, '')) === raise)
  return { label, note: raise !== null && !told ? `Adds ${moneyLimit(raise)} to the budget` : '', recommended }
}
