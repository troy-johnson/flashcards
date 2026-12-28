import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AttemptResult } from "../../api/types";
import { useScoreOnce, type OnScore } from "./useScoreOnce";

/** Taps this soon after the buttons change are the second half of a double tap. */
const DOUBLE_TAP_MS = 400;

type CardShellProps = {
  /** aria-label for the card section. */
  label: string;
  eyebrow: string;
  children: ReactNode;
  onScore: OnScore;
  /** The child has already heard this word or sentence. */
  heard?: boolean;
  /** Shown to the guardian during the second try. */
  secondTryHint: string;
  /** Runs inside the "Try again" tap, so it may start audio. */
  onSecondTry?: () => void;
};

/**
 * Shared drill-card frame: eyebrow, card body, guardian tap controls. The first
 * "Try again" saves nothing: it models the card and allows one more try, whose
 * answer is the one saved (spec 001 section 5.2). That answer, and any answer
 * after the word was played, is saved as helped (spec 008).
 */
export function CardShell({ label, eyebrow, children, onScore, heard = false, secondTryHint, onSecondTry }: CardShellProps) {
  const { scored, score } = useScoreOnce(onScore);
  const [secondTry, setSecondTry] = useState(false);
  const changedAt = useRef(0);
  useEffect(() => {
    changedAt.current = Date.now();
  }, []);

  const isDoubleTap = () => Date.now() - changedAt.current < DOUBLE_TAP_MS;
  const answer = (result: AttemptResult) => {
    if (!isDoubleTap()) score(result, secondTry || heard);
  };

  return (
    <section className="phonics-card" aria-label={label}>
      <p className="eyebrow">{eyebrow}</p>
      {children}
      <p className="second-try" role="status">{secondTry ? secondTryHint : ""}</p>
      <div className="tap-controls" aria-label="Guardian tap controls">
        <button type="button" data-result="correct" disabled={scored} onClick={() => answer("correct")}>Correct</button>
        {secondTry ? (
          <button type="button" data-result="incorrect" disabled={scored} onClick={() => answer("incorrect")}>Not yet</button>
        ) : (
          <button
            type="button"
            data-second-try
            disabled={scored}
            onClick={() => {
              if (isDoubleTap()) return;
              changedAt.current = Date.now();
              setSecondTry(true);
              onSecondTry?.();
            }}
          >
            Try again
          </button>
        )}
        <button type="button" data-result="skipped" disabled={scored} onClick={() => answer("skipped")}>Skip</button>
      </div>
    </section>
  );
}
