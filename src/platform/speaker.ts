export interface Speaker {
  available: boolean
  germanVoice: boolean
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

const speechLanguage = 'de-DE'

const pickGermanVoice = (synth: SpeechSynthesisLike): SpeechVoiceLike | undefined => {
  const voices = synth.getVoices()
  return voices.find((voice) => voice.lang === speechLanguage) ?? voices.find((voice) => voice.lang.toLowerCase().startsWith('de'))
}

export const createSpeaker = (
  synth: SpeechSynthesisLike | undefined = speechGlobals.speechSynthesis,
  utteranceConstructor: SpeechUtteranceConstructor | undefined = speechGlobals.SpeechSynthesisUtterance,
): Speaker => {
  if (synth === undefined || utteranceConstructor === undefined) {
    return { available: false, germanVoice: false, speak: () => Promise.resolve(), cancel: () => {} }
  }
  const pendingResolvers = new Set<() => void>()
  const retainedUtterances = new Set<SpeechUtteranceLike>()

  return {
    available: true,
    get germanVoice() {
      return pickGermanVoice(synth) !== undefined
    },
    speak: (text) =>
      new Promise<void>((resolve) => {
        const utterance = new utteranceConstructor(text)
        const finish = () => {
          pendingResolvers.delete(finish)
          retainedUtterances.delete(utterance)
          resolve()
        }
        pendingResolvers.add(finish)
        retainedUtterances.add(utterance)
        utterance.lang = speechLanguage
        utterance.voice = pickGermanVoice(synth) ?? null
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
