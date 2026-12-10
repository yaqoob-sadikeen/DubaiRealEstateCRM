// Backs up the CRM: the MySQL database (compressed) and the uploaded client
// documents, into backups/<date_time>/. Keeps the newest BACKUP_KEEP backups.
//
//   npm run db:backup
//
// Settings (optional, in .env.local):
//   BACKUP_DIR    where to put backups (default ./backups). Pointing this at a
//                 OneDrive / Google Drive folder gives you an off-site copy.
//   BACKUP_KEEP   how many backups to keep (default 14)
//   MYSQLDUMP_PATH  full path to mysqldump if it isn't found automatically

import { spawn } from 'node:child_process'
import { createWriteStream, existsSync } from 'node:fs'
import { cp, mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createGzip } from 'node:zlib'
import { connection, mysqlTool } from './mysql-tools.mjs'

const stamp = () => {
  const now = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
}

async function folderSize(folder) {
  if (!existsSync(folder)) return { files: 0, bytes: 0 }
  let files = 0
  let bytes = 0
  for (const entry of await readdir(folder, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue
    files++
    bytes += (await stat(path.join(entry.parentPath ?? entry.path, entry.name))).size
  }
  return { files, bytes }
}

async function main() {
  const root = path.resolve(process.env.BACKUP_DIR || 'backups')
  const keep = Math.max(1, Number(process.env.BACKUP_KEEP) || 14)
  const target = path.join(root, stamp())
  await mkdir(target, { recursive: true })
  const { database, args, env } = connection()

  // 1. Database: a consistent snapshot without locking the app.
  const dumpFile = path.join(target, 'database.sql.gz')
  const dump = spawn(
    mysqlTool('mysqldump'),
    [...args, '--single-transaction', '--routines', '--triggers', '--no-tablespaces', '--set-gtid-purged=OFF', database],
    { env, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  let stderr = ''
  dump.stderr.on('data', (chunk) => (stderr += chunk))
  const exited = new Promise((resolve, reject) => {
    dump.on('error', reject)
    dump.on('close', resolve)
  })
  await pipeline(dump.stdout, createGzip(), createWriteStream(dumpFile))
  const code = await exited
  if (code !== 0) {
    await rm(target, { recursive: true, force: true })
    throw new Error(`mysqldump failed (exit ${code}): ${stderr.replace(/.*Using a password.*\n?/g, '').trim()}`)
  }

  // 2. Uploaded documents.
  const storage = path.resolve(process.env.STORAGE_DIR || 'storage')
  if (existsSync(storage)) await cp(storage, path.join(target, 'storage'), { recursive: true })
  const docs = await folderSize(path.join(target, 'storage'))

  const manifest = {
    createdAt: new Date().toISOString(),
    database,
    databaseFile: 'database.sql.gz',
    databaseBytes: (await stat(dumpFile)).size,
    documents: docs,
  }
  await writeFile(path.join(target, 'manifest.json'), JSON.stringify(manifest, null, 2))

  // 3. Keep only the newest backups.
  const all = (await readdir(root, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && /^\d{4}-\d{2}-\d{2}_\d{6}$/.test(entry.name))
    .map((entry) => entry.name)
    .sort()
  for (const old of all.slice(0, Math.max(0, all.length - keep))) {
    await rm(path.join(root, old), { recursive: true, force: true })
  }

  console.log(`Backup saved to ${target}`)
  console.log(`  database: ${(manifest.databaseBytes / 1024).toFixed(1)} KB compressed`)
  console.log(`  documents: ${docs.files} file(s), ${(docs.bytes / 1024 / 1024).toFixed(2)} MB`)
  console.log(`  keeping the newest ${keep} backups in ${root}`)
}

main().catch((error) => {
  console.error(`Backup failed: ${error.message}`)
  process.exitCode = 1
})
