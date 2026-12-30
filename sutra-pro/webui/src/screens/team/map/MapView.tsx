import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { Button } from '../../../components/ui/Button'
import { Face } from '../../../components/ui/Face'
import { Icon } from '../../../components/ui/Icon'
import { Failed } from '../../../components/ui/States'
import { NestScene } from '../../../three/nest/NestScene'
import type { NestControls } from '../../../three/nest/NestScene'
import { useRun } from '../RunContext'
import { madeCount } from '../files/fileTree'
import { mending } from '../run/standing'
import type { Kind } from '../run/standing'
import { StopCard } from '../run/StopNote'
import { Band } from './Band'
import { FaultCard } from './FaultCard'
import { FilesFar, FilesNear } from './FilesView'
import { TOP, frameOf } from './frame'
import type { Frame } from './frame'
import { MarksKey } from './MarksKey'
import { enter, leave, teamOf, through } from './nest'
import type { Nest } from './nest'
import { Card, Foot, RunCard } from './RunCard'
import { useFiles } from './useFiles'
import { circlesOf, fullName, holds, sentenceOf, workflows } from './words'
import '../../../styles/run-map.css'

/** A run that will not go on by itself. */
const OVER: readonly Kind[] = ['ready', 'stopped', 'crashed', 'signed-out']

