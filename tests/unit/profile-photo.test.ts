import { describe, expect, it } from 'vitest'
import { initialsOf, squareCrop } from '@/lib/avatar'
import { imageType } from '@/lib/image-type'

describe('profile pictures', () => {
  it('crops the centred square of wide, tall and square pictures', () => {
    expect(squareCrop(800, 400)).toEqual({ sx: 200, sy: 0, size: 400 })
    expect(squareCrop(300, 1000)).toEqual({ sx: 0, sy: 350, size: 300 })
    expect(squareCrop(512, 512)).toEqual({ sx: 0, sy: 0, size: 512 })
  })

  it('shows up to two capital initials', () => {
    expect(initialsOf('Vishwa')).toBe('V')
    expect(initialsOf('suhail  sadikeen')).toBe('SS')
    expect(initialsOf('Ana Maria de Souza')).toBe('AM')
    expect(initialsOf('')).toBe('')
  })

  it('accepts only real JPEG, PNG and WebP bytes', () => {
    expect(imageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe('image/jpeg')
    expect(imageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('image/png')
    expect(imageType(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'binary'))).toBe('image/webp')
    expect(imageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
    expect(imageType(Buffer.from('GIF89a'))).toBeNull()
  })
})
