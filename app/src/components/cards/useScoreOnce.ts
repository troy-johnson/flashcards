import { useRef, useState } from "react";
import type { AttemptResult } from "../../api/types";

/** `assisted` is true when the word was said before the child answered (spec 008). */
export type OnScore = (result: AttemptResult, assisted?: boolean) => void | Promise<void>;

/**
 * Fires onScore at most once per card; a rejected save re-arms it so the
 * guardian can retry (the drill never advances on an unsaved tap).
 */
export function useScoreOnce(onScore: OnScore) {
  const [scored, setScored] = useState(false);
  // Ref guard: a rapid double-tap lands before React re-renders the disabled
  // state, so the state check alone would double-fire the score.
  const firedRef = useRef(false);
  const score: (...answer: Parameters<OnScore>) => void = (...answer) => {
    if (firedRef.current) return;
    firedRef.current = true;
    setScored(true);
    Promise.resolve(onScore(...answer)).catch(() => {
      firedRef.current = false;
      setScored(false);
    });
  };
  return { scored, score };
}
