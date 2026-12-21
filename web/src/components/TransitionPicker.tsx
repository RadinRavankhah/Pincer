import { TRANSITIONS, type TransitionId } from '@roughcut/shared'
import { useProjectStore } from '../stores/project'
import { Popover } from './Popover'

const GLYPHS: Record<TransitionId, string> = {
  crossfade: '⤫',
  fadeblack: '◐',
  slideleft: '←',
  slideup: '↑',
  whip: '≈',
  zoom: '⤢',
}

export function TransitionPicker({
  shotId,
  anchor,
  onClose,
}: {
  shotId: string
  anchor: HTMLElement
  onClose: () => void
}) {
  const project = useProjectStore((s) => s.project)
  const setTransition = useProjectStore((s) => s.setTransition)
  const shot = project?.shots.find((candidate) => candidate.id === shotId)
  if (!shot) return null

  function choose(transition: TransitionId | null) {
    setTransition(shotId, transition)
    onClose()
  }

  return (
    <Popover
      anchor={anchor}
      onClose={onClose}
      label="Transition into this shot"
      className="transition-popover"
      width={236}
    >
      <div className="menu-label">Transition into this shot</div>
      <div className="trans-grid">
        <button
          type="button"
          className={`trans-item${shot.transition === null ? ' on' : ''}`}
          aria-pressed={shot.transition === null}
          onClick={() => choose(null)}
        >
          <span className="trans-ico">∅</span>
          <span>None</span>
          {shot.transition === null ? <span className="tick">✓</span> : null}
        </button>
        {TRANSITIONS.map((transition) => (
          <button
            type="button"
            key={transition.id}
            className={`trans-item${shot.transition === transition.id ? ' on' : ''}`}
            aria-pressed={shot.transition === transition.id}
            onClick={() => choose(transition.id)}
          >
            <span className="trans-ico">{GLYPHS[transition.id]}</span>
            <span>{transition.label}</span>
            {shot.transition === transition.id ? <span className="tick">✓</span> : null}
          </button>
        ))}
      </div>
      <div className="menu-note">A 0.6 s overlap between this shot and the one before it.</div>
    </Popover>
  )
}
