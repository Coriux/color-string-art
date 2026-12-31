import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { sampleImages } from '../../src/ui/samples.ts'

describe('sampleImages', () => {
  it('lists six samples in the agreed order', () => {
    expect(sampleImages.map((sample) => sample.title)).toEqual([
      'Clownfish',
      'Whale tail',
      'Kingfisher',
      'Red poppy',
      'Pearl Earring (Vermeer)',
      'Sunset',
    ])
  })

  it.each(sampleImages)('$title has complete credit data and an existing file', (sample) => {
    expect(sample.author.trim()).not.toBe('')
    expect(['Public domain', 'CC0']).toContain(sample.license)
    expect(sample.sourceUrl).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/)
    expect(existsSync(join(process.cwd(), 'public', 'samples', sample.file))).toBe(true)
  })

  it.each(sampleImages)('$title has a small thumbnail', (sample) => {
    const thumbnail = join(process.cwd(), 'public', 'samples', 'thumbs', sample.file)
    expect(existsSync(thumbnail)).toBe(true)
    expect(statSync(thumbnail).size).toBeLessThan(statSync(join(process.cwd(), 'public', 'samples', sample.file)).size)
  })

  it.each(sampleImages)('$title has a crop that fits inside the shipped image', async (sample) => {
    const { width, height } = await sharp(join(process.cwd(), 'public', 'samples', sample.file)).metadata()
    const { left, top, size } = sample.crop
    expect([left, top, size].every(Number.isInteger)).toBe(true)
    expect(left).toBeGreaterThanOrEqual(0)
    expect(top).toBeGreaterThanOrEqual(0)
    expect(size).toBeGreaterThan(0)
    expect(left + size).toBeLessThanOrEqual(width)
    expect(top + size).toBeLessThanOrEqual(height)
  })

  it('uses unique ids and files', () => {
    expect(new Set(sampleImages.map((sample) => sample.id)).size).toBe(sampleImages.length)
    expect(new Set(sampleImages.map((sample) => sample.file)).size).toBe(sampleImages.length)
  })
})
