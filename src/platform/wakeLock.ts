export const keepScreenAwake = async (): Promise<() => void> => {
  const wakeLock = globalThis.navigator?.wakeLock
  if (wakeLock === undefined) return () => {}

  let held = true
  let sentinel: WakeLockSentinel | undefined

  const releaseSentinel = (target: WakeLockSentinel | undefined) => {
    void target?.release().catch(() => {})
  }

  const acquire = async () => {
    try {
      const acquired = await wakeLock.request('screen')
      if (!held) {
        releaseSentinel(acquired)
        return
      }
      releaseSentinel(sentinel)
      sentinel = acquired
    } catch {
      return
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
    releaseSentinel(sentinel)
    sentinel = undefined
  }
}
