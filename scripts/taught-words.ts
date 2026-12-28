/**
 * Turns the words a child has been taught into that child's practice list (spec 008).
 *
 *   pnpm taught-words <student-id> "mat sat the ..."
 *
 * Prints the matching cards, the words that have no card, and one SQL statement.
 * It changes nothing: review the output, then run the SQL against the right database.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

type Item = { item_id: string; skill_id: string; text?: string; deprecated?: boolean };

const wordsIn = (text: string): string[] => text.toLowerCase().match(/[a-z]+(?:['’][a-z]+)*/g) ?? [];

export function matchTaughtWords(input: string, items: Item[]) {
  const words = [...new Set(wordsIn(input))];
  const active = items.filter((item) => !item.deprecated && item.text);
  const cards = words.flatMap((word) => {
    const card = active.find((item) => /^(phonics|heart)_/.test(item.skill_id) && item.text!.toLowerCase() === word);
    return card ? [{ word, card }] : [];
  });
  const matched = new Set(cards.map(({ word }) => word));
  const sentences = active.filter(
    (item) => item.skill_id.startsWith("fluency_") && wordsIn(item.text!).every((word) => words.includes(word))
  );
  return {
    words,
    items: [...cards.map(({ card }) => card), ...sentences],
    missing: words.filter((word) => !matched.has(word))
  };
}

export function taughtWordsSql(studentId: string, itemIds: string[]): string {
  if (!/^\w+$/.test(studentId)) throw new Error("The student id may hold only letters, digits, and underscores.");
  return `UPDATE student SET prefs_json = json_set(prefs_json, '$.taught_item_ids', json('${JSON.stringify(itemIds)}')) WHERE id = '${studentId}';`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [studentId, ...words] = process.argv.slice(2);
  if (!studentId || words.length === 0) {
    console.error('Usage: pnpm taught-words <student-id> "mat sat the ..."');
    process.exit(1);
  }
  const items = JSON.parse(readFileSync(new URL("../content/items/seed.json", import.meta.url), "utf8")) as Item[];
  const result = matchTaughtWords(words.join(" "), items);
  console.log(`Cards (${result.items.length}): ${result.items.map((item) => item.text).join(" | ")}`);
  console.log(`No card for (${result.missing.length}): ${result.missing.join(", ") || "none"}`);
  console.log(`\n${taughtWordsSql(studentId, result.items.map((item) => item.item_id))}`);
}
