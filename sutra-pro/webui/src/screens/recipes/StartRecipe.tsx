import { useEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { budgetPresets, fetchUsdBudget, parseBudget } from '../../api/engineSettings'
import { checkFiles } from '../../api/newProject'
import { fileSize } from '../../lib/words'
import type { Access } from '../../api/newProject'
import { LIMITS, requestText } from '../../api/recipes'
import type { RecipeDetail } from '../../api/recipes'
import { Button, IconButton } from '../../components/ui/Button'
import { Dialog } from '../../components/ui/Dialog'
import { Disclosure } from '../../components/ui/Disclosure'
import { Icon } from '../../components/ui/Icon'
import { Field, Select } from '../../components/ui/controls'
import { useKept } from '../../lib/keptRequest'
import { moneyLimit } from '../../lib/money'
import { answersOf } from './useRecipeStart'
import type { StartOrder } from './useRecipeStart'
import { RecipeFolder } from './RecipeFolder'
import { LOCK, asksForFile, readsFolder } from './words'

const NEW = ''
const OWN = 'own'
const NO_TEXTS: Readonly<Record<string, string>> = {}
const NO_FILES: Readonly<Record<string, File | null>> = {}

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
 *  goes out before Start. A project that is at work or waits for you (`why`) cannot start one. What you filled in is kept until the recipe is
 *  started, also when the window is closed. */
export function StartRecipe({ recipe, projects, home, busy, error, onStart, onClose }: { recipe: RecipeDetail; projects: ReadonlyArray<{ id: string; name: string; why: string }>; home: string; busy: boolean; error: string; onStart: (order: StartOrder) => void; onClose: () => void }): ReactElement {
  const needs = recipe.body.needs
  const box = answersOf(recipe.id)
  const ids = needs.map((n, i) => `${i} ${n.label}`) // an answer belongs to its question: one that was changed since is asked again
  const [saidBy, setSaid] = useKept(box, 'texts', NO_TEXTS)
  const [fileBy, setFileBy] = useKept(box, 'files', NO_FILES)
  const texts = ids.map((id) => saidBy[id] ?? '')
  const files = ids.map((id) => fileBy[id] ?? null)
  const [picked, setProject] = useKept<string | null>(box, 'project', null)
  const project = picked === NEW || projects.some((p) => p.id === picked) ? (picked as string) : home
  const [usual, setUsual] = useState<number | null | undefined>(undefined) // undefined while it is being read, null when it could not be
  const [money, setMoney] = useKept(box, 'money', '')
  const [own, setOwn] = useKept(box, 'own', '')
  const [more, setMore] = useKept(box, 'more', '')
  const [folder, setFolder] = useKept(box, 'folder', '')
  const [access, setAccess] = useKept<Access>(box, 'access', 'edit')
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
  const amounts = [...new Set([...budgetPresets(usual ?? 20), ...(usd !== null && money !== OWN ? [usd] : [])])] // the one you chose is there whatever the project's usual budget is

  const start = (): void => {
    setTried(true)
    if (answers.some((a) => !a) || problems.some(Boolean) || noMoney) {
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"], .k-field:has([role="alert"]) button')?.focus())
      return
    }
    onStart({ recipe: recipe.id, title: recipe.title, text, files: files.filter((f): f is File => f !== null), project: to ?? null, taken: projects.map((p) => p.name), folder: to ? '' : folder.trim(), access: to || !folder.trim() ? null : access, usd: usd === usual ? null : usd })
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
          <Answer key={i} label={n.label} value={texts[i]} file={files[i]} error={wrong[i]} onText={(t) => setSaid((all) => ({ ...all, [ids[i]]: t }))} onFile={(f) => setFileBy((all) => ({ ...all, [ids[i]]: f }))} />
        ))}
        <div className="rc-two">
          <Field label="Project" error={to?.why ? `${to.name} ${to.why}. Choose another one, or a new project.` : undefined}>
            <Select label="Project" value={project} onChange={setProject} options={[...projects.filter((p) => p.id === home), { id: NEW, name: 'A new project', why: '' }, ...projects.filter((p) => p.id !== home)].map((p) => ({ value: p.id, label: p.why ? `${p.name} (${p.why})` : p.name }))} />
          </Field>
          <Field label="Budget" error={tried && noMoney ? 'An amount from $1 to $10,000, please.' : undefined}>
            <Select label="Budget" disabled={usual === undefined} value={money || String(usual ?? '')} onChange={(v) => setMoney(v)} options={[...(usual == null ? [{ value: '', label: 'Your usual budget' }] : []), ...amounts.map((n) => ({ value: String(n), label: moneyLimit(n) })), { value: OWN, label: 'My own amount' }]} />
            {money === OWN && <input className="k-in" inputMode="decimal" autoComplete="off" autoFocus aria-label="Your own amount in dollars" aria-invalid={(tried && noMoney) || undefined} placeholder="$1 to $10,000" value={own} onChange={(e) => setOwn(e.target.value)} />}
          </Field>
        </div>
        {readsFolder(recipe.body) && <RecipeFolder project={to ?? null} folder={folder} access={access} onFolder={setFolder} onAccess={setAccess} />}
        <Field
          label={
            <>
              Anything else? <span className="k-m rc-light">You can leave this empty.</span>
            </>
          }
        >
          <textarea className="k-in rc-area" rows={2} maxLength={1000} aria-label="Anything else?" placeholder="Only for this time" value={more} onChange={(e) => setMore(e.target.value)} />
        </Field>
        {recipe.body.forbidden.length > 0 && <p className="k-t13 k-m">The team is told what it must never do. {LOCK}</p>}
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
