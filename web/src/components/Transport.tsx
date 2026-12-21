import { fmtTC, layout } from '@roughcut/shared'
import { jumpToCut } from '../lib/editingCommands'
import { messageOf } from '../lib/projectActions'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { useSystemStore } from '../stores/system'
import { pushToast } from '../stores/ui'
import { FullscreenIcon, NextCutIcon, PlayIcon, PrevCutIcon } from './icons'

export function Transport() {
  const project = useProjectStore((s) => s.project)
  const quality = useSystemStore((s) => s.config.previewQuality)
  const playheadSec = useEditorStore((s) => s.playheadSec)
  if (!project) return null
  const total = layout(project).total
  const hasShots = project.shots.length > 0

  function chooseQuality(next: 'draft' | 'full') {
    if (next === quality) return
    void useSystemStore
      .getState()
      .updateConfig({ previewQuality: next })
      .catch((error: unknown) => pushToast(messageOf(error)))
  }

  return (
    <div className="transport" role="toolbar" aria-label="Playback">
      <div className="tp-left">
        <button
          type="button"
          className="icon-btn"
          disabled={!hasShots}
          title="Previous cut ([)"
          onClick={() => jumpToCut(-1)}
          aria-label="Previous cut"
        >
          <PrevCutIcon />
        </button>
        <button
          type="button"
          className="play-btn"
          disabled
          title="Playback arrives with the preview player in M6"
          aria-label="Play"
        >
          <PlayIcon />
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={!hasShots}
          title="Next cut (])"
          onClick={() => jumpToCut(1)}
          aria-label="Next cut"
        >
          <NextCutIcon />
        </button>
        <span className="timecode" aria-live="off">
          <span>{fmtTC(Math.min(playheadSec, total))}</span>
          <span className="tc-total"> / {fmtTC(total)}</span>
        </span>
      </div>
      <div className="tp-right">
        {/* biome-ignore lint/a11y/useSemanticElements: button group styled as a segmented control */}
        <div className="seg mini" role="group" aria-label="Preview quality">
          <button
            type="button"
            className={quality === 'draft' ? 'on' : ''}
            title="Faster preview while editing (saves to your settings)"
            aria-pressed={quality === 'draft'}
            onClick={() => chooseQuality('draft')}
          >
            Draft
          </button>
          <button
            type="button"
            className={quality === 'full' ? 'on' : ''}
            title="Full-resolution preview (saves to your settings)"
            aria-pressed={quality === 'full'}
            onClick={() => chooseQuality('full')}
          >
            Full
          </button>
        </div>
        <button
          type="button"
          className="icon-btn"
          disabled
          title="Fullscreen arrives with the preview player in M6"
          aria-label="Fullscreen"
        >
          <FullscreenIcon />
        </button>
      </div>
    </div>
  )
}
