import { fmtTC, layout } from '@pincer/shared'
import { useEffect, useRef } from 'react'
import { jumpToCut } from '../lib/editingCommands'
import { toggleFullscreen, togglePlayback } from '../lib/playback'
import { subscribePlayerTime } from '../lib/player'
import { messageOf } from '../lib/projectActions'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { useSystemStore } from '../stores/system'
import { pushToast } from '../stores/ui'
import { FullscreenIcon, NextCutIcon, PauseIcon, PlayIcon, PrevCutIcon } from './icons'

export function Transport() {
  const project = useProjectStore((s) => s.project)
  const quality = useSystemStore((s) => s.config.previewQuality)
  const playheadSec = useEditorStore((s) => s.playheadSec)
  const playing = useEditorStore((s) => s.playing)
  const tcRef = useRef<HTMLSpanElement>(null)

  useEffect(
    () =>
      subscribePlayerTime((time, total) => {
        if (tcRef.current) tcRef.current.textContent = fmtTC(Math.min(time, total))
      }),
    [],
  )

  if (!project) return null
  const total = layout(project).total
  const hasContent = total > 0
  const hasCuts = project.shots.length > 1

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
          disabled={!hasCuts}
          title="Previous cut ([)"
          onClick={() => jumpToCut(-1)}
          aria-label="Previous cut"
        >
          <PrevCutIcon />
        </button>
        <button
          type="button"
          className="play-btn"
          disabled={!hasContent}
          title={playing ? 'Pause (Space)' : 'Play (Space)'}
          aria-label={playing ? 'Pause' : 'Play'}
          aria-pressed={playing}
          onClick={togglePlayback}
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={!hasCuts}
          title="Next cut (])"
          onClick={() => jumpToCut(1)}
          aria-label="Next cut"
        >
          <NextCutIcon />
        </button>
        <span className="timecode" aria-live="off">
          <span ref={tcRef}>{fmtTC(Math.min(playheadSec, total))}</span>
          <span className="tc-total"> / {fmtTC(total)}</span>
        </span>
      </div>
      <div className="tp-right">
        {/* biome-ignore lint/a11y/useSemanticElements: button group styled as a segmented control */}
        <div className="seg mini" role="group" aria-label="Preview quality">
          <button
            type="button"
            className={quality === 'draft' ? 'on' : ''}
            title="Draft preview uses the proxy and falls back to the original while it builds (saves to settings)"
            aria-pressed={quality === 'draft'}
            onClick={() => chooseQuality('draft')}
          >
            Draft
          </button>
          <button
            type="button"
            className={quality === 'full' ? 'on' : ''}
            title="Full preview uses the original file when the browser can decode it (saves to settings)"
            aria-pressed={quality === 'full'}
            onClick={() => chooseQuality('full')}
          >
            Full
          </button>
        </div>
        <button
          type="button"
          className="icon-btn"
          title="Fullscreen (F)"
          aria-label="Fullscreen"
          onClick={toggleFullscreen}
        >
          <FullscreenIcon />
        </button>
      </div>
    </div>
  )
}
