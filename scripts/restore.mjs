// Restores a backup made by `npm run db:backup`: replaces the database and the
// uploaded documents with the backup's copies.
//
//   npm run db:restore -- backups/2026-12-10_153000
//
// It asks you to type RESTORE before changing anything. Stop the app first.
// Tip: take a fresh backup before restoring, so you can undo.

import { spawn } from 'node:child_process'
import { createReadStream, existsSync } from 'node:fs'
import { cp, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { createInterface } from 'node:readline/promises'
import { pipeline } from 'node:stream/promises'
import { createGunzip } from 'node:zlib'
import { connection, mysqlTool } from './mysql-tools.mjs'

async function main() {
  const folder = process.argv[2] && path.resolve(process.argv[2])
  if (!folder || !existsSync(path.join(folder, 'database.sql.gz'))) {
    console.error('Usage: npm run db:restore -- backups/<date_time>')
    console.error('The folder must contain database.sql.gz (made by npm run db:backup).')
    process.exit(1)
  }
  const manifest = JSON.parse(await readFile(path.join(folder, 'manifest.json'), 'utf8').catch(() => '{}'))
  const { database, args, env } = connection()

  console.log(`Backup:   ${folder}`)
  console.log(`Made at:  ${manifest.createdAt ?? 'unknown'}`)
  console.log(`Replaces: database "${database}" and the uploaded documents folder.`)
  console.log('Everything saved after this backup will be lost.')
  const ask = createInterface({ input: process.stdin, output: process.stdout })
  const answer = await ask.question('Type RESTORE to continue: ')
  ask.close()
  if (answer.trim() !== 'RESTORE') {
    console.log('Cancelled. Nothing was changed.')
    return
  }

  // 1. Database.
  const mysql = spawn(mysqlTool('mysql'), [...args, database], { env, stdio: ['pipe', 'inherit', 'pipe'] })
  let stderr = ''
  mysql.stderr.on('data', (chunk) => (stderr += chunk))
  const exited = new Promise((resolve, reject) => {
    mysql.on('error', reject)
    mysql.on('close', resolve)
  })
  await pipeline(createReadStream(path.join(folder, 'database.sql.gz')), createGunzip(), mysql.stdin)
  const code = await exited
  if (code !== 0) {
    throw new Error(`mysql failed (exit ${code}): ${stderr.replace(/.*Using a password.*\n?/g, '').trim()}`)
  }

  // 2. Documents.
  const storage = path.resolve(process.env.STORAGE_DIR || 'storage')
  const saved = path.join(folder, 'storage')
  await rm(storage, { recursive: true, force: true })
  if (existsSync(saved)) await cp(saved, storage, { recursive: true })

  console.log('Restore complete. Start the app again.')
}

main().catch((error) => {
  console.error(`Restore failed: ${error.message}`)
  process.exitCode = 1
})
