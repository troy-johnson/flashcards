import { describe, expect, it } from "vitest";
import { buildPracticePlan, type MasteryState } from "./planner";
import { loadSchedulerContent, type SchedulerContent, type SchedulerItem, type Skill } from "./content";

/** Fixed clock for deterministic selection (002i D2). */
const NOW = "2026-07-04T12:00:00.000Z";
const YESTERDAY = "2026-07-03T12:00:00.000Z";
const IN_FOUR_DAYS = "2026-07-08T12:00:00.000Z";

const emptyState = { itemMastery: {}, now: NOW };

const ids = (plan: { cards: { item_id: string }[] }) => plan.cards.map((c) => c.item_id);
const range = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => `it_${String(i + from).padStart(3, "0")}`);

const testSkill = (skill_id: string): Skill => ({
  skill_id,
  grade: "K",
  prerequisites: [],
  display_name: skill_id,
  guardian_description: "A test-only skill description."
});

/** Builds synthetic content with `count` items under one K skill, to stress the daily-plan cap. */
const overCapContent = (count: number): SchedulerContent => {
  const items: SchedulerItem[] = Array.from({ length: count }, (_, i) => ({
    item_id: `it_${String(i).padStart(3, "0")}`,
    skill_id: "skill_a",
    text: `item ${i}`,
    kind: "phonics"
  }));
  return {
    skills: [testSkill("skill_a")],
    units: [{ unit_id: "u1", grade: "K", skill_ids: ["skill_a"] }],
    itemsById: Object.fromEntries(items.map((it) => [it.item_id, it])),
    itemsBySkill: { skill_a: items },
    dailyPlanSizeByGrade: { K: 10, "1": 10 },
    newPerDay: 5
  };
};

/** Two-skill synthetic content for interleaving assertions. */
const twoSkillContent = (): SchedulerContent => {
  const mk = (skill: string, i: number): SchedulerItem => ({
    item_id: `${skill}_it${i}`,
    skill_id: skill,
    text: `${skill} ${i}`,
    kind: "phonics"
  });
  const a = [mk("skill_a", 0), mk("skill_a", 1)];
  const b = [mk("skill_b", 0), mk("skill_b", 1)];
  return {
    skills: [
      testSkill("skill_a"),
      testSkill("skill_b")
    ],
    units: [{ unit_id: "u1", grade: "K", skill_ids: ["skill_a", "skill_b"] }],
    itemsById: Object.fromEntries([...a, ...b].map((it) => [it.item_id, it])),
    itemsBySkill: { skill_a: a, skill_b: b },
    dailyPlanSizeByGrade: { K: 4, "1": 4 },
    newPerDay: 5
  };
};

const mastered = (dueAt: string): MasteryState => ({
  level: 3,
  streak: 5,
  due_at: dueAt,
  last_seen_at: YESTERDAY
});

const missed = (dueAt: string = YESTERDAY): MasteryState => ({
  level: 0,
  streak: 0,
  due_at: dueAt,
  last_seen_at: YESTERDAY
});

