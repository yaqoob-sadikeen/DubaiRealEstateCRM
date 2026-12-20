'use client'

// Prepares the brochure's pictures in the browser: the property photos are
// fetched with the signed-in session (never made public), cropped to the
// brochure's boxes and re-encoded as JPEG (which also drops photo metadata such
// as GPS); the official logo is drawn on white, unchanged.

import { HERO_BOX, LOGO_HEIGHT, MAX_THUMBS, THUMB_BOX, brochurePdf, type BrochureImage } from './brochure'
import type { PropertyItem } from './crm-types'

/** Pixels per point: sharp enough on paper and phones, small enough for WhatsApp. */
const SCALE = 2.2

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('image'))
    image.src = src
  })

async function toJpeg(canvas: HTMLCanvasElement, quality = 0.82): Promise<BrochureImage> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
  if (!blob) throw new Error('jpeg')
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height }
}

/** Fills the box with the photo (cropping the edges, like CSS object-fit: cover). */
async function coverPhoto(url: string, box: { width: number; height: number }): Promise<BrochureImage> {
  const response = await fetch(url, { credentials: 'same-origin' })
  if (!response.ok) throw new Error('photo')
  const objectUrl = URL.createObjectURL(await response.blob())
  try {
    const image = await loadImage(objectUrl)
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(box.width * SCALE)
    canvas.height = Math.round(box.height * SCALE)
    const scale = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight)
    const width = image.naturalWidth * scale
    const height = image.naturalHeight * scale
    const context = canvas.getContext('2d')!
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height)
    return await toJpeg(canvas)
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

/** The official artwork for white backgrounds, drawn as-is on the page's white. */
async function logoImage(): Promise<BrochureImage | null> {
  try {
    const image = await loadImage('/brand/svish-realty-primary.svg')
    const height = Math.round(LOGO_HEIGHT * SCALE * 2)
    const width = Math.round((height * (image.naturalWidth || 612)) / (image.naturalHeight || 546))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')!
    // The brochure page itself is white; JPEG has no transparency.
    context.fillStyle = 'white'
    context.fillRect(0, 0, width, height)
    context.drawImage(image, 0, 0, width, height)
    return await toJpeg(canvas, 0.92)
  } catch {
    return null
  }
}

/** Builds the brochure PDF for a property, as a File ready to share or download. */
export async function makeBrochure(property: PropertyItem, agent: { name: string; email?: string }, fileName: string) {
  const photos = property.photos.slice(0, 1 + MAX_THUMBS)
  const [logo, ...images] = await Promise.all([
    logoImage(),
    ...photos.map((photo, index) => coverPhoto(photo.url, index === 0 ? HERO_BOX : THUMB_BOX).catch(() => null)),
  ])
  const [hero, ...thumbs] = images
  const bytes = brochurePdf({
    property,
    agentName: agent.name,
    agentEmail: agent.email,
    logo,
    hero,
    thumbs: thumbs.filter((thumb): thumb is BrochureImage => Boolean(thumb)),
  })
  return new File([bytes as BlobPart], fileName, { type: 'application/pdf' })
}
