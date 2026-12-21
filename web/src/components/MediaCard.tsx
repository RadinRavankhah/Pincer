import type { Asset, Project } from '@roughcut/shared'
import type { CSSProperties, MouseEvent, PointerEvent } from 'react'
import { useState } from 'react'
import { mediaUrl } from '../lib/api'
import { fmtMinSec } from '../lib/format'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { pushToast } from '../stores/ui'
import { PlusIcon } from './icons'
import { Waveform } from './Waveform'

interface MediaCardProps {
  project: Project
  asset: Asset
  selected: boolean
}

const SPRITE_FRAMES = 10

export function MediaCard({ project, asset, selected }: MediaCardProps) {
  const select = useEditorStore((s) => s.select)
  const uploading = useEditorStore((s) => s.uploadingName !== null)
  const [frame, setFrame] = useState(0)

  const spriteReady = asset.kind === 'video' && asset.sprite.state === 'ready'
  const spriteUrl = spriteReady ? mediaUrl(project.id, asset.id, 'sprite') : ''
  const thumbStyle: CSSProperties = spriteUrl
    ? {
        backgroundImage: `url("${spriteUrl}")`,
        backgroundSize: '1000% 100%',
        backgroundRepeat: 'no-repeat',
        backgroundPosition: `${(frame / (SPRITE_FRAMES - 1)) * 100}% 0%`,
      }
    : {}

  function handleHover(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const fraction = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 0
    const next = Math.max(0, Math.min(SPRITE_FRAMES - 1, Math.floor(fraction * SPRITE_FRAMES)))
    setFrame(next)
  }

  function handleAdd(event: MouseEvent<HTMLButtonElement>) {
    event.stopPropagation()
    if (uploading) return
    const store = useProjectStore.getState()
    if (asset.kind === 'video') {
      const added = store.addShot(asset)
      pushToast(
        added ? `${asset.name} added to the cut` : 'That clip is too short to add (under 0.3 s).',
      )
    } else if (asset.kind === 'audio') {
      store.setMusic(asset)
      pushToast(`${asset.name} added as the music bed`)
    }
  }

  const meta =
    asset.kind === 'video'
      ? `${fmtMinSec(asset.duration)} · ${asset.height > 0 ? `${asset.height}p` : 'video'}`
      : asset.kind === 'audio'
        ? `${fmtMinSec(asset.duration)} · audio`
        : `${asset.width}×${asset.height} · image`
  const addable = asset.kind === 'video' || asset.kind === 'audio'

  return (
    <article
      className={`media-card media-item${asset.kind === 'audio' ? ' audio' : ''}${selected ? ' selected' : ''}`}
    >
      <button
        type="button"
        className="media-pick"
        onClick={() => select({ kind: 'asset', id: asset.id })}
        aria-label={`Select ${asset.name}`}
        aria-pressed={selected}
      >
        {asset.kind === 'video' ? (
          spriteUrl ? (
            <div
              className="media-thumb sprite-thumb"
              style={thumbStyle}
              onPointerMove={handleHover}
              onPointerLeave={() => setFrame(0)}
            />
          ) : (
            <div className="media-thumb placeholder">
              <span>
                {asset.sprite.state === 'failed' ? 'Preview failed' : 'Preparing preview…'}
              </span>
            </div>
          )
        ) : asset.kind === 'audio' ? (
          <div className="media-thumb wave-thumb">
            <Waveform projectId={project.id} assetId={asset.id} className="lib-wave" />
          </div>
        ) : (
          <div className="media-thumb image-thumb">
            <img src={mediaUrl(project.id, asset.id, 'file')} alt="" loading="lazy" />
          </div>
        )}
        <div className="media-name" title={asset.name}>
          {asset.name}
        </div>
        <div className="media-sub">
          <span>{meta}</span>
          {asset.kind === 'video' &&
          asset.proxy.state !== 'ready' &&
          asset.proxy.state !== 'none' ? (
            <span>{asset.proxy.state === 'failed' ? 'no proxy' : 'preview…'}</span>
          ) : null}
        </div>
      </button>
      {addable ? (
        <button
          type="button"
          className="media-add"
          onClick={handleAdd}
          disabled={uploading}
          title={
            asset.kind === 'video'
              ? `Add ${asset.name} to the cut`
              : `Use ${asset.name} as the music bed`
          }
          aria-label={
            asset.kind === 'video'
              ? `Add ${asset.name} to the cut`
              : `Use ${asset.name} as the music bed`
          }
        >
          <PlusIcon />
        </button>
      ) : null}
    </article>
  )
}
