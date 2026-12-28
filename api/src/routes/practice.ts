import { Hono } from "hono";
import { z } from "zod";
import { ulid } from "ulid";
import { json } from "../db/client";
import { buildPracticePlan, type MasteryState, type PracticePlan } from "../scheduler/planner";
import { canUseOperatorTools } from "../auth/operator-policy";
import { withLetterSounds } from "../audio/letter-sounds";
import { getAuthenticatedGuardian } from "../db/session";
import type { AuthenticatedGuardian, Env } from "../types";

type StudentPlanState = {
  grade: string;
  itemMastery: Record<string, MasteryState>;
  /** Items this student has been taught, or undefined when nobody has made a list. */
  taughtItemIds: string[] | undefined;
};

const attemptSchema = z.object({
  practice_session_id: z.string().min(1),
  skill_id: z.string().min(1),
  item_id: z.string().min(1),
  result: z.enum(["correct", "incorrect", "skipped"]),
  /** The app or the adult said the word before the child answered. */
  assisted: z.boolean().optional(),
  scoring_source: z.literal("guardian_tap").optional(),
  duration_ms: z.number().int().nonnegative(),
  shown_at: z.string().min(1)
});

const HOUR_MS = 3_600_000;

// Hours until a card is due, per mastery level. Each gap is 12 hours short of
// whole days, so an earlier session on the due evening still finds the card.
// `ease` is reserved for a later tuning pass and left untouched.
const INTERVAL_HOURS: Record<number, number> = { 1: 12, 2: 36, 3: 84, 4: 156 };

/** A missed or helped card returns the next day, whatever its level. */
const RETRY_HOURS = 12;

/** A skipped card rests at least this long, so it does not return at the next session (spec 007). */
const SKIP_REST_HOURS = 60;

type MasteryDelta = { level: number; streak: number; dueAt: string };

const nextMastery = (
  prev: { level: number; streak: number } | null,
  result: "correct" | "incorrect" | "skipped",
  assisted: boolean,
  scoredAt: string
): MasteryDelta => {
  const prevLevel = prev?.level ?? 0;
  const prevStreak = prev?.streak ?? 0;
  let level = prevLevel;
  let streak = prevStreak;
  let hours = RETRY_HOURS;
  if (result === "skipped") {
    hours = Math.max(INTERVAL_HOURS[level] ?? 0, SKIP_REST_HOURS);
  } else if (result === "incorrect") {
    level = Math.max(0, prevLevel - 1);
    streak = 0;
  } else if (assisted) {
    // Repeating a spoken word is not reading it: hold the level.
    streak = 0;
  } else {
    level = Math.min(4, prevLevel + 1);
    streak = prevStreak + 1;
    hours = INTERVAL_HOURS[level]!;
  }
  const dueAt = new Date(Date.parse(scoredAt) + hours * HOUR_MS).toISOString();
  return { level, streak, dueAt };
};

export const practiceRoutes = new Hono<{ Bindings: Env; Variables: { guardian: AuthenticatedGuardian } }>();

practiceRoutes.use("*", async (c, next) => {
  const guardian = await getAuthenticatedGuardian(c);
  if (!guardian) return c.text("unauthorized", 401);
  c.set("guardian", guardian);
  await next();
});

const ownsStudent = async (env: Env, guardianId: string, studentId: string): Promise<boolean> => {
  const row = await env.DB.prepare("SELECT id FROM student WHERE id = ? AND guardian_id = ? AND archived_at IS NULL")
    .bind(studentId, guardianId).first<{ id: string }>();
  return !!row;
};

const loadStudentPlanState = async (env: Env, guardianId: string, studentId: string): Promise<StudentPlanState | null> => {
  const student = await env.DB.prepare("SELECT grade, prefs_json FROM student WHERE id = ? AND guardian_id = ? AND archived_at IS NULL")
    .bind(studentId, guardianId).first<{ grade: string; prefs_json: string }>();
  if (!student) return null;

  const { results: itemRows } = await env.DB.prepare("SELECT item_id, level, streak, due_at, last_seen_at FROM item_mastery WHERE student_id = ?")
    .bind(studentId).all<{ item_id: string; level: number; streak: number; due_at: string | null; last_seen_at: string | null }>();
  const itemMastery = Object.fromEntries(
    itemRows.map((row) => [row.item_id, { level: row.level, streak: row.streak, due_at: row.due_at, last_seen_at: row.last_seen_at }])
  );

  const { taught_item_ids: taught } = JSON.parse(student.prefs_json) as { taught_item_ids?: unknown };
  // A list that is present but unreadable allows nothing, so it can never widen what a child sees.
  const taughtItemIds = taught === undefined ? undefined : Array.isArray(taught) ? (taught as string[]) : [];
  return { grade: student.grade, itemMastery, taughtItemIds };
};

/**
 * Start of the student's day. Only the device knows its time zone, so it sends
 * local midnight. Anything missing or implausible falls back to the last 12 hours.
 */
