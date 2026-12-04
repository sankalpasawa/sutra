import type { ReactElement } from 'react'
import { useNavigate } from 'react-router-dom'
import type { ProjectDetail } from '../../api/types'
import { Icon } from '../../components/ui/Icon'
import { Pill } from '../../components/ui/Pill'
import { ProgressBar } from '../../components/ui/ProgressBar'
import { Avatar, AGENT_COLOR } from '../../components/ui/Avatar'
import { useNeedsYouCount } from '../../hooks/useNeedsYouCount'

export function ProjectHeader({
  detail,
  onToggleChat,
  chatOpen,
}: {
  detail: ProjectDetail
  onToggleChat?: () => void
  chatOpen?: boolean
}): ReactElement {
  const lead = detail.type === 'website' ? 'Asha' : 'Identity'
  const navigate = useNavigate()
  const attention = useNeedsYouCount()
  return (
    <header className="proj-head">
      <div className="ph-left">
        <div className="ph-crumb">{detail.breadcrumb}</div>
        <h1 className="ph-title bric">{detail.name}</h1>
      </div>

      <div className="ph-mid">
        <Pill tone={detail.statusTone} dot>
          {detail.status}
        </Pill>
        {detail.partsTotal > 0 ? (
          <ProgressBar
            done={detail.partsDone}
            total={detail.partsTotal}
            label={`${detail.partsDone} of ${detail.partsTotal} parts`}
          />
        ) : (
          <span className="ph-budget">Planning the parts</span>
        )}
        <span className="ph-budget">
          {detail.budget > 0 ? `$${detail.spent.toFixed(2)} of $${detail.budget}` : `$${detail.spent.toFixed(2)} spent`}
        </span>
      </div>

      <div className="ph-right">
        <button type="button" className="iconbtn" aria-label="More">
          <Icon name="more" />
        </button>
        <button
          type="button"
          className="iconbtn ph-bell"
          aria-label={attention > 0 ? `Attention, ${attention} waiting` : 'Attention'}
          onClick={() => navigate('/attention')}
        >
          <Icon name="bell" />
          {attention > 0 && <span className="ph-badge">{attention}</span>}
        </button>
        <button
          type="button"
          className={`btn ghost ph-chat${chatOpen ? ' active' : ''}`}
          aria-pressed={chatOpen}
          onClick={onToggleChat}
        >
          <Avatar
            initials={lead === 'Asha' ? 'A' : 'I'}
            color={lead === 'Asha' ? 'var(--accent)' : AGENT_COLOR.identity}
            size={20}
          />
          Chat with {lead}
        </button>
      </div>
    </header>
  )
}
