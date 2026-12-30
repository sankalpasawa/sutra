import '../../../styles/settings-engine.css'
import { useState } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { ENGINE_REFUSED, engineBody, engineFile, engineRows, formProblems, formValueOf, refusedFields, saveEngineSettings } from '../../../api/engineSettings'
import type { EngineForm, EngineRow, EngineSettings, FormValue } from '../../../api/engineSettings'
import { failureWords } from '../../../api/settings'
import { SandboxState } from '../../../components/sandbox/SandboxCard'
import { Seg, Select } from '../../../components/ui/controls'
import { Disclosure } from '../../../components/ui/Disclosure'
import { KeyValue } from '../../../components/ui/lists'
import { Nothing } from '../../../components/ui/States'
import { useSandbox } from '../../../hooks/useSandbox'
import { useEngineSettings, useLiveData, useTeams, useWriter } from '../../../hooks/useSettings'
import { fetchAppInfo } from '../../../api/live'
import { useKept } from '../../../lib/keptRequest'
import { CopyIt } from '../CopyIt'
import { headOf, Ready, Said, SaveBar, Setting } from '../../../components/ui/settings'
import { SettingsFrame } from '../../../components/ui/SettingsFrame'
import { EngineField } from './EngineField'
import { belowOf, changeWords, ENGINE_GROUPS, lockedRows, refusedWords, safetyWords, shownIn, storedFrom, strangers } from '../../../lib/engineGroups'
import type { EngineGroup, FieldWords } from '../../../lib/engineGroups'

const WORDS = new Map(ENGINE_GROUPS.flatMap((g) => g.fields.map((f) => [f.field, f] as const)))
const wordsOf = (field: string): FieldWords => WORDS.get(field) ?? { field, label: field }
const isNumber = (r: EngineRow): boolean => ['int', 'float', 'nullint', 'nullfloat'].includes(r.kind)
type Show = 'all' | 'mine'
const NO_CHANGE: EngineForm = {}

/** One group: closed it says how it stands, open it has every setting of it. */
const Group = ({ title, now, open, onOpen, children }: { title: string; now: string; open: boolean; onOpen: (open: boolean) => void; children: ReactNode }): ReactElement => (
  <Disclosure
    className="en-group"
    open={open}
    onOpenChange={onOpen}
    title={
      <>
        <span className="k-t16">{title}</span>
        {!open && <span className="k-t13 k-m k-ell">{now}</span>}
      </>
    }
  >
    {children}
  </Disclosure>
)