/** The Map tab: the run as circles in circles, with its files as diamonds, under the row of the functions that look after it. */
export function MapView(): ReactElement {
  const { nest, mapError, reload } = useRun()
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const measure = (): void => setSize((s) => (s && s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  const frame = useMemo(() => size && frameOf(size.w, size.h), [size])
  return (
    <div className="rm" ref={box}>
      {mapError && !nest ? (
        <div className="rm-none">
          <Failed title="The map of this run could not be read" text={mapError} onRetry={reload} />
        </div>
      ) : (
        frame && (nest ? <Picture nest={nest} frame={frame} /> : <Ring frame={frame} />)
      )}
    </div>
  )
}

/** While the run is read: the circle that the others will lie in. */
function Ring({ frame }: { frame: Frame }): ReactElement {
  const r = fitOf(frame), { inset } = frame
  return <div role="status" aria-label="Loading the map…" className="k-sk rm-ring" style={{ left: inset.left + (frame.W - inset.left - inset.right) / 2 - r, top: TOP + inset.top + (frame.scene - inset.top - inset.bottom) / 2 - r, width: 2 * r, height: 2 * r }} />
}

function Picture({ nest, frame }: { nest: Nest; frame: Frame }): ReactElement {
  const { state, hands, view, go, setHeadline, standing, map, chat, name, run, made: results, teamFiles } = useRun()
  const live = state.status === 'running'
  const busy = useMemo(() => new Set(state.live.map((l) => l.key)), [state.live])
  const plan = live && state.step <= 5 && nest.root.done === 0 && ![...busy].some((k) => nest.byId.has(k))
  // the numbers of the Files tab: it also has the files that no workflow of the record names
  const made = useMemo(() => new Map([...(teamFiles ?? []), [nest.root.id, teamFiles ? [...teamFiles.values()].reduce((a, n) => a + n, 0) : madeCount(nest, results, state)]]), [teamFiles, nest, results, state])
  const tree = useMemo(() => circlesOf(nest.root, hands, plan, made), [nest, hands, plan, made])
  const node = enter(nest, nest.root, view.at), whole = node === nest.root
  const links = useMemo(() => through(nest, node), [nest, node])
  const [listed, setListed] = useState(false)
  const [there, setThere] = useState(false)
  const [away, setAway] = useState(false)
  const controls = useRef<NestControls>(null)

  /* ---- the files of the circle ---- */
  const team = teamOf(node)
  const charter = map?.nodes.find((n) => n.id === (team ? `${team.id}/work:charter` : 'work:charter'))?.file ?? ''
  // a project has one of each team: the first opens, and the others stand around it in the list
  const papers = whole ? (map?.nodes ?? []).filter((n) => n.id.endsWith('/work:charter')).length : 0, paper = papers > 1 ? 'The Charters: the plan of each team, which its workflows read' : 'The Charter: the plan every workflow reads'
  const open = view.through && !whole && !plan && node.kind !== 'team'
  const files = useFiles(open, node, links, tree, frame, charter, listed || !frame.near, go)
  const { laid, picked, far } = files
  const words = useMemo(() => (open ? sentenceOf(node, links, picked) : null), [open, node, links, picked])
  const h1 = words?.h1, sub = words?.sub
  useEffect(() => {
    if (h1 === undefined || sub === undefined) return
    setHeadline({ h1, sub })
    return () => setHeadline(null)
  }, [h1, sub, setHeadline])

  // opened or closed with the keys, the focus goes along
  const closer = useRef<HTMLButtonElement>(null), line = useRef<HTMLButtonElement>(null), byKey = useRef(false), along = useRef(false)
  useEffect(() => {
    if (byKey.current) (open ? closer : line).current?.focus({ preventScroll: true })
    byKey.current = false
  }, [open])
  const shut = useCallback(() => go({ through: false }), [go])
  const onStep = useCallback((id: string) => go({ at: id === nest.root.id ? '' : id, through: false }), [go, nest.root.id])
  // the whole run and a team have more files than lines can show: they stand on their own tab
  const onFiles = useCallback((id: string) => {
    const kind = nest.byId.get(id)?.kind
    if (kind === 'run') go({ tab: 'files', file: '' })
    else if (kind === 'team') go({ tab: 'files', at: id, file: '' })
    else go({ at: id, through: true })
  }, [go, nest])

  // Escape works from anywhere on the page that has no use of its own for it
  const out = leave(node)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const from = e.target as HTMLElement
      if (e.key !== 'Escape' || e.defaultPrevented || from.closest?.('input, textarea, select, [contenteditable], [role="dialog"], [role="menu"]') || document.querySelector('[role="dialog"], [role="menu"]')) return
      if (open) {
        byKey.current = true
        shut()
      } else if (out !== node) {
        along.current = Boolean(from.closest?.('.rm-card'))
        onStep(out.id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, out, node, shut, onStep])

  const asks = standing.kind === 'asks'
  const rest = !open && whole && !away && !listed
  const say = words ? `${words.h1} ${words.sub}` : ''
  const parts = laid && { node, laid, frame, picked, say, onHot: files.setHot, onPick: files.pick, onOpen: (file: string) => go({ tab: 'files', file }), onWalk: files.walk, onFar: () => files.setFar(true) }
  const before = files.before && nest.byId.get(files.before.id)
  const planner = plan && whole, reads = state.step <= 1, doing = state.live.find((l) => l.key === 'adaptation')?.tool
  const mended = whole && live ? mending(nest, hands) : null
  const faulty = mended && !teamOf(mended) ? mended : null // a project of several teams says how each team stands

  return (
    <>
      <Band
        frame={frame}
        nodes={map?.nodes ?? []}
        busy={busy}
        asks={asks}
        plan={plan && busy.has('adaptation')}
        onYou={() => go({ side: 'chat', of: '' })}
        onJob={(of) => go({ side: 'agent', of })}
      />
      {frame.charter && charter && (
        <div className="rm-charter" data-off={!rest || undefined}>
          <svg aria-hidden="true">
            <path d={`M${frame.faces[0]} ${TOP - 4}C${frame.faces[0]! - 14} ${TOP + 86} ${frame.charter.x} ${frame.charter.y - 144} ${frame.charter.x} ${frame.charter.y - 24}`} />
            <path d={`M${frame.charter.x + 18} ${frame.charter.y}H${frame.inset.left + (frame.W - frame.inset.left - frame.inset.right) / 2 - fitOf(frame)}`} />
          </svg>
          <button type="button" tabIndex={rest ? 0 : -1} aria-hidden={!rest || undefined} style={{ left: frame.charter.x, top: frame.charter.y }} title={paper} aria-label={paper} onClick={() => go({ tab: 'files', file: charter })}>
            <svg width={26} height={34} viewBox="-1 -1 26 34" overflow="visible" aria-hidden="true">
              {papers > 1 && <path d="M6-6h15l9 9v23h-24z" />}
              <path d="M0 0h15l9 9v23h-24zM15 0v9h9" />
            </svg>
            <i />
          </button>
        </div>
      )}
      <div className={`rm-scene${listed ? ' listed' : ''}${frame.folded && !open ? ' low' : ''}`} style={{ top: TOP, ...(listed ? { paddingRight: frame.folded ? 0 : frame.inset.right } : {}) }}>
        <NestScene
          tree={tree}
          at={node.id}
          label={plan ? `The plan as circles: ${workflows(nest.root.total)} so far` : `The run as circles. You are in ${fullName(node)}: ${node.done} of ${workflows(node.total)} built`}
          width={frame.W}
          height={frame.scene}
          inset={open && far && !listed ? frame.farInset : frame.inset}
          count={holds(nest.root)}
          about={chat.find((m) => m.who === 'user')?.text}
          plan={plan}
          open={laid?.open}
          onStep={onStep}
          onFiles={(id, key = false) => {
            byKey.current = key
            if (open) files.walk(nest.byId.get(id) ?? node, '')
            else onFiles(id)
          }}
          onShut={shut}
          onThere={setThere}
          onAway={setAway}
          onList={setListed}
          controls={controls}
        />
        <MarksKey words={frame.W >= 960} />
        {parts && (there || listed) && (far ? <FilesFar {...parts} /> : <FilesNear {...parts} />)}
        {open && (
          <>
            {before && (
              <Button look="ghost" icon="back" className="rm-back" onClick={files.back}>
                Back to {before.name}
              </Button>
            )}
            <div className="rm-acts">
              {frame.near && !listed && (
                <Button icon={far ? 'nest' : 'map'} onClick={() => files.setFar(!far)}>
                  {far ? 'Up close' : 'On the whole map'}
                </Button>
              )}
              <Button
                ref={closer}
                icon="x"
                title="Close (Escape)"
                onClick={(e) => {
                  byKey.current = e.detail === 0
                  shut()
                }}
              >
                Close
              </Button>
            </div>
          </>
        )}
        {!open &&
          (planner && reads ? null : planner ? ( // the Chief of Staff reads the request first, as the headline says
            <Card label="The Planner" folded={frame.folded} title="Planner" sub="Plans the work: splits your request into workflows" sign={<span className="rm-mover"><Face kind="adaptation" size={40} state={busy.has('adaptation') ? 'work' : 'idle'} move="thread" /></span>}>
              {doing && <p className="rm-now">Now: {doing}</p>}
              <div className="rm-feet">
                <Foot icon={<Icon name="list" size={12} />} onClick={() => go({ side: 'agent', of: 'adaptation' })}>
                  What it did so far
                </Foot>
              </div>
            </Card>
          ) : whole && standing.kind === 'signed-out' && !run ? (
            <StopCard folded={frame.folded} />
          ) : faulty ? (
            <FaultCard key={faulty.id} node={faulty} folded={frame.folded} />
          ) : (
            <RunCard
              node={node}
              through={links}
              made={made}
              hands={hands}
              over={state.saved !== '' || OVER.includes(standing.kind)}
              ended={state.saved !== '' || standing.kind === 'ready'}
              folded={frame.folded}
              now={Date.now() / 1000}
              filesAt={line}
              along={along}
              onStep={(id, key) => {
                along.current = key
                onStep(id)
              }}
              onLight={(id) => controls.current?.light(id)}
              onFiles={(key) => {
                byKey.current = key
                onFiles(node.id)
              }}
              onAll={(of) => go({ side: 'workflow', of })}
              onAnswer={() => go({ side: 'chat', of: '' })}
            />
          ))}
      </div>
      <span className="sr-only" aria-live="polite">{`${name}: ${fullName(node)}`}</span>
    </>
  )
}

/** The radius of the circle you stand in. */
const fitOf = ({ W, scene, inset }: Frame): number => Math.min(W - inset.left - inset.right, scene - inset.top - inset.bottom) / 2
