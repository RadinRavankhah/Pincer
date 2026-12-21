import { fmtTC } from '@roughcut/shared'
import { APP_VERSION } from '@roughcut/shared/version'
import type { FormEvent } from 'react'
import { useEffect, useState } from 'react'
import { fmtDateTime, joinDisplayPath } from '../lib/format'
import {
  createNewProject,
  deleteProjectById,
  messageOf,
  openProjectById,
  revealFolder,
} from '../lib/projectActions'
import { useSystemStore } from '../stores/system'
import { pushToast } from '../stores/ui'
import { BrandMark } from './icons'

export function ProjectPicker() {
  const projects = useSystemStore((s) => s.projects)
  const projectsDir = useSystemStore((s) => s.projectsDir)
  const canReveal = useSystemStore((s) => s.canReveal)
  const [name, setName] = useState('')
  const [creating, setCreating] = useState(false)
  const [openingId, setOpeningId] = useState<string | null>(null)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  async function refresh() {
    setLoading(true)
    setLoadError(null)
    try {
      await useSystemStore.getState().refreshProjects()
    } catch (error) {
      setLoadError(messageOf(error))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    useSystemStore
      .getState()
      .refreshProjects()
      .catch((error: unknown) => {
        if (active) setLoadError(messageOf(error))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (creating) return
    setCreating(true)
    try {
      await createNewProject(name)
      setName('')
    } catch (error) {
      pushToast(messageOf(error))
    } finally {
      setCreating(false)
    }
  }

  async function handleOpen(id: string) {
    if (openingId !== null) return
    setOpeningId(id)
    try {
      const opened = await openProjectById(id)
      if (!opened) {
        pushToast('That project is no longer on disk.')
        await refresh()
      }
    } catch (error) {
      pushToast(messageOf(error))
    } finally {
      setOpeningId(null)
    }
  }

  async function handleDelete(id: string) {
    setDeletingId(id)
    const deleted = await deleteProjectById(id)
    setDeletingId(null)
    if (deleted) setConfirmingId(null)
  }

  const busy = creating || openingId !== null || deletingId !== null

  return (
    <main className="picker">
      <header className="picker-top">
        <span className="brand">
          <BrandMark />
          <span className="brand-name">Roughcut</span>
        </span>
        <span className="theme-chip">Paper Studio</span>
      </header>

      <section className="picker-hero">
        <div className="empty-kicker">Local · private · ffmpeg inside</div>
        <h1>{projects.length === 0 ? 'Start your first cut.' : 'Pick up where you left off.'}</h1>
        <p className="picker-lede">
          Every cut is just a folder on this computer. Choose one below, or start a new one.
        </p>
        <form className="picker-new" onSubmit={(event) => void handleCreate(event)}>
          <input
            className="text-input"
            placeholder="Untitled cut"
            aria-label="New project name"
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={creating}
          />
          <button type="submit" className="btn-primary" disabled={creating || openingId !== null}>
            {creating ? 'Creating…' : 'New project'}
          </button>
        </form>
      </section>

      <section className="picker-list" aria-label="Projects">
        <div className="picker-list-head">
          <span className="eyebrow">Projects</span>
          <span className="picker-dir" title={projectsDir}>
            {joinDisplayPath(projectsDir, null)}
          </span>
          {canReveal && projectsDir ? (
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => void revealFolder('.')}
            >
              Show folder
            </button>
          ) : null}
        </div>

        {loadError ? (
          <div className="picker-error" role="alert">
            <span>{loadError}</span>
            <button type="button" className="btn-secondary btn-sm" onClick={() => void refresh()}>
              Try again
            </button>
          </div>
        ) : null}

        {projects.length === 0 && !loadError ? (
          <div className="picker-empty">
            <strong>{loading ? 'Looking for cuts…' : 'No cuts yet'}</strong>
            <span>Name your first project above — or leave it blank and press New project.</span>
          </div>
        ) : (
          <ul className="project-grid">
            {projects.map((project) => (
              <li key={project.id}>
                <article className="project-card">
                  {confirmingId === project.id ? (
                    <div className="project-confirm">
                      <div className="project-name">{project.name}</div>
                      <p>Delete this project and its folder? This cannot be undone.</p>
                      <div className="btn-row">
                        <button
                          type="button"
                          className="btn-danger btn-sm"
                          disabled={deletingId === project.id}
                          onClick={() => void handleDelete(project.id)}
                        >
                          {deletingId === project.id ? 'Deleting…' : 'Delete'}
                        </button>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          disabled={deletingId === project.id}
                          onClick={() => setConfirmingId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="project-open"
                        onClick={() => void handleOpen(project.id)}
                        disabled={busy}
                        aria-label={`Open ${project.name}`}
                      >
                        <span className="project-name">{project.name}</span>
                        <span className="project-meta">
                          {project.shotCount > 0
                            ? `${project.shotCount} shot${project.shotCount === 1 ? '' : 's'} · ${fmtTC(project.duration)} · `
                            : 'Empty · '}
                          {fmtDateTime(project.updatedAt)}
                        </span>
                        <span className="project-open-hint">
                          {openingId === project.id ? 'Opening…' : 'Open'}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="project-delete"
                        disabled={busy}
                        onClick={() => setConfirmingId(project.id)}
                        title={`Delete ${project.name}`}
                      >
                        Delete
                      </button>
                    </>
                  )}
                </article>
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer className="picker-foot">
        <span>Local only — nothing leaves this computer.</span>
        <span className="stamp">paper studio · v{APP_VERSION}</span>
      </footer>
    </main>
  )
}
