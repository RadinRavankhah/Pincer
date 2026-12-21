export interface WaitForOptions {
  timeoutMs?: number
  intervalMs?: number
  label?: string
}

/** Polls `check` until it returns something truthy; throws with `label` on timeout. */
export async function waitFor<T>(
  check: () => Promise<T | null | undefined | false> | T | null | undefined | false,
  options: WaitForOptions = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 25_000
  const intervalMs = options.intervalMs ?? 60
  const started = Date.now()
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() - started > timeoutMs) {
      throw new Error(`waitFor timed out${options.label ? `: ${options.label}` : ''}`)
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
}
