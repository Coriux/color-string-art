import { runInNewContext } from 'node:vm'
import { setFlagsFromString } from 'node:v8'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSpeaker } from '../../src/platform/speaker.ts'

interface FakeUtterance {
  text: string
  lang: string
  voice: FakeVoice | null
  onend: (() => void) | null
  onerror: (() => void) | null
}

interface FakeVoice {
  lang: string
  name: string
}

class FakeUtteranceClass implements FakeUtterance {
  lang = ''
  voice: FakeVoice | null = null
  onend: (() => void) | null = null
  onerror: (() => void) | null = null
  text: string
  constructor(text: string) {
    this.text = text
  }
}

const createFakeSynth = (voices: FakeVoice[]) => {
  const spoken: FakeUtterance[] = []
  let cancelled = 0
  const synth = {
    spoken,
    voices,
    get cancelled() {
      return cancelled
    },
    getVoices: () => synth.voices,
    speak: (utterance: FakeUtterance) => {
      spoken.push(utterance)
    },
    cancel: () => {
      cancelled += 1
    },
  }
  return synth
}

const buildSpeaker = (synth: ReturnType<typeof createFakeSynth>) =>
  createSpeaker(synth, FakeUtteranceClass)

describe('createSpeaker', () => {
  it('prefers en-US voice', async () => {
    const synth = createFakeSynth([
      { lang: 'de-DE', name: 'German' },
      { lang: 'en-GB', name: 'British' },
      { lang: 'en-US', name: 'American' },
    ])
    const speaker = buildSpeaker(synth)
    const pending = speaker.speak('Hello')
    expect(synth.spoken[0].voice?.name).toBe('American')
    expect(synth.spoken[0].lang).toBe('en-US')
    synth.spoken[0].onend?.()
    await pending
    expect(speaker.available).toBe(true)
    expect(speaker.matchingVoice).toBe(true)
  })

  it('falls back to any en voice', () => {
    const synth = createFakeSynth([{ lang: 'en-GB', name: 'British' }])
    const speaker = buildSpeaker(synth)
    void speaker.speak('Hello')
    expect(synth.spoken[0].voice?.name).toBe('British')
  })

  it('no English voice → available true, matchingVoice false', () => {
    const synth = createFakeSynth([{ lang: 'de-DE', name: 'German' }])
    const speaker = buildSpeaker(synth)
    expect(speaker.available).toBe(true)
    expect(speaker.matchingVoice).toBe(false)
    void speaker.speak('Hello')
    expect(synth.spoken[0].voice).toBeNull()
    expect(synth.spoken[0].lang).toBe('en-US')
  })

  it('reflects voices that load late', () => {
    const synth = createFakeSynth([])
    const speaker = buildSpeaker(synth)
    expect(speaker.matchingVoice).toBe(false)
    synth.voices = [{ lang: 'en-US', name: 'American' }]
    expect(speaker.matchingVoice).toBe(true)
    void speaker.speak('Hello')
    expect(synth.spoken[0].voice?.name).toBe('American')
  })

  it('no speechSynthesis → available false, speak resolves immediately', async () => {
    const speaker = createSpeaker(undefined)
    expect(speaker.available).toBe(false)
    expect(speaker.matchingVoice).toBe(false)
    await expect(speaker.speak('Hello')).resolves.toBeUndefined()
    expect(() => speaker.cancel()).not.toThrow()
  })

  it('resolves on error and never rejects', async () => {
    const synth = createFakeSynth([])
    const speaker = buildSpeaker(synth)
    const pending = speaker.speak('Hello')
    synth.spoken[0].onerror?.()
    await expect(pending).resolves.toBeUndefined()
  })

  it('cancel cancels the synth and resolves pending speech', async () => {
    const synth = createFakeSynth([])
    const speaker = buildSpeaker(synth)
    const pending = speaker.speak('Hello')
    speaker.cancel()
    await expect(pending).resolves.toBeUndefined()
    expect(synth.cancelled).toBe(1)
  })

  it('retains the utterance until it ends so it cannot be garbage collected mid speech', async () => {
    setFlagsFromString('--expose-gc')
    const collect = runInNewContext('gc') as () => void
    let reference: WeakRef<FakeUtterance> | undefined
    const forgetfulSynth = {
      getVoices: () => [],
      speak: (utterance: FakeUtterance) => {
        reference = new WeakRef(utterance)
      },
      cancel: () => {},
    }
    const speaker = createSpeaker(forgetfulSynth, FakeUtteranceClass)
    void speaker.speak('Hello')
    await new Promise((resolve) => setTimeout(resolve, 0))
    collect()
    expect(reference?.deref()).toBeDefined()
  })
})

describe('speech watchdog', () => {
  afterEach(() => vi.useRealTimers())

  const settled = async (pending: Promise<void>) => {
    let isSettled = false
    void pending.then(() => {
      isSettled = true
    })
    await vi.advanceTimersByTimeAsync(0)
    return () => isSettled
  }

  it('resolves after 3000 ms for a short text when neither end nor error fires', async () => {
    vi.useFakeTimers()
    const speaker = buildSpeaker(createFakeSynth([]))
    const isSettled = await settled(speaker.speak('Hello'))
    await vi.advanceTimersByTimeAsync(2999)
    expect(isSettled()).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(isSettled()).toBe(true)
  })

  it('scales the limit with the word count', async () => {
    vi.useFakeTimers()
    const speaker = buildSpeaker(createFakeSynth([]))
    const text = Array.from({ length: 10 }, () => 'word').join(' ')
    const isSettled = await settled(speaker.speak(text))
    await vi.advanceTimersByTimeAsync(5499)
    expect(isSettled()).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(isSettled()).toBe(true)
  })

  it('clears the timer when speech ends or is cancelled', async () => {
    vi.useFakeTimers()
    const synth = createFakeSynth([])
    const speaker = buildSpeaker(synth)
    const ended = speaker.speak('Hello')
    synth.spoken[0].onend?.()
    await ended
    const cancelled = speaker.speak('Hello')
    speaker.cancel()
    await cancelled
    expect(vi.getTimerCount()).toBe(0)
  })
})
