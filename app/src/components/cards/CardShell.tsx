import { useState, type ReactNode } from "react";
import type { AttemptResult } from "../../api/types";
import { useScoreOnce } from "./useScoreOnce";

type CardShellProps = {
  /** aria-label for the card section. */
  label: string;
  eyebrow: string;
  children: ReactNode;
  onScore: (result: AttemptResult) => void | Promise<void>;
  /** Shown to the guardian during the second try. */
  secondTryHint: string;
  /** Runs inside the "Try again" tap, so it may start audio. */
  onSecondTry?: () => void;
};

/**
 * Shared drill-card frame: eyebrow, card body, guardian tap controls. The first
 * "Try again" saves nothing: it models the card and allows one more try, whose
 * answer is the one saved (spec 001 section 5.2).
 */
export function CardShell({ label, eyebrow, children, onScore, secondTryHint, onSecondTry }: CardShellProps) {
  const { scored, score } = useScoreOnce(onScore);
  const [secondTry, setSecondTry] = useState(false);

  return (
    <section className="phonics-card" aria-label={label}>
      <p className="eyebrow">{eyebrow}</p>
      {children}
      <p className="second-try" role="status">{secondTry ? secondTryHint : ""}</p>
      <div className="tap-controls" aria-label="Guardian tap controls">
        <button type="button" data-result="correct" disabled={scored} onClick={() => score("correct")}>Correct</button>
        {secondTry ? (
          <button type="button" data-result="incorrect" disabled={scored} onClick={() => score("incorrect")}>Not yet</button>
        ) : (
          <button
            type="button"
            data-second-try
            disabled={scored}
            onClick={() => {
              setSecondTry(true);
              onSecondTry?.();
            }}
          >
            Try again
          </button>
        )}
        <button type="button" data-result="skipped" disabled={scored} onClick={() => score("skipped")}>Skip</button>
      </div>
    </section>
  );
}
