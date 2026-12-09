export const keepScreenAwake = async (): Promise<() => void> => {
  const wakeLock = globalThis.navigator?.wakeLock
  if (wakeLock === undefined) return () => {}

  let held = true
  let sentinel: WakeLockSentinel | undefined

  const acquire = async () => {
    try {
      sentinel = await wakeLock.request('screen')
    } catch {
      sentinel = undefined
    }
  }

  const reacquireWhenVisible = () => {
    if (held && document.visibilityState === 'visible') void acquire()
  }

  await acquire()
  document.addEventListener('visibilitychange', reacquireWhenVisible)

  return () => {
    held = false
    document.removeEventListener('visibilitychange', reacquireWhenVisible)
    void sentinel?.release().catch(() => {})
  }
}
