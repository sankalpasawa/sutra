import '../../../styles/settings-models.css'
import { useEffect, useRef } from 'react'
import type { ReactElement } from 'react'
import { useSearchParams } from 'react-router-dom'
import { policyOrder } from '../../../api/models'
import { Failed, Waiting } from '../../../components/ui/States'
import { useCliSetup } from '../../../hooks/useCliSetup'
import { readFailed, useConnectors, useFailed, useModels } from '../../../hooks/useSettings'
import { SettingsFrame } from '../../../components/ui/SettingsFrame'
import { Ready } from '../../../components/ui/settings'
import { MakerCard } from './MakerCard'
import { makersOf, modelsHead } from './modelWords'
import { WorkOrder } from './WorkOrder'

/** Settings, Models: who is here and signed in, how to set one up, who does the work and with which model.
 *  `?install=claude|codex` starts that set-up once: it is where a chat without a model sends you. */
export function ModelsPage(): ReactElement {
  const setup = useCliSetup()
  const connectors = useConnectors()
  const models = useModels()
  useFailed(setup.failed && !setup.status, () => void setup.recheck())
  const [params, setParams] = useSearchParams()
  const asked = params.get('install')
  const started = useRef(false)

  useEffect(() => {
    if (started.current || (asked !== 'claude' && asked !== 'codex') || !setup.status) return
    started.current = true
    const target = setup.status.providers.find((p) => p.name === asked)
    const next = new URLSearchParams(params)
    next.delete('install')
    setParams(next, { replace: true })
    if (target && !(target.installed && target.signedIn) && target.canInstall && target.job?.state !== 'running') setup.begin(asked)
  }, [asked, setup, params, setParams])

  // when a set-up ends, what the connectors say of the maker has changed too
  const wasRunning = useRef(false)
  const { reload } = connectors
  useEffect(() => {
    if (wasRunning.current && !setup.running) void reload()
    wasRunning.current = setup.running
  }, [setup.running, reload])

  const makers = makersOf(setup.status?.providers ?? null, connectors.state.status === 'ready' ? connectors.state.data : null)
  const policy = models.state.status === 'ready' ? models.state.data : null
  const known = setup.status !== null || connectors.state.status === 'ready'
  const lost = setup.failed && !setup.status && connectors.state.status === 'error'
  const head = known ? modelsHead(makers, policy ? policyOrder(policy.policy)[0] : 'claude') : { h1: lost ? 'The models could not be read.' : 'Looking for your models.', sub: undefined }
  const none = known && !makers.some((m) => m.installed && m.signedIn)
  return (
    <SettingsFrame on="Models" h1={head.h1} sub={head.sub}>
      {!known && !lost && <Waiting rows={3} label="Looking for Claude Code and Codex" />}
      {lost && connectors.state.status === 'error' && <Failed left title="Claude Code and Codex did not say how they are." error={connectors.state.error} onRetry={readFailed} />}
      {known && (
        <div className="mk-cards">
          {makers.map((m) => (
            <MakerCard key={m.name} maker={m} setup={setup} needed={none && m.name === 'claude'} onChanged={() => void reload()} />
          ))}
          {setup.note && (
            <p className="k-t13 k-bad" role="alert">
              {setup.note}
            </p>
          )}
        </div>
      )}
      <Ready state={models.state} what="the order of the models" rows={2}>
        {(data) => <WorkOrder data={data} makers={makers} onSaved={models.replace} />}
      </Ready>
    </SettingsFrame>
  )
}
