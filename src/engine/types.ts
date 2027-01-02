export type Rgb = readonly [number, number, number]

export type ErrorMetric = 'linearRgb' | 'oklab'

export const defaultErrorMetric: ErrorMetric = 'oklab'

export type WrapDirection = 'cw' | 'ccw'

export type SolverEngine = 'layered' | 'classic'

export interface FrameConfig {
  pinCount: number
  hoopDiameterMm: number
  nailDiameterMm: number
  threadDiameterMm: number
  minPinGap: number
  simResolution: number
}

export interface StringStep {
  pin: number
  direction: WrapDirection
}

export interface LayerSequence {
  start: StringStep
  steps: StringStep[]
}

export interface Thread {
  id: string
  name: string
  hex: string
  vendorCode?: string
}
