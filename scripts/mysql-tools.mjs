// Shared helpers for the backup and restore scripts.

import { existsSync } from 'node:fs'
import path from 'node:path'

const WINDOWS_MYSQL_BIN = 'C:\\Program Files\\MySQL\\MySQL Server 8.0\\bin'

export function mysqlTool(name) {
  const override = process.env[`${name.toUpperCase()}_PATH`]
  if (override) return override
  const windowsPath = path.join(WINDOWS_MYSQL_BIN, `${name}.exe`)
  return process.platform === 'win32' && existsSync(windowsPath) ? windowsPath : name
}

/** mysql/mysqldump connection arguments from DATABASE_URL; the password goes in the environment, never on the command line. */
export function connection() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set in .env.local')
  const url = new URL(process.env.DATABASE_URL)
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname)
  return {
    database: decodeURIComponent(url.pathname.slice(1)),
    args: [
      `--host=${url.hostname.replace(/^\[|\]$/g, '')}`,
      `--port=${url.port || 3306}`,
      `--user=${decodeURIComponent(url.username)}`,
      // Same rule as the app: always encrypted; verify certificates off-machine.
      `--ssl-mode=${local ? 'REQUIRED' : 'VERIFY_IDENTITY'}`,
    ],
    env: { ...process.env, MYSQL_PWD: decodeURIComponent(url.password) },
  }
}
