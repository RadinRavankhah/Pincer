import type { ChangeEvent, DragEvent } from 'react'
import { useRef, useState } from 'react'
import { importFiles } from '../lib/projectActions'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { MediaCard } from './MediaCard'

const ACCEPT =
  'video/*,audio/*,image/*,.mp4,.mov,.m4v,.mkv,.webm,.mp3,.m4a,.wav,.aac,.ogg,.flac,.png,.jpg,.jpeg,.webp'

export function Library() {
  const project = useProjectStore((s) => s.project)
  const selection = useEditorStore((s) => s.selection)
  const uploadingName = useEditorStore((s) => s.uploadingName)
  const uploadingIndex = useEditorStore((s) => s.uploadingIndex)
  const uploadingTotal = useEditorStore((s) => s.uploadingTotal)
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  if (!project) return null
  const selectedAssetId = selection?.kind === 'asset' ? selection.id : null
  const uploading = uploadingName !== null

  function openPicker() {
    inputRef.current?.click()
  }

  function handleChosen(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length > 0) void importFiles(files)
  }

  function handleDragOver(event: DragEvent<HTMLElement>) {
    if (event.dataTransfer.types.includes('Files')) {
      event.preventDefault()
      setDragOver(true)
    }
  }

  function handleDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault()
    setDragOver(false)
    const files = Array.from(event.dataTransfer.files ?? [])
    if (files.length > 0) void importFiles(files)
  }

  return (
    <aside
      className={`library${dragOver ? ' drag-over' : ''}`}
      aria-label="Media library"
      onDragOver={handleDragOver}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      <div className="lib-head">
        <span className="eyebrow">Media</span>
        <button
          type="button"
          className="lib-add"
          onClick={openPicker}
          disabled={uploading}
          title="Import footage from this computer"
        >
          + Import
        </button>
      </div>
      <input
        ref={inputRef}
        className="visually-hidden"
        type="file"
        multiple
        accept={ACCEPT}
        onChange={handleChosen}
        tabIndex={-1}
        aria-hidden="true"
      />

      {uploading ? (
        <div className="lib-uploading" role="status">
          <span className="lib-uploading-dot" aria-hidden="true" />
          <span>
            Importing {uploadingName}
            {uploadingTotal > 1 ? ` · ${uploadingIndex} of ${uploadingTotal}` : ''}…
          </span>
        </div>
      ) : null}

      {project.assets.length === 0 ? (
        <button type="button" className="lib-drop" onClick={openPicker} disabled={uploading}>
          <strong>Import footage</strong>
          <span>Drop videos, music or images here — or click to choose files.</span>
        </button>
      ) : (
        <div className="media-grid">
          {project.assets.map((asset) => (
            <MediaCard
              key={asset.id}
              project={project}
              asset={asset}
              selected={selectedAssetId === asset.id}
            />
          ))}
        </div>
      )}

      <p className="lib-tip">
        Everything stays on this computer. A project is just a folder — the media, your cut, and the
        exports.
      </p>
    </aside>
  )
}
