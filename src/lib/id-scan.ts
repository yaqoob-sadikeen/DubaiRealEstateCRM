'use client'

// Reads a passport photo page or the back of an Emirates ID on the device:
// tesseract.js (WebAssembly) runs in a Web Worker with the files in public/ocr
// (scripts/copy-ocr-assets.mjs). Nothing is uploaded; the OCR library is only
// downloaded the first time someone scans.

import { parseMrz, type MrzResult } from '@/lib/mrz'

const MRZ_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<'

/** The photo as a grey canvas (optionally only its lower part, where the MRZ is). */
async function preparedImage(file: Blob, fromTop = 0) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, 2000 / bitmap.width)
  const sy = Math.round(bitmap.height * fromTop)
  const width = Math.round(bitmap.width * scale)
  const height = Math.round((bitmap.height - sy) * scale)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bitmap, 0, sy, bitmap.width, bitmap.height - sy, 0, 0, width, height)
  bitmap.close()
  // Grey only: tesseract binarises the image itself (stretching the contrast
  // here made it misread printed MRZ characters in testing).
  const image = ctx.getImageData(0, 0, width, height)
  const px = image.data
  for (let i = 0; i < px.length; i += 4) {
    px[i] = px[i + 1] = px[i + 2] = (px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 1000
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}

const score = (result: MrzResult | null) => (result ? Object.values(result.checks).filter(Boolean).length : -1)

/**
 * Reads the machine-readable zone of an ID photo. Returns null when no MRZ was
 * found; check `valid` (all check digits matched) before trusting the numbers.
 */
export async function scanIdDocument(file: Blob, onProgress?: (fraction: number) => void): Promise<MrzResult | null> {
  const { createWorker, OEM, PSM } = await import('tesseract.js')
  const passes: Array<{ fromTop: number; psm: (typeof PSM)[keyof typeof PSM] }> = [
    { fromTop: 0.45, psm: PSM.SINGLE_BLOCK }, // the MRZ sits at the bottom of the photo page / card back
    { fromTop: 0, psm: PSM.AUTO }, // the whole photo, in case it was framed differently
  ]
  let pass = 0
  const worker = await createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: '/ocr/worker.min.js',
    corePath: '/ocr',
    langPath: '/ocr',
    gzip: true,
    workerBlobURL: false,
    logger: (message) => {
      if (message.status === 'recognizing text') onProgress?.((pass + message.progress) / passes.length)
    },
  })
  try {
    let best: MrzResult | null = null
    for (const { fromTop, psm } of passes) {
      await worker.setParameters({ tessedit_char_whitelist: MRZ_CHARS, tessedit_pageseg_mode: psm })
      const { data } = await worker.recognize(await preparedImage(file, fromTop))
      const result = parseMrz(data.text)
      if (score(result) > score(best)) best = result
      if (best?.valid) break
      pass++
    }
    onProgress?.(1)
    return best
  } finally {
    await worker.terminate()
  }
}
