import { fileURLToPath } from 'node:url'
import { APP_VERSION } from '@roughcut/shared'

export { APP_VERSION }
export const DEV_HOST = '127.0.0.1'
export const DEV_PORT = 5178
export const DEV_TOKEN_FILE = fileURLToPath(new URL('../../.roughcut-dev-token', import.meta.url))
export const WEB_DIST_DIR = fileURLToPath(new URL('../../web/dist', import.meta.url))
