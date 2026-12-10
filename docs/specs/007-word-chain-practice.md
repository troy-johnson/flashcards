# Word-Chain Practice and Second Tries

**Status:** draft, owner direction given 2026-12-10
**Builds on:** [Spec 001](001-literacy-app-v1-design.md) sections 5.1, 5.2 and 6; [Spec 003](003-audio-assets-playback.md); [Spec 006](006-caregiver-ready-phonemic-awareness.md)

## Problem

The only phonemic-awareness card asked the adult to say /a/ and /t/. It showed no letters and gave the
child nothing to do. The owner often skipped it. A skipped new card was due again at once, so it came
back every session. "Try again" saved a miss and moved on, with no second try.

## Behavior

### Word chain

- The child slides under real letters and reads the word. Then one letter changes.
- "Show how" lights each letter and shows the adult the exact stretched words to say.
- A chain saves one result. It is `correct` when at most one word needed "Show how", otherwise `incorrect`.
- A session has at most one chain. The next chain in a skill stays locked until the one before it reaches level 2.
- `pa_k_u1_blend_at` is deprecated. Saved sessions that contain it still render.
- `content:validate` requires a one-letter change per step, a nonblank `say`, and one known sound per letter.

### Second try

- The first "Try again" saves nothing. It plays the word or sentence and keeps the card.
- The next answer, "Correct" or "Not yet", is the one saved (Spec 001 section 5.2).

### Skip

- A skip changes neither level nor streak. The card rests for at least 3 days.
- Skips do not count in the first-grade review check.
- This replaces the 1-day skip interval in Spec 001 section 6.

### Recorded letter sounds

- The owner allows the unreviewed recordings for their own family only (2026-12-10).
- This is an exception to the learner gate in Spec 003. The gate stays in force for every other account.
- The API adds `letter_sounds` only for the account in `DIAG_GUARDIAN_EMAIL`. It does not store them in the plan.
- The public audio manifest does not change.
- The clips are short single sounds. They do not model stretched blending, so the adult still says the word.

## Not in this change

Letter cards, the four-part session order, and prerequisite gating.

## Open checks

- Play the letter sounds on a real iPhone or iPad, including "Show how".
- SLP review of the chain wording before the educator wave (Spec 006 gate).
