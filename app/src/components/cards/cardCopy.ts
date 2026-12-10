/**
 * Drill-surface copy per card mode (002i rw-qjk). This is practice-UI chrome,
 * not brand copy — brand strings live in packages/copy (FR3).
 */
export const cardCopy = {
  pa: {
    eyebrow: "Listen and say it",
    guardianLabel: "What you say",
    studentLabel: "What your child does",
    /** Guardian-facing line so the adult knows what a correct response sounds like. */
    answerPrefix: "Listen for:"
  },
  chain: {
    eyebrow: "Build words",
    first: "Your child slides a finger under the letters and reads the word.",
    next: "One letter is new. Slide and read the new word.",
    help: (say: string, word: string) =>
      `Slide and say “${say}, ${word}” without stopping. Then your child tries.`
  },
  /** Shown after the first "Try again"; the next answer is the one saved. */
  secondTry: {
    listen: "Listen to the word, then try once more.",
    listenSentence: "Listen to the sentence, then try once more.",
    adult: "Say the sounds again slowly, then try once more."
  },
  phonics: { eyebrow: "Read this word" },
  heart: { eyebrow: "Read this heart word" },
  fluency: { eyebrow: "Read this sentence" }
} as const;
