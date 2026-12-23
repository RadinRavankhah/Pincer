type PerfCounters = {
  editorRenders: number
  timelineRenders: number
  viewerRenders: number
}

type PerfWindow = Window & { __roughcutPerf?: PerfCounters }

/** Test-only render counter; a no-op unless an e2e harness installs window.__roughcutPerf. */
export function countRender(kind: keyof PerfCounters): void {
  if (typeof window === 'undefined') return
  const counters = (window as PerfWindow).__roughcutPerf
  if (counters) counters[kind] += 1
}
