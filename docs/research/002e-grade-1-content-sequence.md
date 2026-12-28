# Grade 1 Content Sequence Rationale

Date: 2026-06-16

## Purpose

This note records the source constraint for `rw-1gz.8.4`: grade-1 content must be systematic, cumulative, and classroom-sequence-aligned. Numeric manifest counts are not enough; decodable words and fluency sentences must only use graphemes already taught by the local scope sequence, except for tagged heart words.

## Sources

- IES/WWC, *Foundational Skills to Support Reading for Understanding in Kindergarten Through 3rd Grade*.
- UFLI Foundations public scope and sequence.

## Applied Constraint

The first grade-1 unit is a bridge/review unit, not an advanced phonics jump. It introduces the remaining alphabet consonants before short-vowel review:

1. Alphabet/consonant review for the missing consonants after K U1-2.
2. Short-i review.
3. Short-e/u review.
4. Grade-1 heart words.
5. Connected fluency text composed only of cumulative decodables plus tagged heart words.

`content/decodability-map.json` is the machine-readable record of graphemes introduced by each scope skill. `pnpm content:validate` now rejects decodable and fluency items that use graphemes before the scope has introduced them.

## Letter Teams and Blends (added 2026-12-28)

Utah's grade 1 standards (`UTAH-ELA-2023`) name the digraphs sh, ch, wh, th, and ng (1.R.3f) and words with
4–5 phonemes (1.R.3d). Two units now follow the bridge unit:

- **1_u2, letter teams:** ck, double letters, sh, ch, th, wh, ng, and sentences.
- **1_u3, blends:** s, l, and r blends, end blends, nk, five-sound words, and sentences.

Utah does not name ck, double letters, or nk. They are here because common words such as "duck", "will", and
"think" need them. The order is a local choice, because Utah sets none. The taught list (Spec 008) decides
what a child sees, so school order wins.

No word or sentence in 1_u2 has a blend. `api/src/scheduler/content.test.ts` checks this.

Not covered yet: qu, silent e, vowel teams, vowel + r, soft c and g, endings, compound words, and other
two-syllable words.

## Non-Goals

- This does not copy proprietary lesson text or word lists.
- This does not complete audio coverage; audio remains owned by `rw-1gz.8.2`.
