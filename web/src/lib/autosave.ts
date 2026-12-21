import type { Project } from '@roughcut/shared'
import { useProjectStore } from '../stores/project'
import { pushToast } from '../stores/ui'
import { ApiError, saveProject } from './api'
import { userContentFingerprint } from './sync'

let timer: ReturnType<typeof setTimeout> | null = null
let saving: Promise<void> | null = null

/** Debounced autosave — every local edit resets the 500 ms timer. */
export function scheduleSave(delayMs = 500): void {
  if (timer !== null) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    void saveNow()
  }, delayMs)
}

/** Saves immediately (used before import, delete, project switch and export). */
export async function flushSave(): Promise<void> {
  if (timer !== null) {
    clearTimeout(timer)
    timer = null
  }
  if (saving) {
    await saving
    return
  }
  await saveNow()
}

async function saveNow(attempt = 0): Promise<void> {
  if (saving) {
    await saving
    return
  }
  const snapshot = useProjectStore.getState()
  if (!snapshot.project || !snapshot.dirty) return
  const projectId = snapshot.project.id
  const doc = snapshot.project
  const rev = snapshot.rev
  snapshot.markSaving()

  let retry = false
  const run = (async () => {
    try {
      const result = await saveProject(projectId, rev, doc)
      const current = useProjectStore.getState()
      if (current.project?.id !== projectId) return
      current.markSaved(result.rev, result.updatedAt, doc)
    } catch (error) {
      const current = useProjectStore.getState()
      if (current.project?.id !== projectId) return
      if (error instanceof ApiError && error.status === 409) {
        const server = error.details.project as Project | undefined
        if (server) {
          const serverFp = userContentFingerprint(server)
          if (serverFp === current.baseFp && attempt < 2) {
            current.rebaseFromServer(server)
            retry = true
            return
          }
          if (serverFp === userContentFingerprint(current.project)) {
            current.applySnapshot(server, { force: true })
            return
          }
          current.adoptServer(server)
          pushToast('This project changed on disk — reloaded', { durationMs: 6500 })
          return
        }
      }
      const message = error instanceof Error ? error.message : 'Could not save.'
      current.markError(message)
      pushToast('Could not save changes. Is the local server still running?', { durationMs: 5200 })
    }
  })()

  saving = run
  try {
    await run
  } finally {
    if (saving === run) saving = null
  }
  if (retry) {
    await saveNow(attempt + 1)
    return
  }
  const state = useProjectStore.getState()
  if (state.dirty && state.saveState === 'saved') scheduleSave(60)
}
