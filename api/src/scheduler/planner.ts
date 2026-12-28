import { loadSchedulerContent, type CardKind, type ChainStep, type SchedulerContent, type SchedulerItem } from "./content";

/**
 * Per-skill / per-item mastery state, defaulting to the schema baseline when absent.
 * `due_at` / `last_seen_at` are ISO strings from the mastery tables; older callers
 * (and skill rows, which selection doesn't consult) may omit them.
 */
export type MasteryState = {
  level: number;
  streak: number;
  due_at?: string | null;
  last_seen_at?: string | null;
};

export type PlannerInput = {
  grade: string;
  /** Mastery rows keyed by item_id. Drives selection. */
  itemMastery: Record<string, MasteryState>;
  /** Item ids this student has been taught. Absent means no list, so all content is allowed. */
  taughtItemIds?: string[] | undefined;
  /** Most never-seen cards in this plan. Defaults to the daily limit in the content config. */
  newLimit?: number | undefined;
  /** ISO timestamp for "today" — injected so plans are a pure function of (content, mastery, now). */
  now: string;
};

export type PlanCard = {
  skill_id: string;
  item_id: string;
  text: string;
  kind: CardKind;
  /** PA: expected blended/segmented answer, surfaced to the guardian. */
  answer?: string;
  /** PA: exact adult-facing instruction authored in content. */
  guardian_script?: string;
  /** PA: exact child-facing task authored in content. */
  student_task?: string;
  /** Word chain (spec 007): the words in order, each one letter from the last. */
  chain?: ChainStep[];
  /** Heart words: decodable parts. */
  regular_parts?: string[];
  /** Heart words: parts that must be remembered ("the heart"). */
  irregular_parts?: string[];
  /** TTS pronunciation override — spoken form when it differs from `text` (003a). */
  speech_text?: string;
};

export type PracticePlan = {
  cards: PlanCard[];
};

type Candidate = {
  item: SchedulerItem;
  mastery: MasteryState | undefined;
  /** Position in flattened scope-sequence order — the final deterministic tiebreak. */
  scopeIndex: number;
};

/** An item is due when never seen, or when its due_at is unset or has arrived. */
const isDue = (m: MasteryState | undefined, now: string): boolean =>
  !m || m.due_at == null || m.due_at <= now;

/** Seen before with no current streak: the last answer was a miss or needed help. */
const isMissed = (m: MasteryState): boolean => m.streak === 0 && m.last_seen_at != null;

/** A chain counts as learned, and unlocks the next one in its skill, at this level. */
const CHAIN_LEARNED_LEVEL = 2;

/**
 * Word chains are long activities, so a skill offers at most one per plan, in
 * authored order. A later chain stays locked until every earlier one is learned;
 * otherwise skipping a chain would only bring up its sibling the next day.
 */
function withOneChain(
  items: SchedulerItem[],
  itemMastery: Record<string, MasteryState>,
  now: string
): SchedulerItem[] {
  let chosen: string | undefined;
  for (const item of items) {
    if (!item.chain) continue;
    const mastery = itemMastery[item.item_id];
    if (isDue(mastery, now)) {
      chosen = item.item_id;
      break;
    }
    if ((mastery?.level ?? 0) < CHAIN_LEARNED_LEVEL) break;
  }
  return items.filter((item) => !item.chain || item.item_id === chosen);
}

/** Due cards: misses first, then due_at asc, level asc, last_seen_at asc, scope order. */
function compareDue(a: Candidate, b: Candidate): number {
  const ma = a.mastery!;
  const mb = b.mastery!;
  return (
    Number(isMissed(mb)) - Number(isMissed(ma)) ||
    (ma.due_at ?? "").localeCompare(mb.due_at ?? "") ||
    ma.level - mb.level ||
    (ma.last_seen_at ?? "").localeCompare(mb.last_seen_at ?? "") ||
    a.scopeIndex - b.scopeIndex
  );
}

/**
 * Greedy interleave (spec 001 §6): repeatedly emit the first remaining card whose
 * skill differs from the previously emitted one; if none differs, emit the first.
 */
function interleave(cards: PlanCard[]): PlanCard[] {
  const pool = [...cards];
  const out: PlanCard[] = [];
  while (pool.length > 0) {
    const prev = out[out.length - 1];
    const idx = prev ? pool.findIndex((c) => c.skill_id !== prev.skill_id) : 0;
    out.push(...pool.splice(idx === -1 ? 0 : idx, 1));
  }
  return out;
}

const toCard = (item: SchedulerItem): PlanCard => ({
  skill_id: item.skill_id,
  item_id: item.item_id,
  text: item.text,
  kind: item.kind,
  ...(item.answer !== undefined && { answer: item.answer }),
  ...(item.guardian_script !== undefined && { guardian_script: item.guardian_script }),
  ...(item.student_task !== undefined && { student_task: item.student_task }),
  ...(item.chain !== undefined && { chain: item.chain }),
  ...(item.regular_parts !== undefined && { regular_parts: item.regular_parts }),
  ...(item.irregular_parts !== undefined && { irregular_parts: item.irregular_parts }),
  ...(item.speech_text !== undefined && { speech_text: item.speech_text })
});

/**
 * Builds a deterministic practice plan (spec 008).
 *
 * The app reviews words the student has already been taught, so a taught list,
 * when present, limits every card. Due cards fill the plan first, misses before
 * the rest. Never-seen cards then fill open slots in scope order, up to
 * `newLimit`. Seen cards that are not yet due stay out, so a plan can be short
 * or empty. No skill is ever removed: a known word only comes back less often.
 */
export function buildPracticePlan(
  input: PlannerInput,
  content: SchedulerContent = loadSchedulerContent()
): PracticePlan {
  const planSize = content.dailyPlanSizeByGrade[input.grade] ?? 0;
  const taught = input.taughtItemIds && new Set(input.taughtItemIds);

  const due: Candidate[] = [];
  const fresh: Candidate[] = [];
  let scopeIndex = 0;
  for (const skillId of content.units.flatMap((unit) => unit.skill_ids)) {
    const allowed = (content.itemsBySkill[skillId] ?? []).filter((item) => !taught || taught.has(item.item_id));
    for (const item of withOneChain(allowed, input.itemMastery, input.now)) {
      const candidate: Candidate = { item, mastery: input.itemMastery[item.item_id], scopeIndex };
      scopeIndex += 1;
      if (!candidate.mastery) fresh.push(candidate);
      else if (isDue(candidate.mastery, input.now)) due.push(candidate);
    }
  }

  const chosen = due.sort(compareDue).slice(0, planSize);
  const newLimit = Math.min(input.newLimit ?? content.newPerDay, planSize - chosen.length);
  chosen.push(...fresh.slice(0, newLimit));

  return { cards: interleave(chosen.map((c) => toCard(c.item))) };
}
