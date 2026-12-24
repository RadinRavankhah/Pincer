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

type KindFilter = 'all' | 'video' | 'audio' | 'image'
type MediaKind = Exclude<KindFilter, 'all'>

const FILTERS: readonly { id: KindFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'video', label: 'Video' },
  { id: 'audio', label: 'Audio' },
  { id: 'image', label: 'Images' },
]

const KIND_GROUPS: readonly { kind: MediaKind; label: string }[] = [
  { kind: 'video', label: 'Video' },
  { kind: 'audio', label: 'Audio' },
  { kind: 'image', label: 'Images' },
]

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
  const [filter, setFilter] = useState<KindFilter>('all')
  const [query, setQuery] = useState('')

  if (!project) return null
  const selectedAssetId = selection?.kind === 'asset' ? selection.id : null
  const uploading = uploadingName !== null

  const counts: Record<KindFilter, number> = {
    all: project.assets.length,
    video: 0,
    audio: 0,
    image: 0,
  }
  for (const asset of project.assets) counts[asset.kind] += 1
  const needle = query.trim().toLowerCase()
  const visibleAssets = project.assets.filter(
    (asset) =>
      (filter === 'all' || asset.kind === filter) &&
      (needle.length === 0 || asset.name.toLowerCase().includes(needle)),
  )
  const groups = KIND_GROUPS.map((group) => ({
    ...group,
    items: visibleAssets.filter((asset) => asset.kind === group.kind),
  })).filter((group) => group.items.length > 0)
  const hasAssets = project.assets.length > 0
  const hasFilters = filter !== 'all' || needle.length > 0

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

  function clearFilters() {
    setFilter('all')
    setQuery('')
  }

  return (
    <aside
      className={`library${dragOver ? ' drag-over' : ''}`}
      aria-label="Media library"
      onDragOver={handleDragOver}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      <div className="lib-top">
        <div className="lib-head">
          <span className="lib-title">
            <span className="eyebrow">Media</span>
            <span className="lib-count" title={`${project.assets.length} imported items`}>
              {project.assets.length}
            </span>
          </span>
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

        {hasAssets ? (
          <>
            <input
              className="lib-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search media"
              aria-label="Search media"
            />
            <fieldset className="lib-filters">
              <legend className="visually-hidden">Filter media by type</legend>
              {FILTERS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className="lib-filter"
                  aria-pressed={filter === option.id}
                  onClick={() => setFilter(option.id)}
                >
                  <span>{option.label}</span>
                  <span className="lib-filter-count">{counts[option.id]}</span>
                </button>
              ))}
            </fieldset>
          </>
        ) : null}

        {uploading ? (
          <div className="lib-uploading" role="status">
            <span className="lib-uploading-dot" aria-hidden="true" />
            <span>
              Importing {uploadingName}
              {uploadingTotal > 1 ? ` · ${uploadingIndex} of ${uploadingTotal}` : ''}…
            </span>
          </div>
        ) : null}
      </div>

      <div className="lib-media-wrap">
        <div className="lib-media-scroll">
          {!hasAssets ? (
            <button type="button" className="lib-drop" onClick={openPicker} disabled={uploading}>
              <strong>Import footage</strong>
              <span>Drop videos, music or images here — or click to choose files.</span>
            </button>
          ) : groups.length === 0 ? (
            <div className="lib-empty-filter">
              <span>No media matches{needle ? ` “${query.trim()}”` : ''}.</span>
              {hasFilters ? (
                <button type="button" className="lib-clear" onClick={clearFilters}>
                  Clear filters
                </button>
              ) : null}
            </div>
          ) : (
            groups.map((group) => (
              <section
                key={group.kind}
                className="lib-group"
                aria-label={`${group.label} (${group.items.length})`}
              >
                <div className="lib-group-head">
                  <span>{group.label}</span>
                  <span className="lib-group-count">{group.items.length}</span>
                </div>
                <div className="lib-rows">
                  {group.items.map((asset) => (
                    <MediaCard
                      key={asset.id}
                      project={project}
                      asset={asset}
                      selected={selectedAssetId === asset.id}
                    />
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
        <span className="lib-scroll-fade" aria-hidden="true" />
      </div>

      <div className="lib-actions">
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
          Everything stays on this computer. A project is just a folder — the media, your cut, and
          the exports.
        </p>
      </div>
    </aside>
  )
}
