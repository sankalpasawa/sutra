import type { ReactElement, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { exportUrl, splitBlanks } from '../../api/recipes'
import type { BlankPart, RecipeDetail } from '../../api/recipes'
import { Button, IconButton } from '../../components/ui/Button'
import { Icon } from '../../components/ui/Icon'
import { Mark } from '../../components/ui/Mark'
import { Menu } from '../../components/ui/Menu'
import { teamRoute } from '../../lib/routes'
import { saveFile } from '../../lib/saveFile'
import { day } from '../../lib/when'
import { NEVER, inSentence, lastTimeWords, sentence, usedWords } from './words'

const Part = ({ title, says, children }: { title: string; says?: string; children: ReactNode }): ReactElement => (
  <section className="k-col rc-part">
    <h3 className="k-t14 k-b6">{title}</h3>
    {children}
    {says && <p className="k-t13 k-m">{says}</p>}
  </section>
)

const textOf = (p: BlankPart | undefined): string => (p?.kind === 'text' ? p.text : '')
/** A line of a recipe, with the name of what is asked for in the place of its number. */
export const Words = ({ text, needs }: { text: string; needs: ReadonlyArray<{ label: string }> }): ReactElement => (
  <>
    {splitBlanks(text).map((p, i, all) =>
      p.kind === 'text' ? (
        p.text
      ) : (
        <span key={i} className="rc-blank" title="You say this when you start it">
          {inSentence(needs[p.n - 1]?.label || `answer ${p.n}`, textOf(all[i - 1]))}
        </span>
      ),
    )}
  </>
)

export interface ReaderActs {
  start: () => void
  change: () => void
  copy: () => void
  versions: () => void
  putAway: () => void
  bringBack: () => void
  /** While an earlier version is read: use it again, or show the one in use. */
  goBack: () => void
  current: () => void
}

/** One recipe, open (`begun`: you began to change it and did not save): what it does, what it asks for, what its result must be like, and what it cost the last time. */
export function RecipeReader({ recipe: r, team, busy, begun, acts }: { recipe: RecipeDetail; team: { id: string; name: string } | null; busy: boolean; begun: boolean; acts: ReaderActs }): ReactElement {
  const { body } = r
  const lines = (items: readonly string[], sign: ReactNode): ReactElement => (
    <ul className="k-col rc-lines">
      {items.map((text, i) => (
        <li key={i}>
          {sign}
          <span className="k-f2 k-wrap">
            <Words text={text} needs={body.needs} />
          </span>
        </li>
      ))}
    </ul>
  )
  const last = lastTimeWords(r.lastTime)
  const old = r.versions.find((v) => v.version === r.shownVersion)
  return (
    <article className="rc-read" aria-label={r.title}>
      {r.readingOld && (
        <div className="k-row k-t14 rc-old" role="status">
          <Icon name="history" size={16} />
          <span className="k-gr">
            This is version {r.shownVersion}
            {old?.createdAt ? `, of ${day(old.createdAt)}` : ''}. Version {r.currentVersion} is in use.
          </span>
          <Button look="ghost" small onClick={acts.current}>
            Show version {r.currentVersion}
          </Button>
          <Button small disabled={busy} onClick={acts.goBack}>
            Go back to this one
          </Button>
        </div>
      )}
      {begun && !r.archived && !r.readingOld && (
        <div className="k-row k-t14 rc-old" role="status">
          <Icon name="pen" size={16} />
          <span className="k-gr">You began to change this recipe. The change is not saved yet, and a start does not have it.</span>
          <Button small onClick={acts.change}>
            Go on with it
          </Button>
        </div>
      )}
      <header className="rc-head">
        <div className="k-gr">
          <h2 className="k-wrap">{r.title}</h2>
          <p className="k-t14 k-m k-wrap">
            {r.origin && (
              <>
                From{' '}
                {team ? (
                  <Link className="k-lk rc-from" to={teamRoute(team.id)}>
                    {team.name}
                  </Link>
                ) : (
                  r.origin
                )}
                .{' '}
              </>
            )}
            {r.kind === 'starter' && 'It came with Sutra. '}
            {sentence(usedWords(r))} {last && sentence(last)}
          </p>
        </div>
        <div className="k-row rc-acts">
          {r.archived ? (
            <Button look="primary" icon="redo" disabled={busy} onClick={acts.bringBack}>
              Bring back
            </Button>
          ) : (
            <Button look="primary" icon="play" disabled={r.readingOld} title={r.readingOld ? `A start uses version ${r.currentVersion}` : undefined} onClick={acts.start}>
              Start
            </Button>
          )}
          {!r.archived &&
            !r.readingOld &&
            (r.kind === 'own' ? (
              <Button icon="pen" onClick={acts.change}>
                Change
              </Button>
            ) : (
              <Button icon="copy" disabled={busy} title="A recipe that came with Sutra stays as it is. Change your own copy of it." onClick={acts.copy}>
                Make a copy
              </Button>
            ))}
          <Menu
            label="More"
            width={232}
            trigger={(p) => <IconButton icon="more" label="More" {...p} />}
            items={[
              r.kind === 'own' && { label: 'Make a copy', icon: 'copy', onPick: acts.copy },
              { label: 'Save as a file', icon: 'download', onPick: () => saveFile(exportUrl(r.id)) },
              r.kind === 'own' && { label: 'Earlier versions', sub: `This is version ${r.currentVersion}`, icon: 'history', onPick: acts.versions },
              ...(r.kind === 'own' && !r.archived ? (['-', { label: 'Put away', icon: 'archive', onPick: acts.putAway }] as const) : []),
            ]}
          />
        </div>
      </header>
      {body.overview && (
        <p className="k-t14 k-f2 k-wrap rc-about">
          <Words text={body.overview} needs={body.needs} />
        </p>
      )}
      <div className="rc-cols">
        <Part title="Steps">
          <ol className="rc-steps">
            {body.procedure.map((text, i) => (
              <li key={i}>
                <span className="k-num k-t13 k-m">{i + 1}</span>
                <span className="k-t14 k-wrap">
                  <Words text={text} needs={body.needs} />
                </span>
              </li>
            ))}
          </ol>
        </Part>
        <div className="k-col rc-aside">
          {body.needs.length > 0 && <Part title="It asks you for">{lines(body.needs.map((n) => n.label), <Mark state="ask" size={15} />)}</Part>}
          {body.specifications.length > 0 && <Part title="The result must be like this">{lines(body.specifications, <Mark state="done" size={15} />)}</Part>}
          {body.advice.length > 0 && <Part title="Good to know">{lines(body.advice, <span className="rc-dot" />)}</Part>}
          {body.forbidden.length > 0 && <Part title="Never do this" says={NEVER}>{lines(body.forbidden, <span className="k-bad rc-sign"><Icon name="x" size={15} /></span>)}</Part>}
        </div>
      </div>
    </article>
  )
}