describe("buildPracticePlan — selection layer (002i D2)", () => {
  it("excludes a mastered item until its due_at, then brings it back via review", () => {
    const itemMastery = { pa_k_u1_chain_short_a_01: mastered(IN_FOUR_DAYS) };
    const today = buildPracticePlan({ grade: "K", ...emptyState, itemMastery });
    expect(today.cards.map((c) => c.item_id)).not.toContain("pa_k_u1_chain_short_a_01");

    const afterDue = buildPracticePlan({
      grade: "K",
      ...emptyState,
      itemMastery,
      now: "2026-07-09T12:00:00.000Z"
    });
    expect(afterDue.cards.map((c) => c.item_id)).toContain("pa_k_u1_chain_short_a_01");
  });

  it("interleaves so no two consecutive cards share a skill when avoidable", () => {
    const plan = buildPracticePlan({ grade: "K", ...emptyState }, twoSkillContent());
    expect(plan.cards.map((c) => c.skill_id)).toEqual(["skill_a", "skill_b", "skill_a", "skill_b"]);
  });

  it("is deterministic for a fixed (content, mastery, now) input", () => {
    const input = {
      grade: "K",
      ...emptyState,
      itemMastery: { pa_k_u1_chain_short_a_01: missed(), heart_k_u1_the: mastered(YESTERDAY) }
    };
    expect(buildPracticePlan(input)).toEqual(buildPracticePlan(input));
  });

  it("carries kind, answer, and heart parts on plan cards (002i D3)", () => {
    const plan = buildPracticePlan({ grade: "K", ...emptyState, newLimit: 10, taughtItemIds: ["pa_k_u1_chain_short_a_01", "phonics_k_u1_short_a_mat", "heart_k_u1_the"] });
    const pa = plan.cards.find((c) => c.item_id === "pa_k_u1_chain_short_a_01");
    expect(pa?.kind).toBe("pa");
    expect(pa?.answer).toBe("at, am, Sam, sat, mat, map");

    const heart = plan.cards.find((c) => c.kind === "heart");
    expect(heart).toBeDefined();
    expect(heart?.regular_parts?.length).toBeGreaterThan(0);
    expect(heart?.irregular_parts?.length).toBeGreaterThan(0);

    for (const card of plan.cards) {
      expect(["pa", "phonics", "heart", "fluency"]).toContain(card.kind);
    }
  });

  it("carries authored caregiver and child instructions only on their canonical PA card", () => {
    const plan = buildPracticePlan({ grade: "K", ...emptyState });
    const pa = plan.cards.find((c) => c.item_id === "pa_k_u1_chain_short_a_01");
    expect(pa?.guardian_script).toBe(
      "Slide under the letters and say the word without stopping: ‘aaat, at.’ Then your child tries."
    );
    expect(pa?.student_task).toBe(
      "Your child slides a finger under the letters and reads each word."
    );

    const unrelated = plan.cards.find((c) => c.item_id === "phonics_k_u1_short_a_mat");
    expect(unrelated).toBeDefined();
    expect(unrelated && "guardian_script" in unrelated).toBe(false);
    expect(unrelated && "student_task" in unrelated).toBe(false);
  });

  it("plans at most one word chain per session and carries its words (spec 007)", () => {
    const plan = buildPracticePlan({ grade: "K", ...emptyState });
    const chains = plan.cards.filter((c) => c.chain);
    expect(chains).toHaveLength(1);
    expect(chains[0]?.chain?.[0]).toEqual({ text: "at", say: "aaat", sound_ids: ["sound_short_a", "sound_t"] });
    expect(plan.cards).toHaveLength(5); // the held-back chain leaves no gap
  });

  it("holds the next word chain until the one before it is learned (spec 007)", () => {
    const chainIds = (state: MasteryState) =>
      buildPracticePlan({ grade: "K", ...emptyState, itemMastery: { pa_k_u1_chain_short_a_01: state } })
        .cards.filter((c) => c.chain).map((c) => c.item_id);
    // Skipped and resting: the sibling must not take its place.
    expect(chainIds({ level: 0, streak: 0, due_at: IN_FOUR_DAYS, last_seen_at: YESTERDAY })).toEqual([]);
    expect(chainIds({ level: 2, streak: 2, due_at: IN_FOUR_DAYS, last_seen_at: YESTERDAY })).toEqual(["pa_k_u1_chain_short_a_02"]);
  });

  it("propagates item speech_text onto plan cards, omitting it when absent (003a Task 5)", () => {
    const mk = (id: string, speech?: string): SchedulerItem => ({
      item_id: id,
      skill_id: "phonics_test",
      text: id === "phonics_test_read" ? "read" : "mat",
      kind: "phonics",
      ...(speech ? { speech_text: speech } : {})
    });
    const items = [mk("phonics_test_read", "reed"), mk("phonics_test_mat")];
    const content: SchedulerContent = {
      skills: [testSkill("phonics_test")],
      units: [{ unit_id: "k_u1", grade: "K", skill_ids: ["phonics_test"] }],
      itemsById: Object.fromEntries(items.map((it) => [it.item_id, it])),
      itemsBySkill: { phonics_test: items },
      dailyPlanSizeByGrade: { K: 10, "1": 10 },
      newPerDay: 5
    };
    const plan = buildPracticePlan({ grade: "K", ...emptyState }, content);
    const read = plan.cards.find((c) => c.item_id === "phonics_test_read");
    const mat = plan.cards.find((c) => c.item_id === "phonics_test_mat");
    expect(read?.speech_text).toBe("reed");
    expect(mat).toBeDefined();
    expect(mat && "speech_text" in mat).toBe(false);
  });

  it("returns an empty plan for an unsupported grade", () => {
    expect(buildPracticePlan({ grade: "Z", ...emptyState }).cards).toEqual([]);
  });

  it("returns an empty plan when nothing is due and nothing is new", () => {
    const itemMastery = Object.fromEntries(range(0, 3).map((id) => [id, mastered(IN_FOUR_DAYS)]));
    expect(ids(buildPracticePlan({ grade: "K", ...emptyState, itemMastery }, overCapContent(3)))).toEqual([]);
  });
});

