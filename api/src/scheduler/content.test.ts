import { describe, expect, it } from "vitest";
import { loadSchedulerContent, type Skill } from "./content";

const testSkill = (skill_id: string): Skill => ({
  skill_id,
  grade: "K",
  prerequisites: [],
  display_name: "Test skill",
  guardian_description: "A test-only skill description."
});

describe("loadSchedulerContent", () => {
  const content = loadSchedulerContent();

  it("loads every skill from skills.json", () => {
    expect(content.skills.map((s) => s.skill_id).sort()).toEqual(
      [
        "fluency_1_u1_short_vowel_sentences",
        "fluency_1_u2_letter_team_sentences",
        "fluency_1_u3_blend_sentences",
        "fluency_k_u1_cvc_sentences",
        "fluency_k_u2_cvc_sentences",
        "heart_1_u1_batch_01",
        "heart_k_u1_batch_01",
        "pa_k_u1_blend_two_sound",
        "pa_k_u1_isolate_initial_sound",
        "pa_k_u2_segment_three_sound",
        "phonics_1_u1_alphabet_review",
        "phonics_1_u1_short_e_u",
        "phonics_1_u1_short_i",
        "phonics_1_u2_ck",
        "phonics_1_u2_double_letters",
        "phonics_1_u2_sh",
        "phonics_1_u2_ch",
        "phonics_1_u2_th",
        "phonics_1_u2_wh",
        "phonics_1_u2_ng",
        "phonics_1_u3_s_blends",
        "phonics_1_u3_l_blends",
        "phonics_1_u3_r_blends",
        "phonics_1_u3_end_blends",
        "phonics_1_u3_nk",
        "phonics_1_u3_five_sounds",
        "phonics_k_u1_consonants_mstp",
        "phonics_k_u1_cvc_blend_short_a",
        "phonics_k_u1_short_a",
        "phonics_k_u2_consonants_ncdg",
        "phonics_k_u2_cvc_blend_short_o",
        "phonics_k_u2_short_o"
      ].sort()
    );
  });

  it("loads canonical family-facing metadata for every retained skill", () => {
    for (const skill of content.skills) {
      expect(skill.display_name.trim().length).toBeGreaterThan(0);
      expect(skill.guardian_description.trim().length).toBeGreaterThan(0);
    }
    expect(content.skills.find((skill) => skill.skill_id === "phonics_k_u1_short_a")).toMatchObject({
      display_name: "Short a",
      guardian_description: "Recognizes the short a sound, as in “mat.”"
    });
  });

  it("retains metadata for a deprecated skill while continuing to exclude deprecated items", () => {
    const injected = loadSchedulerContent({
      skills: [
        {
          skill_id: "phonics_k_retired",
          grade: "K",
          prerequisites: [],
          deprecated: true,
          display_name: "Earlier phonics",
          guardian_description: "A retained historical skill."
        }
      ],
      units: [],
      items: [
        {
          item_id: "phonics_k_retired_item",
          skill_id: "phonics_k_retired",
          text: "mat",
          deprecated: true
        }
      ]
    });

    expect(injected.skills[0]).toMatchObject({
      deprecated: true,
      display_name: "Earlier phonics",
      guardian_description: "A retained historical skill."
    });
    expect(injected.itemsById).toEqual({});
  });

  it("loads every unit from scope-sequence.json", () => {
    expect(content.units.map((u) => u.unit_id)).toEqual(["k_u1", "k_u2", "1_u1", "1_u2", "1_u3"]);
  });

  /** Each letter team or doubled letter is one sound, so it becomes one consonant. */
  const hasBlend = (word: string) =>
    /[^aeiou]{2}/.test(word.toLowerCase().replace(/sh|ch|th|wh|ck|ng|ll|ss|ff|zz/g, "b"));
  const textsIn = (unitId: string, kind: string) =>
    content.units
      .find((unit) => unit.unit_id === unitId)!
      .skill_ids.flatMap((id) => content.itemsBySkill[id] ?? [])
      .filter((item) => item.kind === kind)
      .map((item) => item.text);
  const heartWords = Object.values(content.itemsById)
    .filter((item) => item.kind === "heart")
    .map((item) => item.text.toLowerCase());

  it("keeps blends out of the letter-team unit and in every word of the blends unit", () => {
    const sentenceWords = textsIn("1_u2", "fluency")
      .flatMap((text) => text.toLowerCase().match(/[a-z]+/g) ?? [])
      .filter((word) => !heartWords.includes(word));
    expect([...textsIn("1_u2", "phonics"), ...sentenceWords].filter(hasBlend)).toEqual([]);
    expect(textsIn("1_u3", "phonics").filter((word) => !hasBlend(word))).toEqual([]);
  });

  it("does not repeat a word that an earlier unit already has", () => {
    const words = [...textsIn("1_u2", "phonics"), ...textsIn("1_u3", "phonics")];
    const earlier = [...["k_u1", "k_u2", "1_u1"].flatMap((unit) => textsIn(unit, "phonics")), ...heartWords];
    expect(words.length).toBeGreaterThan(0);
    expect(words.filter((word, i) => words.indexOf(word) !== i || earlier.includes(word))).toEqual([]);
  });

  it("indexes live items by id and excludes deprecated ones", () => {
    const ids = Object.keys(content.itemsById);
    // Representative live items across every category are indexed.
    expect(ids).toEqual(
      expect.arrayContaining([
        "pa_k_u1_chain_short_a_01",
        "phonics_k_u1_short_a_mat",
        "phonics_k_u2_o_dog",
        "phonics_1_u1_short_i_bit",
        "heart_k_u1_the",
        "heart_1_u1_do",
        "fluency_k_u1_sam_sat",
        "fluency_k_u2_the_cat_sat",
        "fluency_1_u1_the_kid_can_sit"
      ])
    );
    // Deprecated cat items are retired — never indexed (R2-F4).
    expect(ids).not.toContain("phonics_k_u1_short_a_cat");
    expect(ids).not.toContain("fluency_k_u1_cat_sat");
  });

  it("groups items by skill", () => {
    // The short-a vowel exemplar is the R2-F4 replacement, not the retired cat item.
    expect(content.itemsBySkill["phonics_k_u1_short_a"]?.map((i) => i.item_id)).toEqual([
      "phonics_k_u1_short_a_mat"
    ]);
    expect(content.itemsBySkill["pa_k_u1_blend_two_sound"]?.map((i) => i.item_id)).toEqual([
      "pa_k_u1_chain_short_a_01",
      "pa_k_u1_chain_short_a_02"
    ]);
  });

  it("normalizes item text as text ?? prompt ?? item_id", () => {
    // item with prompt only falls back to prompt
    expect(content.itemsById["pa_k_u1_chain_short_a_01"]?.text).toBe("Build words: at, am, Sam, sat, mat, map.");
    // item with text uses text directly
    expect(content.itemsById["phonics_k_u1_short_a_mat"]?.text).toBe("mat");
  });

  it("never produces an item with undefined text", () => {
    for (const item of Object.values(content.itemsById)) {
      expect(item.text).toBeTypeOf("string");
      expect(item.text.length).toBeGreaterThan(0);
    }
  });

  it("exposes round size and the daily new-card limit from scheduler-config.json", () => {
    expect(content.dailyPlanSizeByGrade).toEqual({ K: 10, "1": 10 });
    expect(content.newPerDay).toBe(5);
  });

  it("validates that every item references a known skill", () => {
    const skillIds = new Set(content.skills.map((s) => s.skill_id));
    for (const item of Object.values(content.itemsById)) {
      expect(skillIds.has(item.skill_id)).toBe(true);
    }
  });

  it("validates that every unit references known skills", () => {
    const skillIds = new Set(content.skills.map((s) => s.skill_id));
    for (const unit of content.units) {
      for (const skillId of unit.skill_ids) {
        expect(skillIds.has(skillId)).toBe(true);
      }
    }
  });

  it("derives card kind from the skill-id prefix (002i D1)", () => {
    expect(content.itemsById["pa_k_u1_chain_short_a_01"]?.kind).toBe("pa");
    expect(content.itemsById["phonics_k_u1_short_a_mat"]?.kind).toBe("phonics");
    expect(content.itemsById["heart_k_u1_the"]?.kind).toBe("heart");
    expect(content.itemsById["fluency_k_u1_sam_sat"]?.kind).toBe("fluency");
  });

  it("preserves answer and heart-part fields on normalized items", () => {
    expect(content.itemsById["pa_k_u1_chain_short_a_01"]?.answer).toBe("at, am, Sam, sat, mat, map");
    expect(content.itemsById["heart_k_u1_the"]?.regular_parts).toEqual(["th"]);
    expect(content.itemsById["heart_k_u1_the"]?.irregular_parts).toEqual(["e"]);
  });

  it("schedules as as a heart word and preserves the short-a decodable bar with Sam", () => {
    expect(content.itemsById["phonics_k_u1_cvc_a_as"]).toBeUndefined();
    expect(content.itemsById["heart_k_u1_as"]).toMatchObject({
      kind: "heart",
      text: "as",
      regular_parts: ["a"],
      irregular_parts: ["s"]
    });
    expect(content.itemsById["phonics_k_u1_cvc_a_sam"]).toMatchObject({
      kind: "phonics",
      text: "Sam",
      skill_id: "phonics_k_u1_cvc_blend_short_a"
    });
    expect(
      content.itemsBySkill["phonics_k_u1_cvc_blend_short_a"]?.map((item) => item.item_id)
    ).toContain("phonics_k_u1_cvc_a_sam");
    expect(
      content.itemsBySkill["phonics_k_u1_cvc_blend_short_a"]?.map((item) => item.item_id)
    ).not.toContain("phonics_k_u1_cvc_a_as");
  });

  it("preserves authored caregiver and child PA instructions during normalization", () => {
    const item = content.itemsById["pa_k_u1_chain_short_a_01"];
    expect(item?.guardian_script).toBe(
      "Slide under the letters and say the word without stopping: ‘aaat, at.’ Then your child tries."
    );
    expect(item?.student_task).toBe(
      "Your child slides a finger under the letters and reads each word."
    );
  });

  it("keeps caregiver and child instructions absent when they are unauthored", () => {
    const item = content.itemsById["phonics_k_u1_short_a_mat"];
    expect(item).toBeDefined();
    expect(item && "guardian_script" in item).toBe(false);
    expect(item && "student_task" in item).toBe(false);
  });

  it("preserves item speech_text as the sole TTS pronunciation override (003a Task 5)", () => {
    const injected = loadSchedulerContent({
      skills: [testSkill("phonics_test")],
      units: [{ unit_id: "k_u1", grade: "K", skill_ids: ["phonics_test"] }],
      items: [
        { item_id: "phonics_test_read", skill_id: "phonics_test", text: "read", speech_text: "reed" },
        { item_id: "phonics_test_mat", skill_id: "phonics_test", text: "mat" }
      ]
    });
    expect(injected.itemsById["phonics_test_read"]?.speech_text).toBe("reed");
    expect(injected.itemsById["phonics_test_mat"]?.speech_text).toBeUndefined();
  });

  it("throws when a skill id has no known kind prefix", () => {
    expect(() =>
      loadSchedulerContent({
        skills: [testSkill("mystery_k_u1_thing")],
        units: [{ unit_id: "k_u1", grade: "K", skill_ids: ["mystery_k_u1_thing"] }],
        items: [{ item_id: "mystery_k_u1_thing_x", skill_id: "mystery_k_u1_thing", text: "x" }]
      })
    ).toThrow(/kind/);
  });

  it("excludes deprecated items from itemsById and itemsBySkill (never schedulable)", () => {
    const injected = loadSchedulerContent({
      skills: [testSkill("phonics_k_u1_short_a")],
      units: [{ unit_id: "k_u1", grade: "K", skill_ids: ["phonics_k_u1_short_a"] }],
      items: [
        { item_id: "phonics_k_u1_short_a_cat", skill_id: "phonics_k_u1_short_a", text: "mat", deprecated: true },
        { item_id: "phonics_k_u1_short_a_mat", skill_id: "phonics_k_u1_short_a", text: "mat" }
      ]
    });

    // Deprecated item is not resolvable and never reaches a plan.
    expect(injected.itemsById["phonics_k_u1_short_a_cat"]).toBeUndefined();
    expect(injected.itemsBySkill["phonics_k_u1_short_a"]?.map((i) => i.item_id)).toEqual([
      "phonics_k_u1_short_a_mat"
    ]);
  });
});