/** Settings, Engine: how the teams work. For every team, or what one team has of its own; a change holds from the next run on. */
export function EnginePage(): ReactElement {
  const [scope, setScope] = useKept('settings', 'engine.scope', '')
  const res = useEngineSettings(scope)
  const teams = useTeams()
  const app = useLiveData(fetchAppInfo)
  const sandbox = useSandbox()
  const w = useWriter()
  // what is changed and not saved, as it stands on the page: each scope keeps its own until you save it or take it back, also on another page
  const [typed, setTyped] = useKept<EngineForm>('settings', `engine.${scope}`, NO_CHANGE)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [show, setShow] = useState<Show>('all')
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const settings = res.state.status === 'ready' ? res.state.data : null

  const reset = (): void => {
    setTyped(NO_CHANGE)
    setErrors({})
  }
  const put = (field: string, value: FormValue): void => {
    setTyped((t) => ({ ...t, [field]: value }))
    setErrors(({ [field]: _gone, ...rest }) => rest)
    if (w.note) w.say('info', '')
  }
  const form: EngineForm = Object.fromEntries(Object.entries(typed).map(([f, v]) => [f, typeof v === 'string' ? storedFrom(wordsOf(f), v) : v]))
  const body = settings ? engineBody(settings, form) : { set: {}, unset: [] }
  const problems = settings ? formProblems(settings, form) : {}
  const changed = Object.keys(body.set).length + body.unset.length + Object.keys(problems).length > 0

  /** Each wrong value gets its sentence, and its group opens. */
  const mark = (wrong: Record<string, string>): void => {
    setErrors(wrong)
    setOpen((o) => ({ ...o, ...Object.fromEntries(ENGINE_GROUPS.filter((g) => g.fields.some((f) => wrong[f.field])).map((g) => [g.id, true])) }))
  }
  const save = (): void => {
    if (Object.keys(problems).length > 0) {
      mark(problems)
      return w.say('error', 'One of the values cannot be read. It is marked.')
    }
    void w.run(
      () => saveEngineSettings(scope, body),
      (next) => {
        res.replace(next)
        reset()
        return 'Saved. It holds from the next run on.'
      },
      (err) => {
        const refused = refusedFields(err)
        mark(Object.fromEntries(refused.map((r) => [r.field, refusedWords(wordsOf(r.field), r)])))
        return refused.length > 0 ? 'A value was refused, so nothing is saved. It is marked.' : failureWords(err, 'It could not be saved. Try again.', ENGINE_REFUSED)
      },
    )
  }

  const rows = settings ? engineRows(settings, form) : []
  const byField = new Map(rows.map((r) => [r.field, r]))
  const own = scope ? 'team' : 'all'
  const mine = rows.filter((r) => r.source === own)
  const field = (s: EngineSettings, words: FieldWords, r: EngineRow): ReactElement => (
    <EngineField
      key={r.field}
      row={r}
      words={words}
      value={typed[r.field] ?? (isNumber(r) ? shownIn(words, String(r.value)) : r.value)}
      error={errors[r.field]}
      disabled={w.busy}
      own={r.source === own}
      changed={r.field in body.set}
      put={(v) => put(r.field, v)}
      onBack={() => {
        const below = formValueOf(r.kind, belowOf(s, r.field))
        put(r.field, isNumber(r) ? shownIn(words, String(below)) : below)
      }}
    />
  )
  const group = (s: EngineSettings, g: EngineGroup): ReactElement | null => {
    const fields = g.id === 'answers' ? [...g.fields, ...strangers(rows)] : g.fields
    const there = fields.flatMap((words) => {
      const r = byField.get(words.field)
      return r && (show === 'all' || r.source === own) ? [{ words, r }] : []
    })
    if (there.length === 0) return null
    const now = g.now((f) => {
      const v = byField.get(f)?.value
      return typeof v === 'string' ? shownIn(wordsOf(f), v) : v
    })
    return (
      <Group key={g.id} title={g.title} now={now} open={show === 'mine' || (open[g.id] ?? false)} onOpen={(is) => setOpen((o) => ({ ...o, [g.id]: is }))}>
        <div className="en-fields">{there.map(({ words, r }) => field(s, words, r))}</div>
      </Group>
    )
  }
  const file = engineFile(app.state.status === 'ready' ? app.state.data.dataDir : '')
  const teamList = teams.state.status === 'ready' ? teams.state.data : []
  const n = mine.length
  return (
    <SettingsFrame
      on="Engine"
      {...headOf(res.state, 'The engine settings could not be read.', () => ({
        h1: 'How the teams work.',
        sub: n === 0 ? (scope ? 'This team works as every team does.' : 'It works well as it came. You changed nothing.') : `${scope ? 'This team works as every team does.' : 'It works well as it came.'} You changed ${n === 1 ? 'one thing' : `${n} things`}.`,
      }))}
      tools={
        <>
          <span className="k-t14 k-m">These hold for</span>
          <Select
            small
            width={190}
            label="For which team"
            disabled={w.busy}
            options={[{ value: '', label: 'every team' }, ...teamList.map((t) => ({ value: t.id, label: `${t.name} only` }))]}
            value={scope}
            onChange={(next) => {
              setScope(next)
              setErrors({})
            }}
          />
          <span className="k-gr" />
          <Seg<Show>
            small
            label="Which settings"
            options={[
              { value: 'all', label: 'Everything' },
              { value: 'mine', label: n > 0 ? `What I changed ${n}` : 'What I changed' },
            ]}
            value={show}
            onChange={setShow}
          />
        </>
      }
      foot={
        changed && settings ? (
          <SaveBar busy={w.busy} error={w.note?.tone === 'error' ? w.note.text : undefined} onUndo={reset} onSave={save}>
            {Object.keys(problems).length > 0 ? 'Not saved yet' : changeWords(settings, body)}
          </SaveBar>
        ) : undefined
      }
    >
      <Ready state={res.state} what="the engine settings">
        {(s) =>
          show === 'mine' && n === 0 ? (
            <Nothing left title="You changed nothing here" text="Every setting is as it came. Press Everything to see them all." />
          ) : (
            <div>
              {ENGINE_GROUPS.map((g) => group(s, g))}
              {show === 'all' && (
                <Group title="Safety" now={safetyWords(sandbox.info, s)} open={open.safety ?? false} onOpen={(is) => setOpen((o) => ({ ...o, safety: is }))}>
                  <div className="en-fields">
                    <div className="st-row en-sandbox">
                      <div className="k-gr">
                        <div className="k-t14 k-b5">Closed room</div>
                        <div className="k-t13">
                          <SandboxState sandbox={sandbox} />
                        </div>
                      </div>
                    </div>
                    <Setting label="Locked" hint={<>No page can change these, so no agent can either. They are in <code className="st-code">{file}</code>.</>}>
                      <CopyIt text={file} look="outline">
                        Copy the path
                      </CopyIt>
                    </Setting>
                    <div className="en-locked">
                      <KeyValue width={196} rows={lockedRows(s)} />
                    </div>
                  </div>
                </Group>
              )}
            </div>
          )
        }
      </Ready>
      <Said note={w.note} />
    </SettingsFrame>
  )
}
