import { mkdir, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { circleWeights, cropToTarget, fitWithin, flattenOnWhite } from '../src/domain/imageInput.ts'
import { defaultThreadLibrary } from '../src/domain/threadLibrary.ts'
import { hexToLinearRgb } from '../src/engine/color.ts'
import { sortLightToDark, suggestPalette } from '../src/engine/palette.ts'
import { renderPreview } from '../src/engine/preview.ts'
import { solve } from '../src/engine/solver.ts'
import { defaultErrorMetric } from '../src/engine/types.ts'
import { defaultFrame } from '../src/ui/projectFile.ts'
import { sampleImages } from '../src/ui/samples.ts'
import { writePixelsAsPng } from './previewImage.ts'

const maxImageSide = 2048
const previewResolution = 600
const totalBudgetMeters = 3000
const colorCount = 4
const outputDirectory = 'public/samples/previews'

async function decodeSample(file: string) {
  const metadata = await sharp(`public/samples/${file}`).rotate().metadata()
  const fitted = fitWithin(metadata.width, metadata.height, maxImageSide)
  const { data } = await sharp(`public/samples/${file}`)
    .rotate()
    .resize(fitted.width, fitted.height, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { ...fitted, rgba: flattenOnWhite(new Uint8ClampedArray(data)) }
}

async function renderSample(sample: (typeof sampleImages)[number]): Promise<void> {
  const image = await decodeSample(sample.file)
  const size = Math.min(image.width, image.height)
  const crop = { left: (image.width - size) / 2, top: (image.height - size) / 2, size }
  const resolution = defaultFrame.simResolution
  const target = cropToTarget(image.rgba, image.width, image.height, crop, resolution)
  const weights = circleWeights(resolution)
  const background = hexToLinearRgb('#FFFFFF')
  const threads = sortLightToDark(
    suggestPalette(target, weights, resolution, defaultThreadLibrary, background, colorCount),
  )
  const layerColors = threads.map((thread) => hexToLinearRgb(thread.hex))

  const startedAt = performance.now()
  const result = solve({
    frame: defaultFrame,
    layerColors,
    background,
    target,
    weights,
    metric: defaultErrorMetric,
    totalBudgetMeters,
  })
  const runtimeSeconds = Math.round((performance.now() - startedAt) / 100) / 10

  const pixels = renderPreview(result.sequences, layerColors, background, defaultFrame, previewResolution)
  await writePixelsAsPng(pixels, previewResolution, `${outputDirectory}/${sample.id}.png`)
  const stats = {
    palette: threads.map(({ id, name, hex }) => ({ id, name, hex })),
    linesPerLayer: result.linesPerLayer,
    metersPerLayer: result.metersPerLayer.map((meters) => Math.round(meters * 10) / 10),
    meanCoverage: Math.round(result.meanCoverage * 1000) / 1000,
    stoppedBecause: result.stoppedBecause,
    runtimeSeconds,
    settings: {
      colors: colorCount,
      budgetMeters: totalBudgetMeters,
      metric: defaultErrorMetric,
      pins: defaultFrame.pinCount,
    },
  }
  await writeFile(`${outputDirectory}/${sample.id}.json`, `${JSON.stringify(stats, null, 2)}\n`)
  const totalLines = result.linesPerLayer.reduce((sum, lines) => sum + lines, 0)
  const totalMeters = stats.metersPerLayer.reduce((sum, meters) => sum + meters, 0)
  console.log(
    `${sample.id}: ${threads.map((thread) => thread.name).join(', ')} | ${totalLines} lines, ${totalMeters.toFixed(1)} m, coverage ${(stats.meanCoverage * 100).toFixed(1)}%, ${result.stoppedBecause}, ${runtimeSeconds} s`,
  )
}

async function main(): Promise<void> {
  await mkdir(outputDirectory, { recursive: true })
  for (const sample of sampleImages) await renderSample(sample)
}

main()
