// Creates the key pair the server uses to sign push notifications (VAPID) and
// adds it to .env.local. The private key is written to the file only, never
// printed. Restart the CRM afterwards.
//
//   npm run push:keys            (refuses if keys already exist)
//   npm run push:keys -- --force (replaces them: every device must turn notifications on again)

import { existsSync, readFileSync, writeFileSync } from 'fs'
import { generateVAPIDKeys } from 'web-push'

const file = '.env.local'
const force = process.argv.includes('--force')
const current = existsSync(file) ? readFileSync(file, 'utf8') : ''
const has = (name) => new RegExp(`^\\s*${name}\\s*=`, 'm').test(current)

if (has('VAPID_PRIVATE_KEY') && !force) {
  console.log('Push keys already exist in .env.local. Nothing changed.')
  console.log('To replace them (all devices must turn notifications on again): npm run push:keys -- --force')
  process.exit(0)
}

const { publicKey, privateKey } = generateVAPIDKeys()
const kept = current
  .split(/\r?\n/)
  .filter((line) => !/^\s*(NEXT_PUBLIC_VAPID_PUBLIC_KEY|VAPID_PRIVATE_KEY)\s*=/.test(line))
  .join('\n')
  .replace(/\n*$/, '')
const block = [
  '',
  '# Push notifications (created by npm run push:keys). Keep VAPID_PRIVATE_KEY secret.',
  `NEXT_PUBLIC_VAPID_PUBLIC_KEY=${publicKey}`,
  `VAPID_PRIVATE_KEY=${privateKey}`,
  ...(has('VAPID_SUBJECT') ? [] : ['# Contact address push services may use (set to a real company address before going live):', '# VAPID_SUBJECT=mailto:it@your-company.com']),
  '',
].join('\n')
writeFileSync(file, `${kept}\n${block}`)
console.log(`Push keys ${force ? 'replaced' : 'added'} in ${file}. Restart the CRM (and rebuild for production) to use them.`)
