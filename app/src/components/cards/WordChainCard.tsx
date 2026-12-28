import { useEffect, useRef, useState } from "react";
import type { PracticeCard } from "../../api/types";
import { createPlaybackController, type PlaybackController } from "../../audio/playback";
import type { DrillCardProps } from "./DrillCard";
import { Icon } from "../Icon";
import { cardCopy } from "./cardCopy";
import { useScoreOnce } from "./useScoreOnce";

type Chain = NonNullable<PracticeCard["chain"]>;

/** Time each letter stays lit during "Show how". Longer than any letter clip. */
const STEP_MS = 700;
/** One word may need help and the chain still counts as read. */
const MAX_HELPED = 1;

/**
 * "Show how" starts later clips from a timer, not a tap. One reused element
 * keeps the permission that the first tap gave it on browsers that restrict
 * audio per element.
 */
let sharedAudio: HTMLAudioElement | undefined;
const letterPlayback = createPlaybackController({
  createAudio: (src) => {
    sharedAudio ??= new Audio();
    sharedAudio.src = src;
    return sharedAudio;
  }
});

/** Index of the new letter, or -1 when there is none (first word, or a letter was removed). */
function newLetterIndex(previous: string | undefined, word: string): number {
  if (previous === undefined || previous.length > word.length) return -1;
  const before = previous.toLowerCase();
  return [...word.toLowerCase()].findIndex((letter, i) => letter !== before[i]);
}

/**
 * Word chain (spec 007): the child slides under real letters and reads the word,
 * then one letter changes. The whole chain saves one result.
 */
export function WordChainCard({
  card,
  chain,
  onScore,
  playback = letterPlayback
}: DrillCardProps & { chain: Chain; playback?: PlaybackController | undefined }) {
  const [index, setIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [helped, setHelped] = useState<ReadonlySet<number>>(new Set());
  const { scored, score } = useScoreOnce(onScore);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const stopDemo = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  useEffect(
    () => () => {
      stopDemo();
      playback.cancel();
    },
    [playback]
  );

  const step = chain[index]!;
  const letters = [...step.text];
  const newLetter = newLetterIndex(chain[index - 1]?.text, step.text);
  const soundFor = (letter: string) => card.letter_sounds?.[letter.toLowerCase()];
  const playLetter = (letter: string) => {
    const src = soundFor(letter);
    // A failed clip needs no message: the adult's words are always on screen.
    if (src) void playback.play({ kind: "recorded", src });
  };

  const showHow = () => {
    stopDemo();
    setHelped(new Set(helped).add(index));
    letters.forEach((letter, i) => {
      const light = () => {
        setProgress(((i + 0.5) / letters.length) * 100);
        playLetter(letter);
      };
      if (i === 0) light(); // inside the tap, so the browser allows audio
      else timers.current.push(setTimeout(light, i * STEP_MS));
    });
    timers.current.push(setTimeout(() => setProgress(100), letters.length * STEP_MS));
    timers.current.push(setTimeout(() => setProgress(0), (letters.length + 2) * STEP_MS));
  };

  const readIt = () => {
    stopDemo();
    if (index === chain.length - 1) {
      score(helped.size > MAX_HELPED ? "incorrect" : "correct");
      return;
    }
    playback.cancel();
    setProgress(0);
    setIndex(index + 1);
  };

  return (
    <section className="phonics-card" aria-label="Word building practice card">
      <div className="card-body">
        <p className="card-task">{cardCopy.chain.eyebrow}</p>
        <div className="chain-track" style={{ width: letters.length * 128 }}>
          <div className={`chain-tiles${progress === 100 ? " is-joined" : ""}`} role="group" aria-label={step.text}>
            {letters.map((letter, i) => {
              const lit = progress > 0 && progress >= (i / letters.length) * 100;
              const className = `chain-tile${lit ? " is-lit" : ""}${i === newLetter ? " is-new" : ""}`;
              return soundFor(letter) ? (
                <button key={i} type="button" className={className} aria-label={`Hear the sound for ${letter}`} onClick={() => playLetter(letter)}>
                  {letter}
                </button>
              ) : (
                <span key={i} className={className}>{letter}</span>
              );
            })}
          </div>
          <input
            className="chain-slider"
            type="range"
            min={0}
            max={100}
            value={progress}
            aria-label={`Slide under the letters in ${step.text}`}
            onChange={(event) => {
              stopDemo();
              setProgress(Number(event.target.value));
            }}
          />
        </div>
      </div>
      <div className="card-answers">
        <p className="chain-say" role="status">
          {helped.has(index)
            ? cardCopy.chain.help(step.say, step.text)
            : index === 0 ? cardCopy.chain.first : cardCopy.chain.next}
        </p>
        <div className="tap-controls chain-controls" aria-label="Guardian tap controls">
          <button type="button" className="chain-help" disabled={scored} onClick={showHow}><Icon name="sound" />Show how</button>
          <button type="button" data-result="correct" disabled={scored} onClick={readIt}><Icon name="check" />Read it</button>
        </div>
        <div className="chain-foot">
          <p className="chain-count">Word {index + 1} of {chain.length}</p>
          <button type="button" className="chain-skip" disabled={scored} onClick={() => { stopDemo(); score("skipped"); }}>
            Skip this activity
          </button>
        </div>
      </div>
    </section>
  );
}
