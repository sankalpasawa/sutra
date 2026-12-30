import { useState, type ReactElement } from 'react'
import { DECIDE_GIVES } from '../../api/startDecide'
import { Chip } from '../../components/ui/Chip'
import { Popover } from '../../components/ui/Popover'
import { Field, Select, Switch } from '../../components/ui/controls'
import type { Section } from '../../api/types'
import type { RunOptions } from './useRunOptions'

/** The quieter choices of a request: what to make, where the project stands in the sidebar, and who decides the small things. */
export function OptionsPick({ options, sections, section, onSection }: { options: RunOptions; sections: ReadonlyArray<Section>; section: string | null; onSection: (id: string | null) => void }): ReactElement {
  const [more, setMore] = useState(false)
  return (
    <Popover label="Options" width={368} align="start" within=".rq" className="pad" trigger={(p) => <Chip icon="sliders" {...p}>Options</Chip>}>
      {() => (
        <>
          <Field label="What to make" error={options.note || undefined}>
            <Select label="What to make" value={options.output} options={options.outputs} disabled={options.busy} onChange={options.setOutput} />
          </Field>
          <Field label="Put it in">
            <Select label="Section" value={section ?? ''} options={[{ value: '', label: 'No section' }, ...sections.map((s) => ({ value: s.id, label: s.name }))]} onChange={(id) => onSection(id || null)} />
          </Field>
          {options.decide !== null && (
            <div className="k-col">
              <Switch label="Decide for me" checked={options.decide} disabled={options.busy} onChange={options.setDecide} />
              <p className="k-t13 k-m op-says">
                {`The team takes its own suggestion and goes on. More money, and anything that goes out, still come to you. ${more ? `${DECIDE_GIVES} ` : ''}`}
                <button type="button" className="k-lk blue" aria-expanded={more} onClick={() => setMore(!more)}>
                  {more ? 'Less' : 'What else it decides'}
                </button>
              </p>
            </div>
          )}
        </>
      )}
    </Popover>
  )
}
