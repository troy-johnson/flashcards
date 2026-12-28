# Taught-Word Review

**Status:** draft, owner direction given 2026-12-28
**Builds on:** [Spec 001](001-literacy-app-v1-design.md) sections 5 and 6; [Spec 002](002-readers-way-phase-a-micro-pilot.md); [Spec 007](007-word-chain-practice.md)

## Problem

School and printed lessons teach. The app should review what they taught, but it did not know what that was.
It moved through its own list, so a round could be mostly words the child had never been taught. Four
correct short-e words removed every short-u word for a first grader. A child could repeat a word the app
had just said and move up a level. A double tap on "Try again" saved "Correct" on a phone.

## Behavior

### Taught list

- `student.prefs_json.taught_item_ids` lists the cards a child may see. Nothing else reaches a round.
- With no list, all content is allowed, as before. An empty or unreadable list allows nothing.
- `pnpm taught-words <student-id> "mat sat the"` prints the matching cards, the words with no card, and the
  SQL to run. A sentence is included only when every word in it is taught. Word chains are not included.

### Round

- A round has at most 10 cards. Due misses come first, then other due cards, then at most 5 new cards.
- Only the first round of a day has new cards. The device sends its local midnight as `day_start`. Without a
  usable value, the server uses the last 12 hours.
- No skill is removed, and there is no end state. This replaces the first-grade fast advance in Spec 002
  and the 60/25/15 mix in Spec 001 section 6.
- When nothing is due, the app says "All caught up" and stores no session.

### Answers

- "Try again" or "Hear" makes the answer helped. A helped "Correct" holds the level and does not count as
  correct on the progress page. If the audio fails, "Hear" does not count as help.
- A missed or helped card is due after 12 hours. Levels 1 to 4 are due after 12, 36, 84, and 156 hours. Each
  gap is 12 hours short of whole days, so an earlier session on the due evening still finds the card.
- A skipped card rests at least 60 hours. This replaces the 3-day rest in Spec 007.
- A session keeps one answer per card. A repeated save returns the first answer unchanged.
- Helped cards are recorded in `practice_session.plan_json` under `assisted`. A new column would break saves
  between a merge, which deploys production, and the manual production migration.

### Continue on any device

- Start returns today's unfinished round with `answered_item_ids`, and the app opens the next unanswered card.
- A round with a card that has left the taught list is not reopened.

### Screen

- The answer buttons stay in one row and do not move. Taps within 400 ms of a button change are ignored.
- The card count and save errors are always on screen. An expired sign-in shows a sign-in link.
- A card fills the screen, with the answers at the bottom. On a phone held sideways, the answers sit beside the word.
- Every answer has an icon and a label. A heart marks the irregular part of a heart word.
- Home starts practice in one tap for each child, and the start screen names the child.
- The empty student settings page is removed. This replaces the `/guardian/:studentId/settings` route in Spec 001.

## Not in this change

A screen for editing the taught list, new content, and separate skip reporting.

## Open checks

- Speech and double taps on the family's real iPhone or iPad.