const resolveDayStart = (value: unknown, nowMs: number): string => {
  const sent = typeof value === "string" ? Date.parse(value) : NaN;
  const usable = sent <= nowMs && sent > nowMs - 26 * HOUR_MS;
  return new Date(usable ? sent : nowMs - 12 * HOUR_MS).toISOString();
};

type OpenRound = { id: string; plan: PracticePlan; answeredItemIds: string[] };

/** Today's newest unfinished round, so another device or a reopened tab can continue it. */
const findOpenRound = async (env: Env, studentId: string, dayStart: string, taughtItemIds: string[] | undefined): Promise<OpenRound | null> => {
  const row = await env.DB.prepare(
    "SELECT id, plan_json, completed_at FROM practice_session WHERE student_id = ? AND started_at >= ? ORDER BY started_at DESC, id DESC LIMIT 1"
  ).bind(studentId, dayStart).first<{ id: string; plan_json: string; completed_at: string | null }>();
  if (!row || row.completed_at) return null;

  const { cards } = JSON.parse(row.plan_json) as PracticePlan;
  const { results } = await env.DB.prepare("SELECT item_id, scored_at FROM attempt WHERE practice_session_id = ? ORDER BY scored_at")
    .bind(row.id).all<{ item_id: string; scored_at: string }>();
  const answeredItemIds = results.map((r) => r.item_id);
  const open = cards.filter((card) => !answeredItemIds.includes(card.item_id));
  if (open.length === 0) {
    // Every card is answered, so only the finish call was lost. Record it now.
    await env.DB.prepare("UPDATE practice_session SET completed_at = ? WHERE id = ? AND completed_at IS NULL")
      .bind(results.at(-1)?.scored_at ?? new Date().toISOString(), row.id).run();
    return null;
  }
  if (taughtItemIds && open.some((card) => !taughtItemIds.includes(card.item_id))) return null;
  return { id: row.id, plan: { cards }, answeredItemIds };
};

practiceRoutes.post("/:studentId/start", async (c) => {
  const guardian = c.get("guardian");
  const studentId = c.req.param("studentId");
  const state = await loadStudentPlanState(c.env, guardian.id, studentId);
  if (!state) return c.text("not found", 404);
  const now = new Date();
  const body = (await c.req.json().catch(() => null)) as { day_start?: unknown } | null;
  const dayStart = resolveDayStart(body?.day_start, now.getTime());

  const respond = (round: OpenRound, status: 200 | 201) =>
    json(
      {
        // Sounds go in the response only: the stored plan stays independent of who may hear them.
        practice_session: {
          id: round.id,
          student_id: studentId,
          plan: canUseOperatorTools(c.env, guardian) ? withLetterSounds(round.plan) : round.plan,
          answered_item_ids: round.answeredItemIds
        }
      },
      { status }
    );

  const openRound = await findOpenRound(c.env, studentId, dayStart, state.taughtItemIds);
  if (openRound) return respond(openRound, 200);

  // New cards belong to the first round of the day only.
  const answeredToday = await c.env.DB.prepare("SELECT 1 AS n FROM attempt WHERE student_id = ? AND scored_at >= ? LIMIT 1")
    .bind(studentId, dayStart).first<{ n: number }>();
  const plan = buildPracticePlan({ ...state, now: now.toISOString(), ...(answeredToday && { newLimit: 0 }) });
  const round = { id: ulid(), plan, answeredItemIds: [] };
  if (plan.cards.length === 0) return respond(round, 200); // nothing to practice, so nothing to store
  await c.env.DB.prepare("INSERT INTO practice_session (id, student_id, plan_json, started_at) VALUES (?, ?, ?, ?)")
    .bind(round.id, studentId, JSON.stringify(plan), now.toISOString()).run();
  return respond(round, 201);
});

practiceRoutes.post("/:studentId/complete", async (c) => {
  const guardian = c.get("guardian");
  const studentId = c.req.param("studentId");
  if (!(await ownsStudent(c.env, guardian.id, studentId))) return c.text("not found", 404);
  const body = await c.req.json().catch(() => null);
  const sessionId = body?.practice_session_id;
  if (typeof sessionId !== "string" || sessionId.length === 0) return c.text("invalid", 400);
  const row = await c.env.DB.prepare("SELECT id, completed_at FROM practice_session WHERE id = ? AND student_id = ?")
    .bind(sessionId, studentId).first<{ id: string; completed_at: string | null }>();
  if (!row) return c.text("practice session not found", 404);
  if (!row.completed_at) {
    // Conditional write so a concurrent completion cannot overwrite the first
    // timestamp; only the call that finds completed_at still NULL lands.
    await c.env.DB.prepare("UPDATE practice_session SET completed_at = ? WHERE id = ? AND completed_at IS NULL")
      .bind(new Date().toISOString(), sessionId).run();
  }
  // Re-read so every caller returns the persisted (authoritative) value, even
  // if another request won the race.
  const persisted = await c.env.DB.prepare("SELECT completed_at FROM practice_session WHERE id = ?")
    .bind(sessionId).first<{ completed_at: string | null }>();
  return json({ practice_session: { id: sessionId, completed_at: persisted?.completed_at ?? null } });
});

