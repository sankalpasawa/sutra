import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { budgetPresets, fetchUsdBudget, fmtUsd, parseBudget } from '../../api/engineSettings'
import { checkFiles, fileSize } from '../../api/newProject'
import { LIMITS, requestText } from '../../api/recipes'
import type { RecipeDetail } from '../../api/recipes'
import { Button, IconButton } from '../../components/ui/Button'
import { Dialog } from '../../components/ui/Dialog'
import { Disclosure } from '../../components/ui/Disclosure'
import { Icon } from '../../components/ui/Icon'
import { Field, Select } from '../../components/ui/controls'
import type { StartOrder } from './useRecipeStart'
import { asksForFile } from './words'

const NEW = ''
const OWN = 'own'

/** One thing the recipe asks for: a line, or a file that goes along. */
function Answer({ label, value, file, error, onText, onFile }: { label: string; value: string; file: File | null; error?: string; onText: (text: string) => void; onFile: (file: File | null) => void }): ReactElement {
  const pick = useRef<HTMLInputElement>(null)
  const line = <input className="k-in" aria-label={label} aria-invalid={error ? true : undefined} maxLength={LIMITS.blank} value={value} onChange={(e) => onText(e.target.value)} />
  if (!asksForFile(label))
    return (
      <Field label={label} error={error}>
        {line}
      </Field>
    )
  return (
    <Field label={label} error={error}>
      <div className="k-row rc-file">
        {file ? (
          <span className="k-tg k-gr">
            <Icon name="file" size={14} />
            <span className="k-ell">{file.name}</span>
            <span className="k-m">{fileSize(file.size)}</span>
            <span className="k-gr" />
            <IconButton icon="x" small size={12} label={`Take ${file.name} out`} onClick={() => onFile(null)} />
          </span>
        ) : (
          <span className="k-gr">{line}</span>
        )}
        <input
          ref={pick}
          type="file"
          hidden
          tabIndex={-1}
          aria-label={`Choose: ${label}`}
          onChange={(e) => {
            onFile(e.target.files?.[0] ?? file)
            e.target.value = ''
          }}
        />
        <Button onClick={() => pick.current?.click()}>{file ? 'Another' : 'Choose a file'}</Button>
      </div>
    </Field>
  )
}

/** What a recipe needs before it starts: its answers, the project that does it and what that may cost. What the team gets is shown in full, and nothing
 *  goes out before Start. A project that is at work or waits for you (`why`) cannot start one. */
export function StartRecipe({ recipe, projects, home, busy, error, onStart, onClose }: { recipe: RecipeDetail; projects: ReadonlyArray<{ id: string; name: string; why: string }>; home: string; busy: boolean; error: string; onStart: (order: StartOrder) => void; onClose: () => void }): ReactElement {
  const needs = recipe.body.needs
  const [texts, setTexts] = useState(() => needs.map(() => ''))
  const [files, setFiles] = useState<Array<File | null>>(() => needs.map(() => null))
  const [project, setProject] = useState(home)
  const [usual, setUsual] = useState<number | null | undefined>(undefined) // undefined while it is being read, null when it could not be
  const [money, setMoney] = useState('')
  const [own, setOwn] = useState('')
  const [more, setMore] = useState('')
  const [tried, setTried] = useState(false)
  const form = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    setUsual(undefined)
    fetchUsdBudget(project).then(
      (n) => alive && setUsual(n),
      () => alive && setUsual(null),
    )
    return () => {
      alive = false
    }
  }, [project])

  const problems = checkFiles(files.filter((f): f is File => f !== null))
  const problemOf = (file: File | null): string => (file ? problems[files.filter(Boolean).indexOf(file)] : '')
  const answers = needs.map((_, i) => files[i]?.name ?? texts[i].trim())
  const wrong = needs.map((_, i) => problemOf(files[i]) || (tried && !answers[i] ? 'The recipe needs this.' : ''))
  const usd = money === OWN ? parseBudget(own) : money ? Number(money) : null // null is the usual budget
  const noMoney = money === OWN && usd === null
  const to = projects.find((p) => p.id === project)
  const text = requestText(recipe.title, recipe.body, answers.map((a, i) => a || `[${needs[i].label}]`), more)
  const change = <T,>(list: readonly T[], i: number, v: T): T[] => list.map((x, k) => (k === i ? v : x))

  const start = (): void => {
    setTried(true)
    if (answers.some((a) => !a) || problems.some(Boolean) || noMoney) {
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"], .k-field:has([role="alert"]) button')?.focus())
      return
    }
    onStart({ title: recipe.title, text, files: files.filter((f): f is File => f !== null), project: to ?? null, taken: projects.map((p) => p.name), usd: usd === usual ? null : usd })
  }
  return (
    <Dialog
      title={`Start “${recipe.title}”`}
      width={520}
      onClose={onClose}
      foot={
        <>
          <Button look="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button look="primary" disabled={busy || !!to?.why} onClick={start}>
            {busy ? 'Starting' : 'Start'}
          </Button>
        </>
      }
    >
      <div className="k-col rc-start" ref={form}>
        {needs.map((n, i) => (
          <Answer key={i} label={n.label} value={texts[i]} file={files[i]} error={wrong[i]} onText={(t) => setTexts((all) => change(all, i, t))} onFile={(f) => setFiles((all) => change(all, i, f))} />
        ))}
        <div className="rc-two">
          <Field label="Project" error={to?.why ? `${to.name} ${to.why}. Choose another one, or a new project.` : undefined}>
            <Select label="Project" value={project} onChange={setProject} options={[...projects.filter((p) => p.id === home), { id: NEW, name: 'A new project', why: '' }, ...projects.filter((p) => p.id !== home)].map((p) => ({ value: p.id, label: p.why ? `${p.name} (${p.why})` : p.name }))} />
          </Field>
          <Field label="Budget" error={tried && noMoney ? 'An amount from $1 to $10,000, please.' : undefined}>
            <Select label="Budget" disabled={usual === undefined} value={money || String(usual ?? '')} onChange={(v) => setMoney(v)} options={[...(usual == null ? [{ value: '', label: 'Your usual budget' }] : []), ...budgetPresets(usual ?? 20).map((n) => ({ value: String(n), label: fmtUsd(n) })), { value: OWN, label: 'My own amount' }]} />
            {money === OWN && <input className="k-in" inputMode="decimal" autoComplete="off" autoFocus aria-label="Your own amount in dollars" aria-invalid={(tried && noMoney) || undefined} placeholder="$1 to $10,000" value={own} onChange={(e) => setOwn(e.target.value)} />}
          </Field>
        </div>
        <Field
          label={
            <>
              Anything else? <span className="k-m rc-light">You can leave this empty.</span>
            </>
          }
        >
          <textarea className="k-in rc-area" rows={2} maxLength={1000} aria-label="Anything else?" placeholder="Only for this time" value={more} onChange={(e) => setMore(e.target.value)} />
        </Field>
        <Disclosure title="What the team gets" className="rc-gets">
          <p className="k-t13 k-f2 k-wrap">{text}</p>
        </Disclosure>
        {error && (
          <p className="k-t14 k-bad" role="alert">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}
