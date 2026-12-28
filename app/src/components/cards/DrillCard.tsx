import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { PracticeCard } from "../../api/types";
import { createPlaybackController, type PlaybackController } from "../../audio/playback";
import { HeartMark, Icon } from "../Icon";
import { CardShell } from "./CardShell";
import { cardCopy } from "./cardCopy";
import { splitHeartParts } from "./heartParts";
import type { OnScore } from "./useScoreOnce";
import { WordChainCard } from "./WordChainCard";

export type DrillCardProps = {
  card: PracticeCard;
  onScore: OnScore;
  playback?: PlaybackController | undefined;
};

const practicePlayback = createPlaybackController();

/** Lets the stylesheet shrink a long word, such as "because", to fit a phone. */
const fitLetters = (text: string) => ({ "--letters": text.length }) as CSSProperties;

/** Whole-item text-to-speech, shared by the Hear button and the second try. */
function usePracticeAudio(card: PracticeCard, playback: PlaybackController) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Set as soon as playback starts, because the child may answer before it ends. */
  const [heard, setHeard] = useState(false);
  const requestIdRef = useRef(0);

  useEffect(
    () => () => {
      requestIdRef.current += 1;
      playback.cancel();
    },
    [playback]
  );

  const play = async () => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    setBusy(true);
    setError(null);
    setHeard(true);
    const result = await playback.play({ kind: "tts", text: card.speech_text ?? card.text });
    if (requestIdRef.current !== requestId) return;
    if (result.status === "failed" || result.status === "unavailable") {
      setError("Could not play that audio. You can keep practicing.");
      setHeard(heard);
    }
    setBusy(false);
  };

  return { busy, error, heard, play };
}

function PracticeAudioButton({
  label,
  audio
}: {
  label: "Hear this word" | "Hear this sentence";
  audio: ReturnType<typeof usePracticeAudio>;
}) {
  const { busy, error, play } = audio;
  return (
    <div className="practice-audio">
      <button
        type="button"
        className="practice-audio-button"
        aria-label={label}
        aria-busy={busy}
        disabled={busy}
        onClick={() => void play()}
      >
        <Icon name="sound" />
        {busy ? "Playing…" : label}
      </button>
      {error && <p className="practice-audio-error" role="alert">{error}</p>}
    </div>
  );
}

/** Phonemic awareness: the child hears/does the prompt; the guardian sees the expected answer. */
function PhonemicAwarenessCard({ card, onScore }: DrillCardProps) {
  const hasRoleInstructions = card.guardian_script && card.student_task;

  return (
    <CardShell label="Phonemic awareness practice card" eyebrow={cardCopy.pa.eyebrow} onScore={onScore} secondTryHint={cardCopy.secondTry.adult}>
      {hasRoleInstructions ? (
        <div className="pa-role-instructions">
          <section className="pa-role-instruction">
            <h2>{cardCopy.pa.guardianLabel}</h2>
            <p>{card.guardian_script}</p>
          </section>
          <section className="pa-role-instruction">
            <h2>{cardCopy.pa.studentLabel}</h2>
            <p>{card.student_task}</p>
          </section>
        </div>
      ) : (
        <div className="card-prompt">{card.text}</div>
      )}
      {card.answer && (
        <p className="guardian-answer">
          {cardCopy.pa.answerPrefix} <strong>{card.answer}</strong>
        </p>
      )}
    </CardShell>
  );
}

/** Heart word: regular parts read normally; irregular parts get the heart treatment (002i D4). */
function HeartWordCard({ card, onScore, playback = practicePlayback }: DrillCardProps) {
  const audio = usePracticeAudio(card, playback);
  const segments = splitHeartParts(card.text, card.irregular_parts ?? []);
  return (
    <CardShell
      label="Heart word practice card"
      eyebrow={cardCopy.heart.eyebrow}
      onScore={onScore}
      heard={audio.heard}
      secondTryHint={cardCopy.secondTry.listen}
      onSecondTry={() => void audio.play()}
    >
      <div className="card-word" style={fitLetters(card.text)}>
        {segments
          ? segments.map((seg, i) =>
              seg.heart ? (
                <span key={i} className="heart-part">{seg.text}<HeartMark /></span>
              ) : (
                <span key={i}>{seg.text}</span>
              )
            )
          : card.text}
      </div>
      <PracticeAudioButton label="Hear this word" audio={audio} />
    </CardShell>
  );
}

/** Fluency: a short decodable sentence, read aloud and guardian-scored. */
function FluencyCard({ card, onScore, playback = practicePlayback }: DrillCardProps) {
  const audio = usePracticeAudio(card, playback);
  return (
    <CardShell
      label="Fluency practice card"
      eyebrow={cardCopy.fluency.eyebrow}
      onScore={onScore}
      heard={audio.heard}
      secondTryHint={cardCopy.secondTry.listenSentence}
      onSecondTry={() => void audio.play()}
    >
      <div className="card-sentence">{card.text}</div>
      <PracticeAudioButton label="Hear this sentence" audio={audio} />
    </CardShell>
  );
}

function PhonicsCard({ card, onScore, playback = practicePlayback }: DrillCardProps) {
  const audio = usePracticeAudio(card, playback);
  return (
    <CardShell
      label="Phonics practice card"
      eyebrow={cardCopy.phonics.eyebrow}
      onScore={onScore}
      heard={audio.heard}
      secondTryHint={cardCopy.secondTry.listen}
      onSecondTry={() => void audio.play()}
    >
      <div className="card-word" style={fitLetters(card.text)}>{card.text}</div>
      <PracticeAudioButton label="Hear this word" audio={audio} />
    </CardShell>
  );
}

/**
 * Renders a practice card by its instructional mode. Cards persisted before
 * 002i carry no `kind` and render as phonics (the pre-002i behavior).
 */
export function DrillCard({ card, onScore, playback }: DrillCardProps) {
  // Keyed by item so the second try and audio state never carry to the next card.
  const key = card.item_id;
  switch (card.kind ?? "phonics") {
    case "pa":
      if (card.chain?.length) return <WordChainCard key={key} card={card} chain={card.chain} onScore={onScore} playback={playback} />;
      return <PhonemicAwarenessCard key={key} card={card} onScore={onScore} />;
    case "heart":
      return <HeartWordCard key={key} card={card} onScore={onScore} playback={playback} />;
    case "fluency":
      return <FluencyCard key={key} card={card} onScore={onScore} playback={playback} />;
    default:
      return <PhonicsCard key={key} card={card} onScore={onScore} playback={playback} />;
  }
}