describe("buildPracticePlan — family review rules (spec 008)", () => {
  it("gives a new student at most 5 new cards, in scope order", () => {
    expect(ids(buildPracticePlan({ grade: "K", ...emptyState }, overCapContent(40)))).toEqual(range(0, 5));
    expect(ids(buildPracticePlan({ grade: "1", ...emptyState }, overCapContent(40)))).toEqual(range(0, 5));
  });

  it("caps a round at 10 cards and takes due misses before other due cards and new cards", () => {
    const itemMastery: Record<string, MasteryState> = {};
    for (const id of range(0, 9)) itemMastery[id] = { ...mastered(YESTERDAY), due_at: "2026-06-20T00:00:00.000Z" };
    for (const id of range(20, 6)) itemMastery[id] = missed("2026-07-04T06:00:00.000Z"); // due last, still first
    const plan = ids(buildPracticePlan({ grade: "K", ...emptyState, itemMastery }, overCapContent(40)));
    expect(plan).toEqual([...range(20, 6), ...range(0, 4)]);
  });

  it("treats a missed mastered card as a miss", () => {
    const itemMastery: Record<string, MasteryState> = { it_030: { ...mastered(YESTERDAY), streak: 0 } };
    for (const id of range(0, 12)) itemMastery[id] = mastered("2026-06-20T00:00:00.000Z");
    expect(ids(buildPracticePlan({ grade: "K", ...emptyState, itemMastery }, overCapContent(40)))[0]).toBe("it_030");
  });

  it("adds no new cards when the caller sets newLimit to 0", () => {
    const itemMastery = { it_003: missed() };
    expect(ids(buildPracticePlan({ grade: "K", ...emptyState, itemMastery, newLimit: 0 }, overCapContent(40)))).toEqual(["it_003"]);
  });

  it("uses only the taught items when the student has a list", () => {
    const taughtItemIds = ["it_030", "it_007"];
    const itemMastery = { it_001: missed() }; // seen and due, but not on the list
    expect(ids(buildPracticePlan({ grade: "K", ...emptyState, itemMastery, taughtItemIds }, overCapContent(40)))).toEqual(["it_007", "it_030"]);
    expect(ids(buildPracticePlan({ grade: "K", ...emptyState, taughtItemIds: [] }, overCapContent(40)))).toEqual([]);
  });

  it("keeps short-u words for a first grader who has read four short-e words", () => {
    const short = loadSchedulerContent().itemsBySkill["phonics_1_u1_short_e_u"]!;
    const shortE = short.filter((i) => /^[^aiou]*e[^aiou]*$/.test(i.text)).slice(0, 4);
    const bug = short.find((i) => i.text === "bug")!;
    expect(shortE).toHaveLength(4);
    const itemMastery = Object.fromEntries(shortE.map((i) => [i.item_id, { level: 1, streak: 1, due_at: IN_FOUR_DAYS, last_seen_at: YESTERDAY }]));
    const taughtItemIds = [...shortE.map((i) => i.item_id), bug.item_id];
    expect(ids(buildPracticePlan({ grade: "1", ...emptyState, itemMastery, taughtItemIds }))).toEqual([bug.item_id]);
  });
});
