import soundsJson from "../../../content/audio/sounds.json";
import { toRuntimePlaybackUrl } from "../routes/audio-catalog";
import type { PlanCard, PracticePlan } from "../scheduler/planner";

type RecordedSound = { sound_id: string; playback_url?: string; playback_sha256?: string };

const urlBySoundId = new Map(
  (soundsJson as RecordedSound[]).flatMap((sound) => {
    const url = sound.playback_sha256 ? toRuntimePlaybackUrl(sound.playback_url) : undefined;
    return url ? [[sound.sound_id, url] as const] : [];
  })
);

/**
 * Adds letter -> recorded clip URLs to word-chain cards (spec 007).
 *
 * These clips have no SLP approval yet. The owner accepted them for their own
 * family only, so callers must gate this on the designated operator account.
 */
export function withLetterSounds(plan: PracticePlan): {
  cards: (PlanCard & { letter_sounds?: Record<string, string> })[];
} {
  return {
    cards: plan.cards.map((card) => {
      if (!card.chain) return card;
      const letter_sounds: Record<string, string> = {};
      for (const step of card.chain) {
        [...step.text.toLowerCase()].forEach((letter, i) => {
          const url = urlBySoundId.get(step.sound_ids[i] ?? "");
          if (url) letter_sounds[letter] = url;
        });
      }
      return { ...card, letter_sounds };
    })
  };
}
