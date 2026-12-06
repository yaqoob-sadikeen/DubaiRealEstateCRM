import 'server-only'

import { mkdir, readFile, unlink, writeFile } from 'fs/promises'
import path from 'path'

// Private file storage for client documents.
//
// Files are kept on the server's disk, outside `public/`, so they can only be
// downloaded through the permission-checked route in
// src/app/(frontend)/api/documents/[id]/route.ts.
//
// STORAGE_DIR picks the folder (default: ./storage). When you host on a
// platform without a persistent disk (e.g. Vercel), swap these three functions
// for S3/R2 calls; nothing else needs to change.

// A runtime folder, not source code: tell the bundler not to trace it.
const root = path.resolve(
  /*turbopackIgnore: true*/ process.env.STORAGE_DIR || path.join(process.cwd(), 'storage'),
)

const fullPath = (key: string) => {
  const resolved = path.resolve(root, key)
  if (!resolved.startsWith(root + path.sep)) throw new Error('Invalid storage key.')
  return resolved
}

export async function saveFile(key: string, bytes: Buffer) {
  const target = fullPath(key)
  await mkdir(path.dirname(target), { recursive: true })
  await writeFile(target, bytes)
}

export async function readStoredFile(key: string) {
  return readFile(fullPath(key))
}

export async function deleteStoredFile(key: string) {
  await unlink(fullPath(key)).catch(() => undefined)
}
