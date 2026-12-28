export const BASELINE = `You read an earnings press release. Extract the company's total revenue and net income for the most recent quarter. Answer with JSON: {"revenue": number, "net_income": number}.`;

export const EXTRACTION_SCHEMA = {
  type: "object",
  properties: { revenue: { type: "number" }, net_income: { type: "number" } },
  required: ["revenue", "net_income"],
  additionalProperties: false,
};

export const EDITOR = `You improve the instructions given to a model that extracts figures from earnings press releases. The model must return revenue and net income in US dollars, as plain numbers, for the quarter the release reports. Net income is the amount attributable to the company's shareholders under GAAP.

You see the current instructions, the mistakes they led to, and edits that were tried and dropped. Propose ONE edit that would prevent the most mistakes.

Rules:
- "sentence" is one instruction, at most 60 words, that works for any company. Do not name a company and do not include a figure from the examples.
- "replaces" is a sentence copied exactly from the current instructions that yours should take the place of. Use an empty string to add yours at the end.
- Do not repeat a dropped edit.`;

export const EDIT_SCHEMA = {
  type: "object",
  properties: { diagnosis: { type: "string" }, replaces: { type: "string" }, sentence: { type: "string" } },
  required: ["diagnosis", "replaces", "sentence"],
  additionalProperties: false,
};

export interface Edit { diagnosis: string; replaces: string; sentence: string }

export function applyEdit(prompt: string, edit: Edit): string {
  const sentence = edit.sentence.trim();
  const target = edit.replaces.trim();
  return target && prompt.includes(target) ? prompt.replace(target, () => sentence) : `${prompt}\n${sentence}`;
}

/** An edit may teach a rule. It may not carry an answer or a name into the prompt. */
export function leaks(edit: Edit, releases: { firm: string; ticker: string; revenue: number; netIncome: number }[]): string | undefined {
  const numbers = new Set((edit.sentence.match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/\D/g, "").replace(/0+$/, "")));
  for (const release of releases) {
    const name = release.firm.split(/[\s,]+/)[0]!.toLowerCase();
    if (name.length > 3 && new RegExp(`\\b${name.replace(/[^a-z]/g, "")}\\b`, "i").test(edit.sentence)) return `names ${release.firm}`;
    for (const value of [release.revenue, release.netIncome]) {
      const digits = String(Math.abs(value)).replace(/0+$/, "");
      if (digits.length >= 3 && [...numbers].some((n) => n.length >= 3 && digits.startsWith(n))) return `quotes a figure of ${release.firm}`;
    }
  }
  return undefined;
}
