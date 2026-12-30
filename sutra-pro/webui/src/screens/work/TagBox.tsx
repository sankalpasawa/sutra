import { useId, useState } from 'react'
import type { KeyboardEvent, ReactElement } from 'react'
import { TAGS_PER_ITEM, checkTags, normalizeTag, tagsFromText } from '../../api/work'
import type { WorkItem, WorkTag } from '../../api/work'
import { Icon } from '../../components/ui/Icon'

/** Tags in use that are offered to press. */
const OFFERED = 6

/** The tags of one item: each can be taken away, and a word and Enter adds one. Every change is kept at once; the server has the last word. */
export function TagBox({ item, inUse, onSave }: { item: WorkItem; inUse: readonly WorkTag[]; onSave: (typed: string[]) => Promise<string | null> }): ReactElement {
  const [text, setText] = useState('')
  const [wrong, setWrong] = useState('')
  const [busy, setBusy] = useState(false)
  const saysWrong = useId()

  const save = async (tags: string[]): Promise<boolean> => {
    const refused = checkTags(tags).error
    if (refused) {
      setWrong(refused)
      return false
    }
    setBusy(true)
    setWrong('')
    const problem = await onSave(tags)
    setBusy(false)
    if (problem) setWrong(problem)
    return !problem
  }
  const add = async (typed: string[]): Promise<void> => {
    if (typed.length > 0 && !busy && (await save([...item.tags, ...typed]))) setText('')
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key !== 'Enter' && e.key !== ',') return
    e.preventDefault()
    void add(tagsFromText(text))
  }
  const others = inUse.filter((t) => !item.tags.includes(normalizeTag(t.tag))).slice(0, OFFERED)
  return (
    <>
      {item.tags.length > 0 && (
        <ul className="wk-tags" aria-label="Its tags">
          {item.tags.map((t) => (
            <li key={t} className="k-tg">
              {t}
              <button type="button" aria-label={`Take the tag ${t} away`} disabled={busy} onClick={() => void save(item.tags.filter((x) => x !== t))}>
                <Icon name="x" size={11} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {item.tags.length < TAGS_PER_ITEM && (
        <input
          className="k-in"
          value={text}
          maxLength={300}
          readOnly={busy}
          placeholder="Add a tag, then Enter"
          aria-label="Add a tag"
          aria-invalid={wrong !== '' || undefined}
          aria-describedby={wrong ? saysWrong : undefined}
          onChange={(e) => {
            setText(e.target.value)
            setWrong('')
          }}
          onKeyDown={onKey}
        />
      )}
      {wrong && (
        <p className="k-bad k-t12" role="alert" id={saysWrong}>
          {wrong}
        </p>
      )}
      {text === '' && others.length > 0 && item.tags.length < TAGS_PER_ITEM && (
        <p className="k-t12 k-m wk-offer">
          In use:
          {others.map((t) => (
            <button key={t.tag} type="button" className="k-lk" aria-label={`Add ${t.tag}`} disabled={busy} onClick={() => void add([t.tag])}>
              {t.tag}
            </button>
          ))}
        </p>
      )}
    </>
  )
}
