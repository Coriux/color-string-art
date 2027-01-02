import { mkdir, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { circleWeights, cropToTarget, fitWithin, flattenOnWhite } from '../src/domain/imageInput.ts'
import { adjustmentLimits, neutralAdjustments } from '../src/domain/imageAdjustments.ts'
import { solverTarget, solverWeights } from '../src/domain/solverInput.ts'
import { defaultThreadLibrary } from '../src/domain/threadLibrary.ts'
import { hexToLinearRgb } from '../src/engine/color.ts'
import { defaultChromaWeight, vividChromaWeight } from '../src/engine/layerStack.ts'
import { sortLightToDark, suggestPalette } from '../src/engine/palette.ts'
import { renderPreview } from '../src/engine/preview.ts'
import { solve } from '../src/engine/solver.ts'
import type { SolveResult } from '../src/engine/solver.ts'
import { defaultErrorMetric } from '../src/engine/types.ts'
import type { Rgb, Thread } from '../src/engine/types.ts'
import { defaultFrame, defaultTotalBudgetMeters } from '../src/ui/projectFile.ts'
import { sampleImages } from '../src/ui/samples.ts'
import type { SampleImage } from '../src/ui/samples.ts'
import { writePixelsAsPng } from './previewImage.ts'

const maxImageSide = 2048
const previewResolution = 600
const colorCount = 4
const vividSaturation = adjustmentLimits.saturation.max
const outputDirectory = 'public/samples/previews'

interface PaletteRun {
  threads: Thread[]
  layerColors: Rgb[]
  result: SolveResult
  runtimeSeconds: number
}

async function decodeSample(file: string) {
  const metadata = await sharp(`public/samples/${file}`).rotate().metadata()
  const fitted = fitWithin(metadata.width, metadata.height, maxImageSide)
  const { data } = await sharp(`public/samples/${file}`)
    .rotate()
    .resize(fitted.width, fitted.height, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { ...fitted, scale: fitted.width / metadata.width, rgba: flattenOnWhite(new Uint8ClampedArray(data)) }
}

function runPalette(
  target: Float32Array,
  weights: Float32Array,
  background: Rgb,
  vivid: boolean,
): PaletteRun {
  const resolution = defaultFrame.simResolution
  const threads = sortLightToDark(
    suggestPalette(target, weights, resolution, defaultThreadLibrary, background, colorCount, [], [], { vivid, saturation: vivid ? vividSaturation : 0 }),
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
    chromaWeight: vivid ? vividChromaWeight : defaultChromaWeight,
    totalBudgetMeters: defaultTotalBudgetMeters,
  })
  const runtimeSeconds = Math.round((performance.now() - startedAt) / 100) / 10
  return { threads, layerColors, result, runtimeSeconds }
}

const roundedMeters = (result: SolveResult): number[] => result.metersPerLayer.map((meters) => Math.round(meters * 10) / 10)

function summaryLine(label: string, run: PaletteRun): string {
  const totalLines = run.result.linesPerLayer.reduce((sum, lines) => sum + lines, 0)
  const totalMeters = roundedMeters(run.result).reduce((sum, meters) => sum + meters, 0)
  const coverage = Math.round(run.result.meanCoverage * 1000) / 10
  return `${label}: ${run.threads.map((thread) => thread.name).join(', ')} | ${totalLines} lines, ${totalMeters.toFixed(1)} m, coverage ${coverage.toFixed(1)}%, ${run.result.stoppedBecause}, ${run.runtimeSeconds} s`
}

async function renderSample(sample: SampleImage): Promise<void> {
  const image = await decodeSample(sample.file)
  const crop = { left: sample.crop.left * image.scale, top: sample.crop.top * image.scale, size: sample.crop.size * image.scale }
  const resolution = defaultFrame.simResolution
  const croppedTarget = cropToTarget(image.rgba, image.width, image.height, crop, resolution)
  const target = solverTarget(croppedTarget, { adjustments: neutralAdjustments })
  const vividTarget = solverTarget(croppedTarget, { adjustments: { ...neutralAdjustments, enabled: true, saturation: vividSaturation } })
  const weights = solverWeights(circleWeights(resolution), { focusMode: false })
  const background = hexToLinearRgb('#FFFFFF')

  const normal = runPalette(target, weights, background, false)
  const pixels = renderPreview(normal.result.sequences, normal.layerColors, background, defaultFrame, previewResolution)
  await writePixelsAsPng(pixels, previewResolution, `${outputDirectory}/${sample.id}.png`)
  const stats = {
    palette: normal.threads.map(({ id, name, hex }) => ({ id, name, hex })),
    linesPerLayer: normal.result.linesPerLayer,
    metersPerLayer: roundedMeters(normal.result),
    meanCoverage: Math.round(normal.result.meanCoverage * 1000) / 1000,
    stoppedBecause: normal.result.stoppedBecause,
    runtimeSeconds: normal.runtimeSeconds,
    settings: {
      colors: colorCount,
      budgetMeters: defaultTotalBudgetMeters,
      metric: defaultErrorMetric,
      pins: defaultFrame.pinCount,
    },
  }
  await writeFile(`${outputDirectory}/${sample.id}.json`, `${JSON.stringify(stats, null, 2)}\n`)
  console.log(summaryLine(sample.id, normal))

  const vivid = runPalette(vividTarget, weights, background, true)
  console.log(summaryLine(`${sample.id} (vivid, not saved)`, vivid))
}

async function main(): Promise<void> {
  await mkdir(outputDirectory, { recursive: true })
  for (const sample of sampleImages) await renderSample(sample)
}

main()
