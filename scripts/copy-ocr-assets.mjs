// Copies the on-device OCR engine (tesseract.js) and its English model into
// public/ocr/, so ID scans run in the browser from this server only: no CDN,
// and the photo never leaves the device. Runs after install and before
// dev/build; the copied files are not committed (.gitignore).

import { copyFileSync, existsSync, mkdirSync, statSync } from 'fs'
import { createRequire } from 'module'
import path from 'path'

const require = createRequire(import.meta.url)
const out = path.join(process.cwd(), 'public', 'ocr')

const tesseract = path.dirname(require.resolve('tesseract.js/package.json'))
const core = path.dirname(require.resolve('tesseract.js-core/package.json', { paths: [tesseract] }))
const eng = path.dirname(require.resolve('@tesseract.js-data/eng/package.json'))

const files = [
  [path.join(tesseract, 'dist', 'worker.min.js'), 'worker.min.js'],
  // LSTM-only builds; the worker picks the fastest one the phone supports.
  ...['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js'].map(
    (name) => [path.join(core, name), name],
  ),
  // The compact "best (integer)" English model, 2.9 MB.
  [path.join(eng, '4.0.0_best_int', 'eng.traineddata.gz'), 'eng.traineddata.gz'],
]

mkdirSync(out, { recursive: true })
let copied = 0
for (const [from, name] of files) {
  const to = path.join(out, name)
  if (existsSync(to) && statSync(to).size === statSync(from).size) continue
  copyFileSync(from, to)
  copied++
}
console.log(copied ? `OCR files copied to public/ocr (${copied}).` : 'OCR files up to date.')
