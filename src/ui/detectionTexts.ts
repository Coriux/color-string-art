import type { DetectionErrorKind } from './subjectDetection.ts'

export const transparentFallback = 'A PNG with a transparent background works instead.'
export const detectionErrorTexts: Record<Exclude<DetectionErrorKind, 'cancelled'>, string> = {
  memory: `Not enough memory for the subject detection on this device. Close other tabs and try again. ${transparentFallback}`,
  network: 'The subject detection could not be downloaded. Check your connection and try again.',
  unsupported: `This browser cannot run the subject detection. ${transparentFallback}`,
  failed: `The subject detection failed. Try again. ${transparentFallback}`,
}
