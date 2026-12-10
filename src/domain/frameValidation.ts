import type { FrameConfig } from '../engine/types.ts'

export const validateFrame = (frame: FrameConfig): string | null => {
  const positives = [frame.hoopDiameterMm, frame.nailDiameterMm, frame.threadDiameterMm]
  if (positives.some((value) => !Number.isFinite(value) || value <= 0)) {
    return 'Diameters must be positive numbers.'
  }
  if (!Number.isInteger(frame.pinCount) || frame.pinCount < 3) {
    return 'The pin count must be a whole number of at least 3.'
  }
  if (!Number.isInteger(frame.minPinGap) || frame.minPinGap < 1) {
    return 'The minimum gap must be a whole number of at least 1.'
  }
  if (frame.minPinGap >= frame.pinCount / 2) {
    return 'The minimum gap must be smaller than half the pin count.'
  }
  return null
}
