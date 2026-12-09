import { runInNewContext } from 'node:vm'
import { setFlagsFromString } from 'node:v8'
import { describe, expect, it } from 'vitest'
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
  it('prefers de-DE voice', async () => {
    const synth = createFakeSynth([
      { lang: 'en-US', name: 'English' },
      { lang: 'de-AT', name: 'Austrian' },
      { lang: 'de-DE', name: 'Deutsch' },
    ])
    const speaker = buildSpeaker(synth)
    const pending = speaker.speak('Hallo')
    expect(synth.spoken[0].voice?.name).toBe('Deutsch')
    expect(synth.spoken[0].lang).toBe('de-DE')
    synth.spoken[0].onend?.()
    await pending
    expect(speaker.available).toBe(true)
    expect(speaker.germanVoice).toBe(true)
  })

  it('falls back to any de voice', () => {
    const synth = createFakeSynth([{ lang: 'de-CH', name: 'Schweiz' }])
    const speaker = buildSpeaker(synth)
    void speaker.speak('Hallo')
    expect(synth.spoken[0].voice?.name).toBe('Schweiz')
  })

  it('no German voice → available true, germanVoice false', () => {
    const synth = createFakeSynth([{ lang: 'en-US', name: 'English' }])
    const speaker = buildSpeaker(synth)
    expect(speaker.available).toBe(true)
    expect(speaker.germanVoice).toBe(false)
    void speaker.speak('Hallo')
    expect(synth.spoken[0].voice).toBeNull()
    expect(synth.spoken[0].lang).toBe('de-DE')
  })

  it('reflects voices that load late', () => {
    const synth = createFakeSynth([])
    const speaker = buildSpeaker(synth)
    expect(speaker.germanVoice).toBe(false)
    synth.voices = [{ lang: 'de-DE', name: 'Deutsch' }]
    expect(speaker.germanVoice).toBe(true)
    void speaker.speak('Hallo')
    expect(synth.spoken[0].voice?.name).toBe('Deutsch')
  })

  it('no speechSynthesis → available false, speak resolves immediately', async () => {
    const speaker = createSpeaker(undefined)
    expect(speaker.available).toBe(false)
    expect(speaker.germanVoice).toBe(false)
    await expect(speaker.speak('Hallo')).resolves.toBeUndefined()
    expect(() => speaker.cancel()).not.toThrow()
  })

  it('resolves on error and never rejects', async () => {
    const synth = createFakeSynth([])
    const speaker = buildSpeaker(synth)
    const pending = speaker.speak('Hallo')
    synth.spoken[0].onerror?.()
    await expect(pending).resolves.toBeUndefined()
  })

  it('cancel cancels the synth and resolves pending speech', async () => {
    const synth = createFakeSynth([])
    const speaker = buildSpeaker(synth)
    const pending = speaker.speak('Hallo')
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
    void speaker.speak('Hallo')
    await new Promise((resolve) => setTimeout(resolve, 0))
    collect()
    expect(reference?.deref()).toBeDefined()
  })
})
