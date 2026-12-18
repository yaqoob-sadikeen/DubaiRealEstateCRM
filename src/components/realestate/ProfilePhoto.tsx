'use client'

// Staff profile pictures: the round avatar shown everywhere, and the editor
// (upload, take with the camera, remove) used on the profile and team screens.
// Pictures are cropped to a square JPEG on the device before upload, which also
// drops the photo's metadata (location, camera details).

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AVATAR_PX, initialsOf, squareCrop } from '@/lib/avatar'
import { removeAvatarAction, uploadAvatarAction } from '@/lib/crm-actions'
import { btn, Dialog, ErrorText } from './ui'

/** A person's picture, or their initials when they have none. */
export function PersonAvatar({
  name,
  src,
  className,
  alt = '',
}: {
  name: string
  src?: string | null
  className: string
  alt?: string
}) {
  return (
    <span className={`${className} ${src ? 'has-photo' : ''}`}>
      {src ? <img src={src} alt={alt} /> : initialsOf(name)}
    </span>
  )
}

/** Draws the centred square of an image as a JPEG of at most AVATAR_PX pixels. */
function squareJpeg(image: CanvasImageSource, width: number, height: number): Promise<Blob> {
  const { sx, sy, size } = squareCrop(width, height)
  const out = Math.min(AVATAR_PX, size)
  const canvas = document.createElement('canvas')
  canvas.width = out
  canvas.height = out
  const context = canvas.getContext('2d')
  if (!context || !size) return Promise.reject(new Error('Empty image'))
  context.drawImage(image, sx, sy, size, size, 0, 0, out, out)
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Encode failed'))), 'image/jpeg', 0.88),
  )
}

async function fileToSquareJpeg(file: File) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  try {
    return await squareJpeg(bitmap, bitmap.width, bitmap.height)
  } finally {
    bitmap.close()
  }
}

function cameraError(error: unknown) {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Camera access is blocked. Allow the camera for this site in the browser, or upload a photo instead.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found. Upload a photo instead.'
  if (name === 'NotReadableError') return 'The camera is being used by another app. Close it and try again.'
  return 'The camera could not be opened. Upload a photo instead.'
}

/** Chromium's ImageCapture (not in TypeScript's DOM types): reads a frame straight from the camera. */
type FrameGrabber = { grabFrame(): Promise<ImageBitmap> }
type ImageCaptureClass = new (track: MediaStreamTrack) => FrameGrabber

/** Live camera preview with a Capture button (computers; phones use their own camera app). */
function CameraDialog({ onClose, onCapture }: { onClose: () => void; onCapture: (photo: Promise<Blob>) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let stream: MediaStream | null = null
    let closed = false
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('This browser cannot open the camera. Upload a photo instead.')
      return
    }
    navigator.mediaDevices
      // No size asked for: the camera's normal resolution is plenty for 512 px.
      .getUserMedia({ video: { facingMode: 'user' }, audio: false })
      .then((media) => {
        if (closed) return media.getTracks().forEach((track) => track.stop())
        stream = media
        streamRef.current = media
        const video = videoRef.current
        if (!video) return
        video.srcObject = media
        void video.play().catch(() => undefined)
      })
      .catch((reason) => setError(cameraError(reason)))
    return () => {
      closed = true
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  const capture = async () => {
    const video = videoRef.current
    if (!video) return
    // Draw now, while the camera is still on; the dialog closes straight after.
    if (video.videoWidth >= 64) return onCapture(squareJpeg(video, video.videoWidth, video.videoHeight))
    // Some browsers keep a tiny placeholder size on the preview: read the frame from the camera.
    const track = streamRef.current?.getVideoTracks()[0]
    const ImageCapture = (window as unknown as { ImageCapture?: ImageCaptureClass }).ImageCapture
    if (!track || !ImageCapture) return setError('The camera picture could not be read. Upload a photo instead.')
    setReady(false)
    try {
      const frame = await new ImageCapture(track).grabFrame()
      onCapture(squareJpeg(frame, frame.width, frame.height).finally(() => frame.close()))
    } catch {
      setError('The camera picture could not be read. Upload a photo instead.')
    }
  }

  return createPortal(
    <Dialog
      title="Take a profile picture"
      onClose={onClose}
      footer={
        <>
          <button type="button" className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btn.primary} onClick={() => void capture()} disabled={!ready || Boolean(error)}>
            Capture
          </button>
        </>
      }
    >
      {error ? (
        <ErrorText>{error}</ErrorText>
      ) : (
        <div className="mx-auto aspect-square w-full max-w-[300px] overflow-hidden rounded-full bg-[var(--ui-soft)]">
          <video
            ref={videoRef}
            muted
            playsInline
            aria-label="Camera preview"
            onPlaying={() => setReady(true)}
            // Mirrored like a mirror; the saved picture is not.
            className="h-full w-full -scale-x-100 object-cover"
          />
        </div>
      )}
      <p className="mt-3 text-center text-xs !text-[var(--ui-muted)]">
        Centre your face in the circle. Nothing is saved until you press Capture.
      </p>
    </Dialog>,
    document.body,
  )
}