practiceRoutes.post("/:studentId/attempt", async (c) => {
  const guardian = c.get("guardian");
  const studentId = c.req.param("studentId");
  if (!(await ownsStudent(c.env, guardian.id, studentId))) return c.text("not found", 404);
  const body = await c.req.json().catch(() => null);
  if (body?.scoring_source && body.scoring_source !== "guardian_tap") return c.text("invalid scoring source", 400);
  const parsed = attemptSchema.safeParse(body);
  if (!parsed.success) return c.text("invalid attempt", 400);
  const session = await c.env.DB.prepare("SELECT id, plan_json, completed_at FROM practice_session WHERE id = ? AND student_id = ?")
    .bind(parsed.data.practice_session_id, studentId).first<{ id: string; plan_json: string; completed_at: string | null }>();
  if (!session) return c.text("practice session not found", 404);

  // A session keeps one answer per card. A repeat means the first reply was lost
  // or a second device sent the same card, so return the saved answer unchanged.
  const savedAttempt = () =>
    c.env.DB.prepare("SELECT id FROM attempt WHERE practice_session_id = ? AND item_id = ? LIMIT 1")
      .bind(session.id, parsed.data.item_id).first<{ id: string }>();
  const repeatOf = (attempt: { id: string }) => json({ attempt: { id: attempt.id, scoring_source: "guardian_tap" } });
  const earlier = await savedAttempt();
  if (earlier) return repeatOf(earlier);

  if (session.completed_at) return c.text("practice session completed", 409);
  const plan = JSON.parse(session.plan_json) as { cards: { skill_id: string; item_id: string }[] };
  const planMatch = plan.cards.some((card) => card.skill_id === parsed.data.skill_id && card.item_id === parsed.data.item_id);
  if (!planMatch) return c.text("attempt does not match plan", 400);
  // The primary key names the session and card, so two simultaneous saves cannot both land.
  const id = `${session.id}:${parsed.data.item_id}`;
  const assisted = parsed.data.assisted === true;
  const scoredAt = new Date().toISOString();

  // Read current mastery, compute new values in TS, then write the attempt and
  // both upserts in a single D1 batch (one implicit transaction — all statements
  // commit together or none do). The read-then-batch is intentionally not
  // row-locked: a repeat of the same card fails on the attempt key and rolls back,
  // and one student's different cards are answered one at a time.
  const skillPrev = await c.env.DB.prepare("SELECT level, streak FROM skill_mastery WHERE student_id = ? AND skill_id = ?")
    .bind(studentId, parsed.data.skill_id).first<{ level: number; streak: number }>();
  const itemPrev = await c.env.DB.prepare("SELECT level, streak FROM item_mastery WHERE student_id = ? AND item_id = ?")
    .bind(studentId, parsed.data.item_id).first<{ level: number; streak: number }>();
  const skillNext = nextMastery(skillPrev, parsed.data.result, assisted, scoredAt);
  const itemNext = nextMastery(itemPrev, parsed.data.result, assisted, scoredAt);

  const statements = [
    c.env.DB.prepare(
      `INSERT INTO attempt (id, practice_session_id, student_id, skill_id, item_id, result, scoring_source, duration_ms, shown_at, scored_at)
       VALUES (?, ?, ?, ?, ?, ?, 'guardian_tap', ?, ?, ?)`
    ).bind(
      id,
      parsed.data.practice_session_id,
      studentId,
      parsed.data.skill_id,
      parsed.data.item_id,
      parsed.data.result,
      parsed.data.duration_ms,
      parsed.data.shown_at,
      scoredAt
    ),
    c.env.DB.prepare(
      `INSERT INTO skill_mastery (student_id, skill_id, level, streak, due_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(student_id, skill_id) DO UPDATE SET level = ?, streak = ?, due_at = ?, last_seen_at = ?`
    ).bind(
      studentId, parsed.data.skill_id, skillNext.level, skillNext.streak, skillNext.dueAt, scoredAt,
      skillNext.level, skillNext.streak, skillNext.dueAt, scoredAt
    ),
    c.env.DB.prepare(
      `INSERT INTO item_mastery (student_id, item_id, skill_id, level, streak, due_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(student_id, item_id) DO UPDATE SET level = ?, streak = ?, due_at = ?, last_seen_at = ?`
    ).bind(
      studentId, parsed.data.item_id, parsed.data.skill_id, itemNext.level, itemNext.streak, itemNext.dueAt, scoredAt,
      itemNext.level, itemNext.streak, itemNext.dueAt, scoredAt
    )
  ];
  if (assisted) {
    // Kept with the session, not in a new attempt column: production deploys on
    // merge, but its migrations are manual, so a column would break saves between.
    statements.push(
      c.env.DB.prepare("UPDATE practice_session SET plan_json = json_set(plan_json, ?, json('true')) WHERE id = ?")
        .bind(`$.assisted."${parsed.data.item_id}"`, session.id)
    );
  }
  try {
    await c.env.DB.batch(statements);
  } catch (error) {
    const saved = await savedAttempt();
    if (saved) return repeatOf(saved);
    throw error;
  }
  return json({ attempt: { id, scoring_source: "guardian_tap" } }, { status: 201 });
});
