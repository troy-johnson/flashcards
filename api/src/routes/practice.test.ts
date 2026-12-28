import { beforeEach, describe, expect, it } from "vitest";
import { env, SELF } from "cloudflare:test";
import { resetFoundationDb } from "../test/reset-db";
import { diagRoutes } from "./diag";
import type { Env } from "../types";

const resetDb = async () => {
  await resetFoundationDb();
  const now = new Date().toISOString();
  const future = new Date(Date.now() + 60_000).toISOString();
  await env.DB.prepare("INSERT INTO guardian (id, email, role, created_at) VALUES (?, ?, 'guardian', ?)").bind("g_diag", "local-guardian@example.com", now).run();
  await env.DB.prepare("INSERT INTO guardian (id, email, role, created_at) VALUES (?, ?, 'guardian', ?)").bind("g_other", "other@example.com", now).run();
  await env.DB.prepare("INSERT INTO session (id, guardian_id, expires_at, created_at) VALUES (?, ?, ?, ?)").bind("s_diag", "g_diag", future, now).run();
  await env.DB.prepare("INSERT INTO session (id, guardian_id, expires_at, created_at) VALUES (?, ?, ?, ?)").bind("s_other", "g_other", future, now).run();
  await env.DB.prepare("INSERT INTO student (id, guardian_id, display_name, grade, created_at) VALUES (?, ?, ?, ?, ?)").bind("student1", "g_diag", "Ada", "K", now).run();
  await env.DB.prepare("INSERT INTO student (id, guardian_id, display_name, grade, created_at) VALUES (?, ?, ?, ?, ?)").bind("student2", "g_diag", "Grace", "1", now).run();
};

type PracticeSession = {
  id: string;
  student_id: string;
  answered_item_ids: string[];
  plan: {
    cards: {
      item_id: string;
      skill_id: string;
      guardian_script?: string;
      student_task?: string;
    }[];
  };
};
type MasteryRow = { level: number; streak: number; ease: number; due_at: string; last_seen_at: string };

const startSessionFor = async (studentId: string, body?: Record<string, unknown>): Promise<PracticeSession> => {
  const start = await SELF.fetch(`https://api.test/practice/${studentId}/start`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "session=s_diag" },
    ...(body && { body: JSON.stringify(body) })
  });
  expect([200, 201]).toContain(start.status);
  const started = await start.json<{ practice_session: PracticeSession }>();
  return started.practice_session;
};

const createStudentForGuardian = async (displayName: string, grade: "K" | "1") => {
  const create = await SELF.fetch("https://api.test/students", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "session=s_diag" },
    body: JSON.stringify({ display_name: displayName, grade })
  });
  expect(create.status).toBe(201);
  const body = await create.json<{ student: { id: string; display_name: string; grade: "K" | "1" } }>();
  return body.student;
};

const startSession = () => startSessionFor("student1");

const postAttempt = (sessionId: string, body: Record<string, unknown>) =>
  SELF.fetch("https://api.test/practice/student1/attempt", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "session=s_diag" },
    body: JSON.stringify({ practice_session_id: sessionId, shown_at: new Date().toISOString(), ...body })
  });

const skillRow = (skillId = "phonics_k_u1_short_a") =>
  env.DB.prepare("SELECT level, streak, ease, due_at, last_seen_at FROM skill_mastery WHERE student_id = ? AND skill_id = ?")
    .bind("student1", skillId).first<MasteryRow>();
const itemRow = (itemId = "phonics_k_u1_short_a_mat") =>
  env.DB.prepare("SELECT level, streak, ease, due_at, last_seen_at FROM item_mastery WHERE student_id = ? AND item_id = ?")
    .bind("student1", itemId).first<MasteryRow>();
const masteryRowsFor = async (card: { skill_id: string; item_id: string }) => [await skillRow(card.skill_id), await itemRow(card.item_id)];
const attemptCount = async () =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM attempt WHERE student_id = ?").bind("student1").first<{ n: number }>())!.n;

