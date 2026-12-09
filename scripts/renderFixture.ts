import { mkdir } from 'node:fs/promises'
import sharp from 'sharp'
import { defaultThreadLibrary } from '../src/domain/threadLibrary.ts'
import { hexToLinearRgb, srgbToLinear } from '../src/engine/color.ts'
import { sortLightToDark } from '../src/engine/palette.ts'
import { renderPreview } from '../src/engine/preview.ts'
import { solve } from '../src/engine/solver.ts'
import type { ErrorMetric, FrameConfig } from '../src/engine/types.ts'

const frame: FrameConfig = {
  pinCount: 288,
  hoopDiameterMm: 630,
  nailDiameterMm: 1.5,
  threadDiameterMm: 0.22,
  minPinGap: 20,
  simResolution: 400,
}
const previewResolution = 1400
const totalBudgetMeters = 3000
const paletteIds = ['tuerkis', 'gelb', 'orange', 'schwarz']
const metrics: ErrorMetric[] = ['linearRgb', 'oklab']

async function loadTarget(resolution: number): Promise<{ target: Float32Array; weights: Float32Array }> {
  const { data } = await sharp('tests/fixtures/clownfish.jpg')
    .extract({ left: 150, top: 0, width: 520, height: 520 })
    .resize(resolution, resolution)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const pixelCount = resolution * resolution
  const target = new Float32Array(pixelCount * 3)
  const weights = new Float32Array(pixelCount)
  const center = (resolution - 1) / 2
  for (let index = 0; index < pixelCount * 3; index++) target[index] = srgbToLinear(data[index] / 255)
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      weights[y * resolution + x] = Math.hypot(x - center, y - center) <= resolution / 2 ? 1 : 0
    }
  }
  return { target, weights }
}

async function main(): Promise<void> {
  await mkdir('fixture-out', { recursive: true })
  const threads = sortLightToDark(
    paletteIds.map((id) => {
      const thread = defaultThreadLibrary.find((candidate) => candidate.id === id)
      if (!thread) throw new Error(`Faden ${id} fehlt`)
      return thread
    }),
  )
  const layerColors = threads.map((thread) => hexToLinearRgb(thread.hex))
  const background = hexToLinearRgb('#FFFFFF')
  const { target, weights } = await loadTarget(frame.simResolution)
  console.log(`Palette (hell nach dunkel): ${threads.map((thread) => thread.name).join(', ')}`)

  for (const metric of metrics) {
    const startedAt = performance.now()
    const result = solve({
      frame,
      layerColors,
      background,
      target,
      weights,
      metric,
      totalBudgetMeters,
    })
    const seconds = (performance.now() - startedAt) / 1000
    const pixels = renderPreview(result.sequences, layerColors, background, frame, previewResolution)
    await sharp(Buffer.from(pixels.buffer), {
      raw: { width: previewResolution, height: previewResolution, channels: 4 },
    })
      .png()
      .toFile(`fixture-out/${metric}.png`)
    console.log(`\nMetrik ${metric}`)
    threads.forEach((thread, layer) => {
      console.log(
        `  ${thread.name}: ${result.linesPerLayer[layer]} Linien, ${result.metersPerLayer[layer].toFixed(1)} m`,
      )
    })
    console.log(`  Mittlere Deckung: ${(result.meanCoverage * 100).toFixed(1)} %`)
    console.log(`  Abbruch: ${result.stoppedBecause}`)
    console.log(`  Laufzeit: ${seconds.toFixed(1)} s`)
  }
}

main()
