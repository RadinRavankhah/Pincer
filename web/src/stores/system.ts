import { create } from 'zustand'
import {
  getSystem,
  listProjects,
  type ProjectSummary,
  type SystemConfig,
  updateSettings,
} from '../lib/api'

interface SystemState {
  loaded: boolean
  projectsDir: string
  platform: string
  canReveal: boolean
  config: SystemConfig
  projects: ProjectSummary[]
  refreshSystem(): Promise<void>
  refreshProjects(): Promise<void>
  setConfig(patch: Partial<SystemConfig>): void
  updateConfig(patch: {
    lastOpenedProjectId?: string | null
    previewQuality?: 'draft' | 'full'
  }): Promise<void>
}

const DEFAULT_CONFIG: SystemConfig = {
  lastOpenedProjectId: null,
  previewQuality: 'draft',
  projectsDir: null,
  exportCalibration: {},
}

export const useSystemStore = create<SystemState>((set, get) => ({
  loaded: false,
  projectsDir: '',
  platform: '',
  canReveal: false,
  config: DEFAULT_CONFIG,
  projects: [],

  async refreshSystem() {
    const system = await getSystem()
    set({
      loaded: true,
      projectsDir: system.projectsDir,
      platform: system.platform,
      canReveal: system.canReveal,
      config: system.config,
    })
  },

  async refreshProjects() {
    const projects = await listProjects()
    set({ projects })
  },

  setConfig(patch) {
    set((state) => ({ config: { ...state.config, ...patch } }))
  },

  async updateConfig(patch) {
    const previous = get().config
    set({ config: { ...previous, ...patch } })
    try {
      const result = await updateSettings(patch)
      set({ config: result.config })
    } catch (error) {
      set({ config: previous })
      throw error
    }
  },
}))
