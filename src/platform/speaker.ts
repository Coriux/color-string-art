export interface Speaker {
  available: boolean
  matchingVoice: boolean
  speak(text: string): Promise<void>
  cancel(): void
}

export interface SpeechVoiceLike {
  lang: string
}

export interface SpeechUtteranceLike {
  lang: string
  voice: SpeechVoiceLike | null
  onend: (() => void) | null
  onerror: (() => void) | null
}

export interface SpeechSynthesisLike {
  getVoices(): SpeechVoiceLike[]
  speak(utterance: SpeechUtteranceLike): void
  cancel(): void
}

export type SpeechUtteranceConstructor = new (text: string) => SpeechUtteranceLike

interface SpeechGlobals {
  speechSynthesis?: SpeechSynthesisLike
  SpeechSynthesisUtterance?: SpeechUtteranceConstructor
}

const speechGlobals = globalThis as SpeechGlobals

const speechLanguage = 'en-US'

const minimumWatchdogMs = 3000
const watchdogMsPerWord = 400
const watchdogExtraMs = 1500

const watchdogDelayMs = (text: string): number => {
  const wordCount = text.split(/\s+/).filter((word) => word.length > 0).length
  return Math.max(minimumWatchdogMs, wordCount * watchdogMsPerWord + watchdogExtraMs)
}

const pickMatchingVoice = (synth: SpeechSynthesisLike): SpeechVoiceLike | undefined => {
  const voices = synth.getVoices()
  return voices.find((voice) => voice.lang === speechLanguage) ?? voices.find((voice) => voice.lang.toLowerCase().startsWith('en'))
}

export const createSpeaker = (
  synth: SpeechSynthesisLike | undefined = speechGlobals.speechSynthesis,
  utteranceConstructor: SpeechUtteranceConstructor | undefined = speechGlobals.SpeechSynthesisUtterance,
): Speaker => {
  if (synth === undefined || utteranceConstructor === undefined) {
    return { available: false, matchingVoice: false, speak: () => Promise.resolve(), cancel: () => {} }
  }
  const pendingResolvers = new Set<() => void>()
  const retainedUtterances = new Set<SpeechUtteranceLike>()

  return {
    available: true,
    get matchingVoice() {
      return pickMatchingVoice(synth) !== undefined
    },
    speak: (text) =>
      new Promise<void>((resolve) => {
        const utterance = new utteranceConstructor(text)
        const watchdog = setTimeout(() => finish(), watchdogDelayMs(text))
        const finish = () => {
          clearTimeout(watchdog)
          pendingResolvers.delete(finish)
          retainedUtterances.delete(utterance)
          resolve()
        }
        pendingResolvers.add(finish)
        retainedUtterances.add(utterance)
        utterance.lang = speechLanguage
        utterance.voice = pickMatchingVoice(synth) ?? null
        utterance.onend = finish
        utterance.onerror = finish
        synth.speak(utterance)
      }),
    cancel: () => {
      synth.cancel()
      pendingResolvers.forEach((resolve) => resolve())
      pendingResolvers.clear()
    },
  }
}
