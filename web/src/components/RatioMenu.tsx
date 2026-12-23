import { frameSize, RATIO_IDS, RATIOS } from '@roughcut/shared'
import { useProjectStore } from '../stores/project'
import { pushToast } from '../stores/ui'
import { Popover } from './Popover'

export function RatioMenu({ anchor, onClose }: { anchor: HTMLElement; onClose: () => void }) {
  const project = useProjectStore((s) => s.project)
  const setRatio = useProjectStore((s) => s.setRatio)
  if (!project) return null

  return (
    <Popover
      anchor={anchor}
      onClose={onClose}
      label="Canvas shape"
      className="ratio-menu"
      width={232}
      align="left"
    >
      <div className="menu-label">Canvas shape</div>
      {RATIO_IDS.map((ratio) => {
        const on = project.canvas.ratio === ratio
        const dims = frameSize(ratio, 1080)
        return (
          <button
            key={ratio}
            type="button"
            className={`menu-item${on ? ' on' : ''}`}
            aria-current={on ? 'true' : undefined}
            onClick={() => {
              setRatio(ratio)
              onClose()
              pushToast(`Canvas shape: ${ratio} · ${dims.width}×${dims.height}`)
            }}
          >
            <span
              aria-hidden="true"
              style={{
                display: 'inline-block',
                border: '1.5px solid currentColor',
                borderRadius: 2,
                width: RATIOS[ratio].w >= RATIOS[ratio].h ? 14 : 10,
                height: RATIOS[ratio].w >= RATIOS[ratio].h ? 10 : 14,
              }}
            />
            <span>{ratio}</span>
            <span className="hint">
              {dims.width}×{dims.height}
            </span>
            {on ? <span className="tick">●</span> : null}
          </button>
        )
      })}
      <div className="menu-note">
        Changes the shape of the whole project — every shot is center-cropped to fit.
      </div>
    </Popover>
  )
}
