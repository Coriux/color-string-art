import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseSamplePreviewStats } from '../../src/ui/samplePreview.ts'
import { sampleImages } from '../../src/ui/samples.ts'
import { defaultFrame, defaultTotalBudgetMeters } from '../../src/ui/projectFile.ts'
import { defaultErrorMetric } from '../../src/engine/types.ts'

const previewPath = (id: string, extension: string) => join(process.cwd(), 'public', 'samples', 'previews', `${id}.${extension}`)

const validStats = {
  palette: [{ id: 'gelb', name: 'Yellow', hex: '#FFD500' }],
  linesPerLayer: [120],
  metersPerLayer: [55.5],
  meanCoverage: 0.42,
  stoppedBecause: 'budget',
  runtimeSeconds: 12.3,
  settings: { colors: 4, budgetMeters: 3000, metric: 'linearRgb', pins: 288 },
}

describe('precomputed sample previews', () => {
  it.each(sampleImages)('$title has a preview image and stats computed with the current defaults', (sample) => {
    expect(existsSync(previewPath(sample.id, 'png'))).toBe(true)
    const stats = parseSamplePreviewStats(JSON.parse(readFileSync(previewPath(sample.id, 'json'), 'utf8')))
    expect(stats.palette.length).toBeGreaterThan(0)
    expect(stats.metersPerLayer).toHaveLength(stats.palette.length)
    expect(stats.linesPerLayer).toHaveLength(stats.palette.length)
    expect(stats.settings).toEqual({ colors: 4, budgetMeters: defaultTotalBudgetMeters, metric: defaultErrorMetric, pins: defaultFrame.pinCount })
  })
})

describe('parseSamplePreviewStats', () => {
  it('accepts well-formed stats', () => {
    expect(parseSamplePreviewStats(validStats).meanCoverage).toBe(0.42)
  })

  it.each([
    ['null', null],
    ['missing palette', { ...validStats, palette: undefined }],
    ['empty palette', { ...validStats, palette: [] }],
    ['palette entry without hex', { ...validStats, palette: [{ id: 'a', name: 'A' }] }],
    ['mismatched layer counts', { ...validStats, metersPerLayer: [1, 2] }],
    ['non-numeric meters', { ...validStats, metersPerLayer: ['x'] }],
    ['coverage out of range', { ...validStats, meanCoverage: 1.5 }],
    ['unknown stop reason', { ...validStats, stoppedBecause: 'later' }],
    ['missing settings', { ...validStats, settings: undefined }],
  ])('rejects %s', (_label, input) => {
    expect(() => parseSamplePreviewStats(input)).toThrow()
  })
})
