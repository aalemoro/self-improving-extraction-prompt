/** Scoring: an answer passes when both figures are within 0.5% of the XBRL value. */
export const TOLERANCE = 0.005;

export interface Extraction { revenue: number; net_income: number }
export interface Truth { revenue: number; netIncome: number }
export interface Verdict { revenue: boolean; netIncome: boolean; pass: boolean }

export const within = (got: number, truth: number): boolean =>
  Number.isFinite(got) && Math.abs(got - truth) <= TOLERANCE * Math.abs(truth);

export function judge(got: Extraction | null, truth: Truth): Verdict {
  const revenue = !!got && within(got.revenue, truth.revenue);
  const netIncome = !!got && within(got.net_income, truth.netIncome);
  return { revenue, netIncome, pass: revenue && netIncome };
}

/** Names the kind of mistake, which is what the editor of the prompt needs to know. */
export function diagnose(got: number | undefined, truth: number): string {
  if (got === undefined || !Number.isFinite(got)) return "no number";
  if (within(got, truth)) return "correct";
  for (const [factor, words] of [[1e3, "1,000 times"], [1e6, "1,000,000 times"], [1e9, "1,000,000,000 times"]] as const) {
    if (within(got * factor, truth)) return `${words} too small (unit not applied)`;
    if (within(got / factor, truth)) return `${words} too large`;
  }
  if (within(-got, truth)) return "wrong sign";
  return "a different figure";
}

/** Did the model read the right digits, whatever unit it gave them in? */
export function rightUpToUnit(got: Extraction | null, truth: Truth): boolean {
  const read = (value: number, target: number) => [1, 1e3, 1e6, 1e9].some((unit) => within(value * unit, target));
  return !!got && read(got.revenue, truth.revenue) && read(got.net_income, truth.netIncome);
}