/**
 * Shows a person's picture with Upload photo / Take photo / Remove.
 * Calls onChange with the new picture URL (or null) once it is saved.
 */
export function ProfilePhotoEditor({
  memberId,
  name,
  avatarUrl,
  onChange,
  avatarClassName = 'profile-photo-preview',
}: {
  memberId: string | number
  name: string
  avatarUrl: string | null | undefined
  onChange: (avatarUrl: string | null) => void
  avatarClassName?: string
}) {
  const uploadRef = useRef<HTMLInputElement>(null)
  const selfieRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<'' | 'saving' | 'removing'>('')
  const [error, setError] = useState('')
  const [camera, setCamera] = useState(false)

  const save = async (photo: Promise<Blob>) => {
    setBusy('saving')
    setError('')
    try {
      const blob = await photo
      const form = new FormData()
      form.set('memberId', String(memberId))
      form.set('file', new File([blob], 'profile.jpg', { type: 'image/jpeg' }))
      const result = await uploadAvatarAction(form)
      if (result.ok) onChange(result.data.avatarUrl)
      else setError(result.error)
    } catch {
      setError('This photo could not be read. Try a JPEG or PNG photo.')
    } finally {
      setBusy('')
    }
  }

  const fromInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) void save(fileToSquareJpeg(file))
  }

  const takePhoto = () => {
    setError('')
    // Phones and tablets open their own camera app (front camera); computers use the webcam here.
    if (window.matchMedia('(pointer: coarse)').matches) selfieRef.current?.click()
    else setCamera(true)
  }

  const remove = async () => {
    setBusy('removing')
    setError('')
    const result = await removeAvatarAction(memberId)
    setBusy('')
    if (result.ok) onChange(null)
    else setError(result.error)
  }

  return (
    <div className="ui-scope profile-photo-editor" role="group" aria-label="Profile picture">
      <PersonAvatar name={name} src={avatarUrl} className={avatarClassName} alt={`${name}’s profile picture`} />
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn.small} onClick={() => uploadRef.current?.click()} disabled={Boolean(busy)}>
            {avatarUrl ? 'Change photo' : 'Upload photo'}
          </button>
          <button type="button" className={btn.small} onClick={takePhoto} disabled={Boolean(busy)}>
            Take photo
          </button>
          {avatarUrl && (
            <button type="button" className={btn.small} onClick={() => void remove()} disabled={Boolean(busy)}>
              Remove
            </button>
          )}
        </div>
        <small className="text-xs !text-[var(--ui-muted)]" aria-live="polite">
          {busy === 'saving' ? 'Saving…' : busy === 'removing' ? 'Removing…' : 'Cropped to a square. Colleagues see it beside your name.'}
        </small>
        {error && <ErrorText>{error}</ErrorText>}
      </div>
      <input ref={uploadRef} type="file" accept="image/*" hidden aria-label="Choose a profile picture" onChange={fromInput} />
      <input
        ref={selfieRef}
        type="file"
        accept="image/*"
        capture="user"
        hidden
        aria-label="Take a profile picture"
        onChange={fromInput}
      />
      {camera && (
        <CameraDialog
          onClose={() => setCamera(false)}
          onCapture={(photo) => {
            setCamera(false)
            void save(photo)
          }}
        />
      )}
    </div>
  )
}
