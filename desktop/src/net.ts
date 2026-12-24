import { createServer } from 'node:net'

/** Ask the OS for an unused loopback port, then release it for Fastify to claim. */
export function findFreePort(host = '127.0.0.1'): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, host, () => {
      const address = probe.address()
      const port = typeof address === 'object' && address ? address.port : 0
      probe.close((error) => {
        if (error) reject(error)
        else if (port <= 0) reject(new Error('Could not allocate a local port.'))
        else resolve(port)
      })
    })
  })
}
