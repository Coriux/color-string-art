import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { classicDefaults, createClassicSolver } from '../../src/engine/classic.ts'

const fixture = (name: string) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url))

const loadSyntheticGray = async () => {
  const { data, info } = await sharp(fixture('classic-synthetic.png')).grayscale().raw().toBuffer({ resolveWithObject: true })
  return { gray: new Uint8Array(data), size: info.width }
}

describe('classic solver core', () => {
  it('reproduces the original 2019 script pin for pin on the synthetic image', async () => {
    const { gray, size } = await loadSyntheticGray()
    const expected = JSON.parse(await readFile(fixture('classic-synthetic-expected.json'), 'utf8')) as number[]
    const solver = createClassicSolver(gray, size, classicDefaults)
    const sequence = [solver.pin]
    for (let line = 1; line < expected.length; line++) sequence.push(solver.nextPin())
    expect(sequence.length).toBe(3501)
    expect(sequence).toEqual(expected)
  }, 60_000)
})
