import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { z } from 'zod'
import { renameWithRetry } from '../fsAtomic'

export const SettingsSchema = z.object({
  lastOpenedProjectId: z.string().min(1).max(64).nullable(),
  previewQuality: z.enum(['draft', 'full']),
  /** Optional user override for the projects folder; null = default ~/Pincer. */
  projectsDir: z.string().min(1).max(1024).nullable(),
})

export type Settings = z.infer<typeof SettingsSchema>
export type SettingsPatch = Partial<Settings>

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  lastOpenedProjectId: null,
  previewQuality: 'draft',
  projectsDir: null,
})

const PartialSettingsSchema = SettingsSchema.partial()

/** Tolerant reader: garbage or a wrong field falls back to defaults rather than throwing. */
export function parseSettings(raw: unknown): Settings {
  const result = PartialSettingsSchema.safeParse(raw)
  if (!result.success) return { ...DEFAULT_SETTINGS }
  return { ...DEFAULT_SETTINGS, ...result.data }
}

export interface SettingsStore {
  readonly filePath: string
  get(): Settings
  update(patch: SettingsPatch): Promise<Settings>
}

export async function openSettingsStore(filePath: string): Promise<SettingsStore> {
  let current: Settings = await load()
  let chain: Promise<unknown> = Promise.resolve()

  async function load(): Promise<Settings> {
    try {
      const text = await readFile(filePath, 'utf8')
      return parseSettings(JSON.parse(text))
    } catch {
      return { ...DEFAULT_SETTINGS }
    }
  }

  async function persist(next: Settings): Promise<void> {
    await mkdir(dirname(filePath), { recursive: true })
    const tmp = `${filePath}.tmp`
    await writeFile(tmp, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
    await renameWithRetry(tmp, filePath)
  }

  return {
    filePath,
    get: () => ({ ...current }),
    update(patch: SettingsPatch): Promise<Settings> {
      const run = chain.then(async () => {
        const parsed = PartialSettingsSchema.safeParse(patch)
        if (!parsed.success) throw new Error('Invalid settings patch.')
        const next: Settings = { ...current, ...parsed.data }
        await persist(next)
        current = next
        return { ...current }
      })
      chain = run.then(
        () => undefined,
        () => undefined,
      )
      return run
    },
  }
}
