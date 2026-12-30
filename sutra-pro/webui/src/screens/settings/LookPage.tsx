import '../../styles/settings-look.css'
import { useId } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { Seg, Switch } from '../../components/ui/controls'
import { Face } from '../../components/ui/Face'
import { setMotion, setNarrow, setTextSize, setTheme, useMotion, useMotionPick, useNarrow, useTextSize, useTheme } from '../../lib/theme'
import type { Motion, TextSize, Theme } from '../../lib/theme'
import { Setting } from '../../components/ui/settings'
import { SettingsFrame } from '../../components/ui/SettingsFrame'

const MOTIONS: ReadonlyArray<{ value: Motion | 'system'; label: string }> = [
  { value: 'system', label: 'As the computer' },
  { value: 'all', label: 'All' },
  { value: 'little', label: 'Little' },
  { value: 'none', label: 'None' },
]
const SIZES: ReadonlyArray<{ value: TextSize; label: string }> = [
  { value: 'small', label: 'Small' },
  { value: 'normal', label: 'Normal' },
  { value: 'large', label: 'Large' },
]
const MOVES: Record<Motion, string> = { all: 'and the faces move', little: 'and the faces stand still', none: 'and nothing moves' }

/** The app in small, in one of its two looks: the sidebar, a map, the column at the right. */
const Mini = ({ look }: { look: 'light' | 'dark' }): ReactElement => (
  <svg className={`lk-mini ${look}`} viewBox="0 0 200 120" aria-hidden="true">
    <rect className="bg" width="200" height="120" />
    <path className="line" d="M44 0V120M152 0V120M44 14H200" />
    <circle className="quiet" cx="98" cy="70" r="36" />
    <circle className="strong" cx="98" cy="50" r="11" />
    <circle className="quiet" cx="80" cy="80" r="11" />
    <circle className="quiet" cx="116" cy="80" r="11" />
    <rect className="word" x="54" y="21" width="54" height="5" rx="2" />
    {[14, 24, 34, 50, 60, 70].map((y) => (
      <rect key={y} className="soft" x="8" y={y} width="28" height="3.5" rx="1.5" />
    ))}
    <rect className="press" x="162" y="96" width="28" height="12" rx="3" />
  </svg>
)

function Look({ name, group, value, now, children }: { name: string; group: string; value: Theme; now: Theme; children: ReactNode }): ReactElement {
  return (
    <label className="k-pk lk-pick">
      <span className="lk-art">{children}</span>
      <span className="lk-name">
        <input type="radio" name={group} value={value} checked={now === value} onChange={() => setTheme(value)} />
        <span className="k-b5">{name}</span>
      </span>
    </label>
  )
}

/** Settings, Look: light or dark, how much moves, how large the text is. Each pick holds at once, on this computer. */
export function LookPage(): ReactElement {
  const { theme, effective } = useTheme()
  const motion = useMotion()
  const pick = useMotionPick()
  const size = useTextSize()
  const narrow = useNarrow()
  const group = useId()
  const look = theme === 'system' ? `As the computer, now ${effective}` : effective === 'dark' ? 'Dark' : 'Light'
  return (
    <SettingsFrame on="Look" h1={`${look}, ${MOVES[motion]}.`} sub={`You can also change light and dark with the ${effective === 'dark' ? 'moon' : 'sun'} at the foot of the sidebar, when it is wide.`}>
      <div className="lk-looks" role="radiogroup" aria-label="Light or dark">
        <Look name="Dark" group={group} value="dark" now={theme}>
          <Mini look="dark" />
        </Look>
        <Look name="Light" group={group} value="light" now={theme}>
          <Mini look="light" />
        </Look>
        <Look name="As the computer" group={group} value="system" now={theme}>
          <Mini look="light" />
          <Mini look="dark" />
        </Look>
      </div>
      <div>
        <Setting label="Narrow the sidebar while I watch a run" hint="The map gets the room.">
          <Switch quiet label="Narrow the sidebar while I watch a run" checked={narrow} onChange={setNarrow} />
        </Setting>
        <Setting label="Movement" hint="A face shows what its agent does: it reads, types or waits. Little keeps the faces still and lets nothing slide.">
          <span className="st-end lk-faces">
            <Face kind="audit" size={32} state="work" move="read" title="The Reviewer reads" />
            <Face kind="builder" size={32} state="work" move="type" title="A builder types" />
            <Face kind="identity" size={32} state="wait" move="read" title="The Chief of Staff waits for you" />
          </span>
          <Seg small label="Movement" options={MOTIONS} value={pick} onChange={setMotion} />
        </Setting>
        <Setting label="Size of the text">
          <Seg small label="Size of the text" options={SIZES} value={size} onChange={setTextSize} />
        </Setting>
      </div>
    </SettingsFrame>
  )
}
