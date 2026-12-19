/** Short, URL/file-safe id: "s_k3f9x2ab81". */
export function newId(prefix: string): string {
  const cryptoApi = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  const raw = cryptoApi?.randomUUID
    ? cryptoApi.randomUUID().replace(/-/g, '')
    : Math.random().toString(36).slice(2).padEnd(10, '0')
  return `${prefix}_${raw.slice(0, 10).toLowerCase()}`
}
