export type PortraitNoticeContent = { kind: 'prepFailed'; onRetry: () => void; onSwitchOff: () => void }

const prepFailedText = 'The portrait could not be prepared. Try again, or switch the portrait prep off to continue with the original photo.'

export function PortraitNotice({ notice }: { notice: PortraitNoticeContent }) {
  return (
    <div role="alert" className="banner banner-danger stack">
      <p>{prepFailedText}</p>
      <div className="button-row">
        <button type="button" className="button-small" onClick={notice.onRetry}>
          Try again
        </button>
        <button type="button" className="button-ghost button-small" onClick={notice.onSwitchOff}>
          Switch off portrait prep
        </button>
      </div>
    </div>
  )
}
