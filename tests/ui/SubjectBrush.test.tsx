// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { SubjectBrush } from '../../src/ui/SubjectBrush.tsx'
import { sampleMask } from '../../src/domain/subjectMask.ts'
import type { GrayImage } from '../../src/domain/subjectMask.ts'
import type { CorrectionTool } from '../../src/ui/PortraitPrepCard.tsx'

afterEach(cleanup)

const resolution = 10
const crop = { left: 100, top: 0, size: 100 }

const paintCenter = (mask: GrayImage, tool: CorrectionTool) => {
  const onMaskChange = vi.fn()
  render(
    <SubjectBrush
      target={new Float32Array(resolution * resolution * 3)}
      resolution={resolution}
      mask={mask}
      sourceWidth={200}
      sourceHeight={100}
      crop={crop}
      tool={tool}
      radius={2}
      onMaskChange={onMaskChange}
    />,
  )
  const canvas = document.querySelector('canvas') as HTMLCanvasElement
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => ({}) })
  canvas.setPointerCapture = () => {}
  fireEvent.pointerDown(canvas, { button: 0, clientX: 50, clientY: 50, pointerId: 1 })
  fireEvent.pointerUp(canvas, { pointerId: 1 })
  return onMaskChange
}

describe('SubjectBrush', () => {
  it('adds the painted area to the subject without touching the given mask', () => {
    const mask: GrayImage = { width: 100, height: 50, values: new Uint8ClampedArray(100 * 50) }
    const onMaskChange = paintCenter(mask, 'add')
    const changed = onMaskChange.mock.calls[0][0] as GrayImage
    expect(sampleMask(changed, 200, 100, 150, 50)).toBeCloseTo(1)
    expect(sampleMask(changed, 200, 100, 105, 5)).toBe(0)
    expect(mask.values.every((value) => value === 0)).toBe(true)
  })

  it('removes the painted area from the subject', () => {
    const mask: GrayImage = { width: 100, height: 50, values: new Uint8ClampedArray(100 * 50).fill(255) }
    const changed = paintCenter(mask, 'remove').mock.calls[0][0] as GrayImage
    expect(sampleMask(changed, 200, 100, 150, 50)).toBe(0)
    expect(sampleMask(changed, 200, 100, 105, 5)).toBe(1)
  })
})

describe('SubjectBrush strokes', () => {
  const buildBrush = (mask: GrayImage, onMaskChange: (mask: GrayImage, stroke: GrayImage) => void) => (
    <SubjectBrush
      target={new Float32Array(resolution * resolution * 3)}
      resolution={resolution}
      mask={mask}
      sourceWidth={200}
      sourceHeight={100}
      crop={crop}
      tool="add"
      radius={2}
      onMaskChange={onMaskChange}
    />
  )

  it('reports the painted area even where the mask did not change', () => {
    const mask: GrayImage = { width: 100, height: 50, values: new Uint8ClampedArray(100 * 50).fill(255) }
    const stroke = paintCenter(mask, 'add').mock.calls[0][1] as GrayImage
    expect(sampleMask(stroke, 200, 100, 150, 50)).toBe(1)
    expect(sampleMask(stroke, 200, 100, 105, 5)).toBe(0)
  })

  it('keeps a running stroke when a new mask arrives', () => {
    const empty = (): GrayImage => ({ width: 100, height: 50, values: new Uint8ClampedArray(100 * 50) })
    const onMaskChange = vi.fn()
    const { rerender } = render(buildBrush(empty(), onMaskChange))
    const canvas = document.querySelector('canvas') as HTMLCanvasElement
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON: () => ({}) })
    canvas.setPointerCapture = () => {}
    fireEvent.pointerDown(canvas, { button: 0, clientX: 50, clientY: 50, pointerId: 1 })
    rerender(buildBrush(empty(), onMaskChange))
    fireEvent.pointerUp(canvas, { pointerId: 1 })
    expect(sampleMask(onMaskChange.mock.calls[0][0] as GrayImage, 200, 100, 150, 50)).toBe(1)
  })
})