const addDaysIso = (iso: string, days: number) => new Date(Date.parse(iso) + days * 86_400_000).toISOString();

const CARD = { skill_id: "phonics_k_u1_short_a", item_id: "phonics_k_u1_short_a_mat" };
let sessionCount = 0;
/** Stores a session directly, so a test can choose its cards and start time. */
const seedSession = async (cards: { skill_id: string; item_id: string }[], startedAt = new Date().toISOString()) => {
  const id = `seeded_${++sessionCount}`;
  await env.DB.prepare("INSERT INTO practice_session (id, student_id, plan_json, started_at) VALUES (?, 'student1', ?, ?)")
    .bind(id, JSON.stringify({ cards }), startedAt).run();
  return id;
};
/** Answers CARD in a session of its own, because each session keeps one answer per card. */
const answerCard = async (body: Record<string, unknown>) =>
  postAttempt(await seedSession([CARD]), { ...CARD, duration_ms: 1000, ...body });
const setTaught = (studentId: string, itemIds: unknown) =>
  SELF.fetch(`https://api.test/students/${studentId}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", cookie: "session=s_diag" },
    body: JSON.stringify({ prefs_json: { taught_item_ids: itemIds } })
  });
const seedMastery = (itemId: string, skillId: string, level: number, streak: number, dueAt: string) =>
  env.DB.prepare("INSERT INTO item_mastery (student_id, item_id, skill_id, level, streak, due_at, last_seen_at) VALUES ('student1', ?, ?, ?, ?, ?, ?)")
    .bind(itemId, skillId, level, streak, dueAt, addDaysIso(dueAt, -1)).run();

const diagnosticsRequest = (configuredEmail: string | undefined, cookie?: string) => {
  const bindings = { ...env } as Env;
  if (configuredEmail === undefined) {
    delete (bindings as Partial<Env>).DIAG_GUARDIAN_EMAIL;
  } else {
    bindings.DIAG_GUARDIAN_EMAIL = configuredEmail;
  }
  return diagRoutes.request(
    "https://api.test/",
    cookie ? { headers: { cookie } } : undefined,
    bindings
  );
};

describe("practice and diagnostic routes", () => {
  beforeEach(resetDb);

  it.each([
    { label: "matching", configuredEmail: "local-guardian@example.com", cookie: "session=s_diag", expected: 200 },
    { label: "non-matching", configuredEmail: "other@example.com", cookie: "session=s_diag", expected: 403 },
    { label: "missing", configuredEmail: undefined, cookie: "session=s_diag", expected: 403 },
    { label: "blank", configuredEmail: "   ", cookie: "session=s_diag", expected: 403 },
    { label: "no session", configuredEmail: "local-guardian@example.com", cookie: undefined, expected: 401 }
  ])("diagnostics returns $expected for $label operator configuration", async ({ configuredEmail, cookie, expected }) => {
    const response = await diagnosticsRequest(configuredEmail, cookie);
    expect(response.status).toBe(expected);
  });

  it("reports completed-session exit markers across pilot households", async () => {
    const otherCreatedAt = "2026-07-01T12:00:00.000Z";
    await env.DB.prepare("INSERT INTO student (id, guardian_id, display_name, grade, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind("student_other", "g_other", "Lin", "K", otherCreatedAt).run();

    const completedSessions = [
      ["creator_1", "student1", "2026-07-01T12:00:00.000Z", "2026-07-01T12:08:00.000Z"],
      ["creator_2", "student2", "2026-07-15T12:00:00.000Z", "2026-07-15T12:09:00.000Z"],
      ["other_1", "student_other", "2026-07-10T12:00:00.000Z", "2026-07-10T12:07:00.000Z"]
    ] as const;
    for (const [id, studentId, startedAt, completedAt] of completedSessions) {
      await env.DB.prepare(
        "INSERT INTO practice_session (id, student_id, plan_json, started_at, completed_at) VALUES (?, ?, '{}', ?, ?)"
      ).bind(id, studentId, startedAt, completedAt).run();
    }

    const response = await diagnosticsRequest("local-guardian@example.com", "session=s_diag");
    expect(response.status).toBe(200);
    const body = await response.json<{
      exit_markers: {
        households: Array<{
          guardian_id: string;
          guardian_email: string;
          completed_sessions: number;
          first_completed_at: string;
          last_completed_at: string;
        }>;
        students: Array<{
          guardian_id: string;
          guardian_email: string;
          student_id: string;
          student_name: string;
          completed_sessions: number;
          first_completed_at: string;
          last_completed_at: string;
        }>;
      };
    }>();

    expect(body.exit_markers.households).toEqual([
      {
        guardian_id: "g_diag",
        guardian_email: "local-guardian@example.com",
        completed_sessions: 2,
        first_completed_at: "2026-07-01T12:08:00.000Z",
        last_completed_at: "2026-07-15T12:09:00.000Z"
      },
      {
        guardian_id: "g_other",
        guardian_email: "other@example.com",
        completed_sessions: 1,
        first_completed_at: "2026-07-10T12:07:00.000Z",
        last_completed_at: "2026-07-10T12:07:00.000Z"
      }
    ]);
    expect(body.exit_markers.students).toEqual([
      {
        guardian_id: "g_diag",
        guardian_email: "local-guardian@example.com",
        student_id: "student1",
        student_name: "Ada",
        completed_sessions: 1,
        first_completed_at: "2026-07-01T12:08:00.000Z",
        last_completed_at: "2026-07-01T12:08:00.000Z"
      },
      {
        guardian_id: "g_diag",
        guardian_email: "local-guardian@example.com",
        student_id: "student2",
        student_name: "Grace",
        completed_sessions: 1,
        first_completed_at: "2026-07-15T12:09:00.000Z",
        last_completed_at: "2026-07-15T12:09:00.000Z"
      },
      {
        guardian_id: "g_other",
        guardian_email: "other@example.com",
        student_id: "student_other",
        student_name: "Lin",
        completed_sessions: 1,
        first_completed_at: "2026-07-10T12:07:00.000Z",
        last_completed_at: "2026-07-10T12:07:00.000Z"
      }
    ]);
  });

  it("creates a practice session and persists guardian-tap attempts", async () => {
    const start = await SELF.fetch("https://api.test/practice/student1/start", { method: "POST", headers: { cookie: "session=s_diag" } });
    expect(start.status).toBe(201);
    const started = await start.json<{ practice_session: { id: string; plan: { cards: { item_id: string; skill_id: string }[] } } }>();
    expect(started.practice_session.plan.cards.length).toBeGreaterThan(0);
    const card = started.practice_session.plan.cards[0]!;

    const attempt = await SELF.fetch("https://api.test/practice/student1/attempt", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: "session=s_diag" },
      body: JSON.stringify({ practice_session_id: started.practice_session.id, skill_id: card.skill_id, item_id: card.item_id, result: "correct", duration_ms: 1200, shown_at: new Date().toISOString() })
    });
    expect(attempt.status).toBe(201);
    const row = await env.DB.prepare("SELECT scoring_source, result FROM attempt WHERE student_id = ?").bind("student1").first<{ scoring_source: string; result: string }>();
    expect(row).toEqual({ scoring_source: "guardian_tap", result: "correct" });
  });

  it("consumes item mastery at start: mastered-not-due rotates out, missed comes back, cards carry kind (002i)", async () => {
    const now = new Date().toISOString();
    // Mastered four days ago, due in four days → must NOT appear today.
    await env.DB.prepare(
      `INSERT INTO item_mastery (student_id, item_id, skill_id, level, streak, due_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind("student1", "pa_k_u1_chain_short_a_01", "pa_k_u1_blend_two_sound", 3, 5, addDaysIso(now, 4), addDaysIso(now, -1)).run();
    // Missed yesterday (streak reset, due) → MUST appear via the missed bucket,
    // even though it sits beyond the first planSize items in scope order.
    await env.DB.prepare(
      `INSERT INTO item_mastery (student_id, item_id, skill_id, level, streak, due_at, last_seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind("student1", "phonics_k_u2_o_dog", "phonics_k_u2_cvc_blend_short_o", 1, 0, addDaysIso(now, -1), addDaysIso(now, -1)).run();

    const session = await startSession();
    const ids = session.plan.cards.map((card) => card.item_id);
    expect(ids).not.toContain("pa_k_u1_chain_short_a_01");
    expect(ids).toContain("phonics_k_u2_o_dog");
    for (const card of session.plan.cards as { kind?: string }[]) {
      expect(["pa", "phonics", "heart", "fluency"]).toContain(card.kind);
    }
  });

  it("starts grade-aware plans from scheduler content", async () => {
    const kSession = await startSessionFor("student1");
    const firstGradeSession = await startSessionFor("student2");

    expect(kSession.plan.cards[0]?.skill_id).toBe("pa_k_u1_blend_two_sound");
    expect(kSession.plan.cards[0]?.guardian_script).toBe(
      "Slide under the letters and say the word without stopping: ‘aaat, at.’ Then your child tries."
    );
    expect(kSession.plan.cards[0]?.student_task).toBe(
      "Your child slides a finger under the letters and reads each word."
    );
    expect(firstGradeSession.plan.cards[0]?.skill_id).toBe("pa_k_u1_blend_two_sound");
    expect(new Set(kSession.plan.cards.map((card) => card.skill_id)).size).toBeGreaterThan(1);
    expect(new Set(firstGradeSession.plan.cards.map((card) => card.skill_id)).size).toBeGreaterThan(1);
  });

  it("supports one guardian adding K and 1st-grade siblings and starting grade-correct practice for each", async () => {
    const kStudent = await createStudentForGuardian("Maya", "K");
    const firstGradeStudent = await createStudentForGuardian("Noah", "1");

    const list = await SELF.fetch("https://api.test/students", { headers: { cookie: "session=s_diag" } });
    expect(list.status).toBe(200);
    const listed = await list.json<{ students: { id: string; display_name: string; grade: "K" | "1" }[] }>();
    expect(listed.students).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: kStudent.id, display_name: "Maya", grade: "K" }),
      expect.objectContaining({ id: firstGradeStudent.id, display_name: "Noah", grade: "1" })
    ]));

    const kSession = await startSessionFor(kStudent.id);
    const firstGradeSession = await startSessionFor(firstGradeStudent.id);

    expect(kSession.student_id).toBe(kStudent.id);
    expect(kSession.plan.cards.length).toBeGreaterThan(0);
    expect(firstGradeSession.student_id).toBe(firstGradeStudent.id);
    expect(firstGradeSession.plan.cards.length).toBeGreaterThan(0);
  });

  it("rejects non-guardian-tap scoring sources and gates diagnostics", async () => {
    const start = await SELF.fetch("https://api.test/practice/student1/start", { method: "POST", headers: { cookie: "session=s_diag" } });
    const started = await start.json<{ practice_session: { id: string; plan: { cards: { item_id: string; skill_id: string }[] } } }>();
    const card = started.practice_session.plan.cards[0]!;
    const rejected = await SELF.fetch("https://api.test/practice/student1/attempt", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: "session=s_diag" },
      body: JSON.stringify({ practice_session_id: started.practice_session.id, skill_id: card.skill_id, item_id: card.item_id, result: "correct", scoring_source: "mic_auto", duration_ms: 1200, shown_at: new Date().toISOString() })
    });
    expect(rejected.status).toBe(400);

    const forbidden = await SELF.fetch("https://api.test/guardian/diag", { headers: { cookie: "session=s_other" } });
    expect(forbidden.status).toBe(403);
    const allowed = await SELF.fetch("https://api.test/guardian/diag", { headers: { cookie: "session=s_diag" } });
    expect(allowed.status).toBe(200);
  });

  it("rejects attempts whose skill_id/item_id are not in the started plan", async () => {
    const start = await SELF.fetch("https://api.test/practice/student1/start", { method: "POST", headers: { cookie: "session=s_diag" } });
    const started = await start.json<{ practice_session: { id: string; plan: { cards: { item_id: string; skill_id: string }[] } } }>();
    const forged = await SELF.fetch("https://api.test/practice/student1/attempt", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: "session=s_diag" },
      body: JSON.stringify({
        practice_session_id: started.practice_session.id,
        skill_id: "phonics_k_u1_short_a",
        item_id: "not_in_plan",
        result: "correct",
        duration_ms: 100,
        shown_at: new Date().toISOString()
      })
    });
    expect(forged.status).toBe(400);
  });

  it("sends recorded letter sounds only to the designated operator's family (spec 007)", async () => {
    type SoundCard = { chain?: unknown; letter_sounds?: Record<string, string> };
    const chainCard = (plan: PracticeSession["plan"]) => (plan.cards as SoundCard[]).find((c) => c.chain)!;

    const family = await startSessionFor("student1");
    expect(chainCard(family.plan).letter_sounds).toMatchObject({
      a: "/audio/generated/sound_short_a.m4a",
      m: "/audio/generated/sound_m.m4a"
    });

    await env.DB.prepare("INSERT INTO student (id, guardian_id, display_name, grade, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind("student_other", "g_other", "Lin", "K", new Date().toISOString()).run();
    const res = await SELF.fetch("https://api.test/practice/student_other/start", { method: "POST", headers: { cookie: "session=s_other" } });
    const other = (await res.json<{ practice_session: PracticeSession }>()).practice_session;
    expect(chainCard(other.plan)).toBeDefined();
    expect(chainCard(other.plan).letter_sounds).toBeUndefined();
  });

  it("bases last_seen_at and due_at on the server scored_at, not a stale or zero base", async () => {
    const session = await startSession();
    const card = session.plan.cards[0]!;
    const before = Date.now() - 60_000;
    const res = await postAttempt(session.id, { skill_id: card.skill_id, item_id: card.item_id, result: "correct", duration_ms: 1200 });
    const after = Date.now() + 60_000;
    expect(res.status).toBe(201);
    for (const row of await masteryRowsFor(card)) {
      const seen = Date.parse(row!.last_seen_at);
      // last_seen_at is the real server scored_at (within the request window), not epoch 0 / null / far future.
      expect(seen).toBeGreaterThanOrEqual(before);
      expect(seen).toBeLessThanOrEqual(after);
      // due_at is exactly one interval (level 1 => 12 hours) past that same base.
      expect(Date.parse(row!.due_at)).toBe(seen + 12 * 3_600_000);
    }
  });

  it("rolls back the entire D1 batch when a later statement violates a constraint", async () => {
    // Proves the atomicity the attempt handler relies on: a batch is one transaction,
    // so a later failure leaves no earlier row behind. Second insert violates
    // CHECK (level BETWEEN 0 AND 4).
    await expect(
      env.DB.batch([
        env.DB.prepare("INSERT INTO skill_mastery (student_id, skill_id, level, streak) VALUES (?, ?, ?, ?)").bind("student1", "skill_valid", 1, 1),
        env.DB.prepare("INSERT INTO skill_mastery (student_id, skill_id, level, streak) VALUES (?, ?, ?, ?)").bind("student1", "skill_bad", 99, 0)
      ])
    ).rejects.toThrow();
    const valid = await env.DB.prepare("SELECT skill_id FROM skill_mastery WHERE student_id = ? AND skill_id = ?").bind("student1", "skill_valid").first();
    expect(valid).toBeNull();
  });

  it("writes no attempt or mastery row when the attempt is not in the plan", async () => {
    const session = await startSession();
    const forged = await postAttempt(session.id, { skill_id: "phonics_k_u1_short_a", item_id: "not_in_plan", result: "correct", duration_ms: 100 });
    expect(forged.status).toBe(400);
    expect(await attemptCount()).toBe(0);
    expect(await skillRow()).toBeNull();
    expect(await itemRow()).toBeNull();
  });

  it("returns 409 and writes nothing for a completed session", async () => {
    const session = await startSession();
    const card = session.plan.cards[0]!;
    await env.DB.prepare("UPDATE practice_session SET completed_at = ? WHERE id = ?").bind(new Date().toISOString(), session.id).run();
    const res = await postAttempt(session.id, { skill_id: card.skill_id, item_id: card.item_id, result: "correct", duration_ms: 1200 });
    expect(res.status).toBe(409);
    expect(await attemptCount()).toBe(0);
    expect(await skillRow()).toBeNull();
    expect(await itemRow()).toBeNull();
  });
});

describe("family review rules (spec 008)", () => {
  beforeEach(resetDb);

  const hoursUntilDue = (row: MasteryRow | null) => (Date.parse(row!.due_at) - Date.parse(row!.last_seen_at)) / 3_600_000;
  const state = async () => {
    const rows = await masteryRowsFor(CARD);
    expect({ ...rows[0] }).toEqual({ ...rows[1] }); // skill and item move together
    return { level: rows[1]!.level, streak: rows[1]!.streak, hours: hoursUntilDue(rows[1]!) };
  };
  const today = () => new Date(Date.now() - 6 * 3_600_000).toISOString();

  it("moves levels and spaces reviews 12 hours short of whole days", async () => {
    await answerCard({ result: "correct" });
    expect(await state()).toEqual({ level: 1, streak: 1, hours: 12 });
    await answerCard({ result: "correct" });
    expect(await state()).toEqual({ level: 2, streak: 2, hours: 36 });
    await answerCard({ result: "correct" });
    expect(await state()).toEqual({ level: 3, streak: 3, hours: 84 });
    await answerCard({ result: "correct" });
    expect(await state()).toEqual({ level: 4, streak: 4, hours: 156 });
    await answerCard({ result: "incorrect" });
    expect(await state()).toEqual({ level: 3, streak: 0, hours: 12 });
    await answerCard({ result: "skipped" });
    expect(await state()).toEqual({ level: 3, streak: 0, hours: 84 });
  });

  it("rests a skipped new card instead of offering it again", async () => {
    await answerCard({ result: "skipped" });
    expect(await state()).toEqual({ level: 0, streak: 0, hours: 60 });
  });

  it("holds the level of a helped answer, brings the card back next day, and leaves it out of the score", async () => {
    await answerCard({ result: "correct" });
    await answerCard({ result: "correct" });
    expect((await answerCard({ result: "correct", assisted: true })).status).toBe(201);
    expect(await state()).toEqual({ level: 2, streak: 0, hours: 12 });

    const res = await SELF.fetch("https://api.test/students/student1/progress", { headers: { cookie: "session=s_diag" } });
    const { progress } = await res.json<{ progress: { total_attempts: number; correct: number; skills: { correct: number }[] } }>();
    expect(progress).toMatchObject({ total_attempts: 3, correct: 2, skills: [{ correct: 2 }] });
  });

  it("counts a missed helped answer as a miss", async () => {
    await answerCard({ result: "correct" });
    await answerCard({ result: "incorrect", assisted: true });
    expect(await state()).toEqual({ level: 0, streak: 0, hours: 12 });
  });

  it("saves one answer per card when a tap is sent again, even after the session is complete", async () => {
    const id = await seedSession([CARD]);
    const first = await postAttempt(id, { ...CARD, result: "correct", duration_ms: 900 });
    expect(first.status).toBe(201);
    const again = await postAttempt(id, { ...CARD, result: "incorrect", duration_ms: 900 });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(await first.json());
    await env.DB.prepare("UPDATE practice_session SET completed_at = ? WHERE id = ?").bind(new Date().toISOString(), id).run();
    expect((await postAttempt(id, { ...CARD, result: "correct", duration_ms: 900 })).status).toBe(200);
    expect(await attemptCount()).toBe(1);
    expect((await state()).level).toBe(1);
  });

  it("saves one answer when two devices send the same card together", async () => {
    const id = await seedSession([CARD]);
    const statuses = (await Promise.all([1, 2, 3].map(() => postAttempt(id, { ...CARD, result: "correct", duration_ms: 900 })))).map((r: Response) => r.status);
    expect(statuses.sort()).toEqual([200, 200, 201]);
    expect(await attemptCount()).toBe(1);
    expect((await state()).level).toBe(1);
  });

  it("limits cards to the taught list, and rejects a malformed list", async () => {
    const list = ["phonics_k_u1_short_a_mat", "heart_k_u1_the"];
    expect((await setTaught("student1", list)).status).toBe(200);
    expect((await startSession()).plan.cards.map((c) => c.item_id).sort()).toEqual([...list].sort());
    expect((await setTaught("student1", "mat")).status).toBe(400);
    expect((await setTaught("student1", ["not_a_card"])).status).toBe(400);
  });

  it("resumes today's unfinished round on another device", async () => {
    const first = await startSessionFor("student1", { day_start: today() });
    const card = first.plan.cards[0]!;
    await postAttempt(first.id, { skill_id: card.skill_id, item_id: card.item_id, result: "correct", assisted: true, duration_ms: 900 });
    const second = await startSessionFor("student1", { day_start: today() });
    expect(second.id).toBe(first.id);
    expect(second.answered_item_ids).toEqual([card.item_id]);
    expect(second.plan).toEqual(first.plan);
  });

  it("does not resume a round from an earlier day", async () => {
    const old = await seedSession([CARD], addDaysIso(new Date().toISOString(), -1));
    const session = await startSessionFor("student1", { day_start: today() });
    expect(session.id).not.toBe(old);
    expect(session.plan.cards).toHaveLength(5);
  });

  it("does not resume a round that holds a card no longer on the taught list", async () => {
    const old = await seedSession([CARD]);
    await setTaught("student1", ["heart_k_u1_the"]);
    const session = await startSession();
    expect(session.id).not.toBe(old);
    expect(session.plan.cards.map((c) => c.item_id)).toEqual(["heart_k_u1_the"]);
  });

  it("adds no new cards to a second round, and closes a round whose finish was lost", async () => {
    await seedMastery("heart_k_u1_the", "heart_k_u1_batch_01", 1, 0, addDaysIso(new Date().toISOString(), -1));
    const first = await seedSession([CARD]);
    await postAttempt(first, { ...CARD, result: "correct", duration_ms: 900 });
    const second = await startSessionFor("student1", { day_start: today() });
    expect(second.id).not.toBe(first);
    expect(second.plan.cards.map((c) => c.item_id)).toEqual(["heart_k_u1_the"]);
    const closed = await env.DB.prepare("SELECT completed_at FROM practice_session WHERE id = ?").bind(first).first<{ completed_at: string | null }>();
    expect(closed!.completed_at).not.toBeNull();
  });

  it("stores no session when there is nothing to practice", async () => {
    await setTaught("student1", []);
    const session = await startSession();
    expect(session.plan.cards).toEqual([]);
    const stored = await env.DB.prepare("SELECT COUNT(*) AS n FROM practice_session").first<{ n: number }>();
    expect(stored!.n).toBe(0);
  });

  it.each(["not a date", "2020-01-01T00:00:00.000Z", "2999-01-01T00:00:00.000Z", 7])("ignores an unusable day_start: %s", async (dayStart) => {
    await answerCard({ result: "correct" });
    // The fallback is the last 12 hours, so today's answer still blocks new cards.
    expect((await startSessionFor("student1", { day_start: dayStart })).plan.cards).toEqual([]);
  });
});
