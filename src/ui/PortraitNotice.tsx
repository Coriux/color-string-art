import { detectionErrorTexts } from './detectionTexts.ts'
import type { DetectionErrorKind } from './subjectDetection.ts'

export type PortraitNoticeContent =
  | { kind: 'prepFailed'; onRetry: () => void; onSwitchOff: () => void }
  | { kind: 'noSubject'; onDetect: (() => void) | undefined; onSwitchOff: () => void }
  | { kind: 'detecting' }
  | { kind: 'detectionFailed'; errorKind: Exclude<DetectionErrorKind, 'cancelled'>; onRetry: () => void }

const prepFailedText = 'The portrait could not be prepared. Try again, or switch the portrait prep off to continue with the original photo.'
const noSubjectText = 'Portrait prep is on, but no subject has been detected yet. Until then the original photo is used.'
const detectingText = 'Finding the subject… Until it is found, the original photo is used.'

export function PortraitNotice({ notice }: { notice: PortraitNoticeContent }) {
  if (notice.kind === 'detecting') {
    return (
      <p role="status" className="portrait-notice banner">
        {detectingText}
      </p>
    )
  }
  if (notice.kind === 'noSubject') {
    return (
      <div role="status" className="portrait-notice banner banner-warning stack">
        <p>{noSubjectText}</p>
        <div className="button-row">
          {notice.onDetect && (
            <button type="button" className="button-small" onClick={notice.onDetect}>
              Detect subject
            </button>
          )}
          <button type="button" className="button-ghost button-small" onClick={notice.onSwitchOff}>
            Switch off portrait prep
          </button>
        </div>
      </div>
    )
  }
  return (
    <div role="alert" className="portrait-notice banner banner-danger stack">
      <p>{notice.kind === 'prepFailed' ? prepFailedText : detectionErrorTexts[notice.errorKind]}</p>
      <div className="button-row">
        <button type="button" className="button-small" onClick={notice.onRetry}>
          Try again
        </button>
        {notice.kind === 'prepFailed' && (
          <button type="button" className="button-ghost button-small" onClick={notice.onSwitchOff}>
            Switch off portrait prep
          </button>
        )}
      </div>
    </div>
  )
}
