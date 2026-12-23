import type { ChangeEvent, DragEvent } from 'react'
import { useRef, useState } from 'react'
import { addTextAtPlayhead, importCaptionFile } from '../lib/inspectorCommands'
import { importFiles } from '../lib/projectActions'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { TextIcon } from './icons'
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
  const captionInputRef = useRef<HTMLInputElement>(null)
  const [importingCaptions, setImportingCaptions] = useState(false)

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

      <div className="lib-head sub">
        <span className="eyebrow">Text &amp; captions</span>
      </div>
      <button
        type="button"
        className="lib-row"
        disabled={uploading || project.shots.length === 0}
        title={
          project.shots.length === 0
            ? 'Add a shot to the cut first'
            : 'Add a text overlay at the playhead'
        }
        onClick={addTextAtPlayhead}
      >
        <span className="row-ico">
          <TextIcon />
        </span>
        <span>Add text</span>
        <span className="row-hint">T</span>
      </button>
      <button
        type="button"
        className="lib-row"
        disabled={uploading || importingCaptions || project.shots.length === 0}
        title="Import captions from an .srt or .vtt file"
        onClick={() => captionInputRef.current?.click()}
      >
        <span className="row-ico">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <rect
              x="1.5"
              y="3"
              width="11"
              height="8"
              rx="2"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
            />
            <path
              d="M4 6h6M4 8.2h4"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>
        </span>
        <span>{importingCaptions ? 'Importing captions…' : 'Import captions'}</span>
        <span className="row-hint">
          {project.captions ? `${project.captions.cues.length} lines` : 'SRT / VTT'}
        </span>
      </button>
      <input
        ref={captionInputRef}
        className="visually-hidden"
        type="file"
        accept=".srt,.vtt,text/vtt,application/x-subrip"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (!file) return
          setImportingCaptions(true)
          void importCaptionFile(file).finally(() => setImportingCaptions(false))
        }}
      />
      <button
        type="button"
        className="lib-row"
        disabled
        title="Speech-to-text is planned for v1.1 — v1 imports SRT and VTT caption files"
      >
        <span className="row-ico">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <path
              d="M7 2v5M4.8 4.3a3.2 3.2 0 0 0 4.4 0M2.5 7a4.5 4.5 0 0 0 9 0M7 11.5V13"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>
        </span>
        <span>Generate captions</span>
        <span className="row-hint">v1.1</span>
      </button>

      <p className="lib-tip">
        Everything stays on this computer. A project is just a folder — the media, your cut, and the
        exports.
      </p>
    </aside>
  )
}
