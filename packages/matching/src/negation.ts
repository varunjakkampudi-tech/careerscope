/**
 * Clause-scoped negation for keyword mentions in posting text.
 *
 * A negated mention states the opposite of what the keyword alone says:
 * "No React required" is not React demand, "not a fintech company" is not
 * a finance employer. Extractors that matched the bare keyword laundered
 * the negation into positive evidence (similarity shared terms, industry
 * classification). The negation binds to its own clause only, so a
 * contrast clause ("not a fintech, we are a healthcare company") keeps
 * its affirmed mention, and a later unnegated mention still counts.
 */

const NEGATION_WORDS = new Set([
  'no',
  'not',
  'never',
  'none',
  'neither',
  'nor',
  'without',
  'cannot',
  "can't",
  'cant',
  "couldn't",
  'couldnt',
  "don't",
  'dont',
  "didn't",
  'didnt',
  "doesn't",
  'doesnt',
  "won't",
  'wont',
  "wouldn't",
  'wouldnt',
  "isn't",
  'isnt',
  "aren't",
  'arent',
  "wasn't",
  'wasnt',
  "weren't",
  'werent',
]);

/** "not only …" and "no doubt …" affirm what follows; they do not negate it. */
const AFFIRMING_PAIRS = new Set(['not only', 'not just', 'not merely', 'no doubt', 'no question']);

const wordsOf = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .match(/[\p{L}']+/gu) ?? [];

/**
 * Whether the mention at [start, end) in `text` is negated in its own
 * clause: a negation word within the four words before it ("no React",
 * "we do not use TypeScript", "not a fintech"), stopping at a contrast
 * conjunction so "no React and Python is essential" keeps Python while
 * "no React or Angular" negates both, or an explicit not-required form
 * right after it ("React is not required", "React: not needed").
 */
export function mentionIsNegated(text: string, start: number, end: number): boolean {
  // "non-fintech" / "non-react": the prefix is attached to the mention.
  if (/non[- ]$/i.test(text.slice(Math.max(0, start - 4), start))) return true;
  let clauseStart = Math.max(
    ...['.', '!', '?', ';', ',', '\n'].map((mark) => text.lastIndexOf(mark, start - 1) + 1),
  );
  // A colon starts a new clause ("Not a bank: a payments platform"), except
  // when the label before it is itself the negation ("Not required: React").
  const colon = text.lastIndexOf(':', start - 1);
  if (
    colon >= clauseStart &&
    !/\b(?:not|no|never)\b[^:]{0,30}\b(?:required|needed|necessary|mandatory)\s*$/i.test(
      text.slice(clauseStart, colon),
    )
  ) {
    clauseStart = colon + 1;
  }
  const before = wordsOf(text.slice(clauseStart, start)).slice(-4);
  for (let index = before.length - 1; index >= 0; index -= 1) {
    const word = before[index]!;
    if (word === 'and' || word === 'but' || word === 'however' || word === 'yet') break;
    if (!NEGATION_WORDS.has(word)) continue;
    if (AFFIRMING_PAIRS.has(`${word} ${before[index + 1] ?? ''}`)) continue;
    return true;
  }
  const after = wordsOf(text.slice(end, end + 48))
    .slice(0, 5)
    .join(' ');
  return (
    /^(?:experience |knowledge )?(?:is |are |was |were )?(?:not|never) (?:required|needed|necessary|mandatory|used|a requirement)\b/.test(
      after,
    ) || /^(?:is |are )?(?:none|missing|absent)\b/.test(after)
  );
}
