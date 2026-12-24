import type { Project } from '@pincer/shared'
import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { useSystemStore } from '../stores/system'
import { pushToast } from '../stores/ui'
import {
  ApiError,
  createProject,
  deleteAsset,
  deleteProject,
  getProject,
  revealPath,
  revealProjectPath,
  uploadAsset,
} from './api'
import { flushSave } from './autosave'

export function messageOf(error: unknown): string {
  if (error instanceof ApiError) return error.message
  if (error instanceof Error && error.message) return error.message
  return 'Something went wrong.'
}

function rememberLastProject(id: string | null): void {
  const system = useSystemStore.getState()
  system.setConfig({ lastOpenedProjectId: id })
  void system.updateConfig({ lastOpenedProjectId: id }).catch(() => undefined)
}

function folderFor(id: string): string | null {
  return useSystemStore.getState().projects.find((project) => project.id === id)?.folder ?? null
}

export async function openProjectById(id: string): Promise<boolean> {
  await flushSave().catch(() => undefined)
  try {
    const project = await getProject(id)
    useProjectStore.getState().load(project, folderFor(id))
    useEditorStore.getState().reset()
    rememberLastProject(id)
    return true
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return false
    throw error
  }
}

export async function createNewProject(name: string): Promise<boolean> {
  const project = await createProject(name.trim() || undefined)
  try {
    await useSystemStore.getState().refreshProjects()
  } catch {
    // The project exists; a stale picker list is fine until the next refresh.
  }
  useProjectStore.getState().load(project, folderFor(project.id))
  useEditorStore.getState().reset()
  rememberLastProject(project.id)
  return true
}

export async function closeProjectToPicker(): Promise<boolean> {
  await flushSave().catch(() => undefined)
  if (useProjectStore.getState().dirty) {
    pushToast("Couldn't save your latest changes — staying in the editor.", { durationMs: 5200 })
    return false
  }
  useProjectStore.getState().close()
  useEditorStore.getState().reset()
  rememberLastProject(null)
  try {
    await useSystemStore.getState().refreshProjects()
  } catch {
    // keep the picker usable even if the refresh failed
  }
  return true
}

export async function deleteProjectById(id: string): Promise<boolean> {
  const openId = useProjectStore.getState().project?.id ?? null
  if (openId === id) {
    await flushSave().catch(() => undefined)
    if (useProjectStore.getState().dirty) {
      pushToast("Couldn't save your latest changes before deleting the project.", {
        durationMs: 5200,
      })
      return false
    }
  }
  try {
    await deleteProject(id)
  } catch (error) {
    pushToast(messageOf(error))
    return false
  }
  if (openId === id) {
    useProjectStore.getState().close()
    useEditorStore.getState().reset()
  }
  const system = useSystemStore.getState()
  if (system.config.lastOpenedProjectId === id) rememberLastProject(null)
  try {
    await system.refreshProjects()
  } catch {
    // list refresh is best-effort
  }
  pushToast('Project deleted')
  return true
}

export async function revealProjectsFolder(): Promise<void> {
  try {
    await revealPath('.')
  } catch (error) {
    pushToast(messageOf(error))
  }
}

export async function revealProjectFolder(): Promise<void> {
  const project = useProjectStore.getState().project
  if (!project) {
    pushToast('Open a project first.')
    return
  }
  try {
    await revealProjectPath(project.id)
  } catch (error) {
    pushToast(messageOf(error))
  }
}

export async function revealProjectFile(relativePath: string): Promise<void> {
  const project = useProjectStore.getState().project
  if (!project) {
    pushToast('Open a project first.')
    return
  }
  try {
    await revealProjectPath(project.id, relativePath)
  } catch (error) {
    pushToast(messageOf(error))
  }
}

export async function refreshProjectFromServer(
  projectId: string,
  options: { force?: boolean; notify?: boolean } = {},
): Promise<void> {
  const before = useProjectStore.getState()
  if (!before.project || before.project.id !== projectId) return
  let server: Project
  try {
    server = await getProject(projectId)
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      useProjectStore.getState().close()
      useEditorStore.getState().reset()
      pushToast('This project is no longer on disk.')
    }
    return
  }
  const state = useProjectStore.getState()
  if (!state.project || state.project.id !== projectId) return
  const outcome = state.applySnapshot(server, { force: options.force === true })
  if (outcome === 'conflict' || (outcome === 'changed' && options.notify)) {
    pushToast('This project changed on disk — reloaded', { durationMs: 6500 })
  }
}

export async function importFiles(files: File[]): Promise<void> {
  const project = useProjectStore.getState().project
  if (!project || files.length === 0) return
  const editor = useEditorStore.getState()
  if (editor.uploadingName !== null) {
    pushToast('An import is already running.')
    return
  }
  await flushSave().catch(() => undefined)
  if (useProjectStore.getState().dirty) {
    pushToast("Couldn't save your latest changes before importing.", { durationMs: 5200 })
    return
  }

  let imported = 0
  const errors: string[] = []
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index]
    if (!file) continue
    useEditorStore
      .getState()
      .setUploading({ name: file.name, index: index + 1, total: files.length })
    try {
      await uploadAsset(project.id, file)
      imported += 1
    } catch (error) {
      errors.push(`${file.name}: ${messageOf(error)}`)
    }
  }
  useEditorStore.getState().setUploading({ name: null })
  await refreshProjectFromServer(project.id, { force: true, notify: false })

  if (imported === 1) pushToast('Clip imported')
  else if (imported > 1) pushToast(`${imported} clips imported`)
  for (const message of errors) pushToast(message, { durationMs: 5800 })
}

export async function removeAssetById(assetId: string): Promise<boolean> {
  const project = useProjectStore.getState().project
  if (!project) return false
  await flushSave().catch(() => undefined)
  if (useProjectStore.getState().dirty) {
    pushToast("Couldn't save your latest changes before removing the clip.", { durationMs: 5200 })
    return false
  }
  try {
    await deleteAsset(project.id, assetId)
  } catch (error) {
    pushToast(messageOf(error), { durationMs: 5200 })
    return false
  }
  await refreshProjectFromServer(project.id, { force: true, notify: false })
  const selection = useEditorStore.getState().selection
  if (selection?.kind === 'asset' && selection.id === assetId) {
    useEditorStore.getState().select(null)
  }
  pushToast('Clip removed')
  return true
}
