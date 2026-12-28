import assert from "node:assert/strict";
import test from "node:test";
import { matchTaughtWords, taughtWordsSql } from "./taught-words.ts";

const items = [
  { item_id: "phonics_k_mat", skill_id: "phonics_k", text: "mat" },
  { item_id: "phonics_k_old", skill_id: "phonics_k", text: "sat", deprecated: true },
  { item_id: "phonics_1_mat", skill_id: "phonics_1", text: "mat" },
  { item_id: "heart_k_the", skill_id: "heart_k", text: "the" },
  { item_id: "phonics_k_sam", skill_id: "phonics_k", text: "Sam" },
  { item_id: "phonics_k_sat", skill_id: "phonics_k", text: "sat" },
  { item_id: "fluency_k_sam_sat", skill_id: "fluency_k", text: "Sam sat." },
  { item_id: "fluency_k_sam_ran", skill_id: "fluency_k", text: "Sam ran." },
  { item_id: "pa_k_chain", skill_id: "pa_k", text: "Build words: mat, sat.", chain: [] }
];

test("matches each word once, ignoring case and punctuation, and reports words with no card", () => {
  const result = matchTaughtWords("Mat, the\nSAM sat mat zebra", items);
  assert.deepEqual(result.words, ["mat", "the", "sam", "sat", "zebra"]);
  assert.deepEqual(result.missing, ["zebra"]);
  assert.deepEqual(result.items.map((i) => i.item_id), ["phonics_k_mat", "heart_k_the", "phonics_k_sam", "phonics_k_sat", "fluency_k_sam_sat"]);
});

test("adds a sentence only when every word in it is taught, and never adds a word chain", () => {
  const ids = matchTaughtWords("mat sam", items).items.map((i) => i.item_id);
  assert.deepEqual(ids, ["phonics_k_mat", "phonics_k_sam"]);
});

test("writes SQL that changes only the taught list of one student", () => {
  assert.equal(
    taughtWordsSql("01ABC", ["phonics_k_mat", "heart_k_the"]),
    `UPDATE student SET prefs_json = json_set(prefs_json, '$.taught_item_ids', json('["phonics_k_mat","heart_k_the"]')) WHERE id = '01ABC';`
  );
  assert.throws(() => taughtWordsSql("x' OR '1'='1", []), /student id/);
});
