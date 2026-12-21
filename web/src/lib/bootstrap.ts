import { useEditorStore } from '../stores/editor'
import { useProjectStore } from '../stores/project'
import { useSystemStore } from '../stores/system'
import { ApiError, getProject } from './api'

let bootPromise: Promise<void> | null = null

async function doBootstrap(): Promise<void> {
  const system = useSystemStore.getState()
  await system.refreshSystem()
  await system.refreshProjects()

  const lastId = useSystemStore.getState().config.lastOpenedProjectId
  if (!lastId) return
  try {
    const project = await getProject(lastId)
    const folder =
      useSystemStore.getState().projects.find((candidate) => candidate.id === lastId)?.folder ??
      null
    useProjectStore.getState().load(project, folder)
    useEditorStore.getState().reset()
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      const current = useSystemStore.getState()
      current.setConfig({ lastOpenedProjectId: null })
      void current.updateConfig({ lastOpenedProjectId: null }).catch(() => undefined)
      return
    }
    throw error
  }
}

/** Idempotent boot: loads system info, the project list, then reopens the last project. */
export function bootstrapApp(): Promise<void> {
  if (!bootPromise) {
    bootPromise = doBootstrap().catch((error: unknown) => {
      bootPromise = null
      throw error
    })
  }
  return bootPromise
}
