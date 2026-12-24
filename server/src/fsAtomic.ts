import { rename } from 'node:fs/promises'

const RETRYABLE_CODES = new Set(['EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY', 'EAGAIN'])

/**
 * Windows can briefly refuse to replace an existing file while another handle
 * (a concurrent read or antivirus scan) is open. Retry only those transient
 * errors with a short backoff; every other error surfaces immediately.
 */
export async function renameWithRetry(from: string, to: string, attempts = 12): Promise<void> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      await rename(from, to)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (!code || !RETRYABLE_CODES.has(code) || attempt === attempts - 1) throw error
      await new Promise<void>((resolve) => {
        setTimeout(resolve, (attempt + 1) * 12)
      })
    }
  }
}
