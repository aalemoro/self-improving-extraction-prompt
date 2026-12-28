/**
 * A press release can run to 60,000 characters, too much for a small model on a
 * laptop. The excerpt keeps the opening and the start of the income statement.
 */
const STATEMENT = /statements? of (consolidated )?(operations|income|earnings|(comprehensive )?(income|loss))|income statements?/gi;

export function excerpt(text: string, budget: number): string {
  if (text.length <= budget) return text;
  const head = Math.floor(budget * 0.4);
  const room = budget - head;
  let best = -1;
  let score = 0;
  for (const match of text.matchAll(STATEMENT)) {
    if (match.index < head) continue;
    // The real statement is dense with figures and says "net income" or "net loss".
    const window = text.slice(match.index, match.index + room);
    const digits = window.replace(/\D/g, "").length;
    const points = digits * (/net (income|earnings|loss|\(loss\))/i.test(window) ? 2 : 1);
    if (points > score * 1.15) [best, score] = [match.index, points];
  }
  if (best < 0) return text.slice(0, budget);
  const start = Math.max(head, best - 100);
  return `${text.slice(0, head)}\n[...]\n${text.slice(start, start + room)}`;
}
