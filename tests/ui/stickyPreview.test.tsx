// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { AdjustStep } from '../../src/ui/AdjustStep.tsx'
import { MaskBrush } from '../../src/ui/MaskBrush.tsx'
import { neutralAdjustments } from '../../src/domain/imageAdjustments.ts'

afterEach(cleanup)

const resolution = 4
const stylesheet = readFileSync(resolve(process.cwd(), 'src/ui/App.css'), 'utf8')

describe('preview stays in view while the settings scroll', () => {
  it('marks the Adjust preview column as sticky', () => {
    const { container } = render(
      <AdjustStep target={new Float32Array(resolution * resolution * 3).fill(0.5)} resolution={resolution} adjustments={neutralAdjustments} onAdjustmentsChange={vi.fn()} />,
    )
    expect(container.querySelector('.split-main')?.classList.contains('split-main-sticky')).toBe(true)
  })

  it('marks the Brush canvas column as sticky', () => {
    const { container } = render(
      <MaskBrush
        target={new Float32Array(resolution * resolution * 3)}
        resolution={resolution}
        initialWeights={new Float32Array(resolution * resolution).fill(1)}
        focusMode={false}
        onWeightsChange={vi.fn()}
        onFocusModeChange={vi.fn()}
      />,
    )
    expect(container.querySelector('.split-main')?.classList.contains('split-main-sticky')).toBe(true)
  })

  it('makes the sticky column stick only on desktop widths', () => {
    const desktopRule = /@media \(min-width: 801px\) \{\s*\.split-main-sticky \{[^}]*position: sticky;[^}]*top: [^;]+;[^}]*\}/
    expect(stylesheet).toMatch(desktopRule)
  })
})
