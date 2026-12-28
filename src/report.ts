/** Turns results/experiment.json into results/table.md and the figure: npm run report */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Answer, Experiment } from "./loop.ts";
import type { Reference } from "./reference.ts";
import { rightUpToUnit, type Truth } from "./score.ts";

const count = (answers: Answer[], test: (a: Answer) => boolean) => answers.filter(test).length;
const share = (part: number, whole: number) => `${part}/${whole} (${Math.round((100 * part) / whole)}%)`;

export function trainTable(e: Experiment): string {
  const n = e.train.length;
  const rows = e.rounds.map((r) =>
    `| ${r.round} | ${r.decision} | ${r.decision === "refused" ? "not scored" : share(r.passed, n)} | ${r.decision === "refused" ? "" : `${count(r.answers, (a) => a.verdict.revenue)}/${n}`} | ${r.decision === "refused" ? "" : `${count(r.answers, (a) => a.verdict.netIncome)}/${n}`} |`);
  return ["| Round | Edit | Both right | Revenue right | Net income right |", "| --- | --- | --- | --- | --- |", ...rows].join("\n");
}

export type Truths = Map<string, Truth>;

/** The first prompt, the last one and the sentence from outside the loop, on both halves. */
export function promptTable(e: Experiment, truths: Truths, reference?: Reference): string {
  const cell = (a: Answer[]) => `${share(count(a, (x) => x.verdict.pass), a.length)} | ${count(a, (x) => rightUpToUnit(x.got, truths.get(x.id)!))}/${a.length}`;
  const kept = e.rounds.filter((r) => r.decision === "baseline" || r.decision === "kept").at(-1)!;
  const rows: [string, Answer[], Answer[]][] = [["Baseline", e.rounds[0]!.answers, e.heldOutBaseline], ["After five rounds", kept.answers, e.heldOutFinal]];
  if (reference) rows.push(["One sentence from outside", reference.train, reference.heldOut]);
  return ["| Prompt | Training: both right | Training: unit ignored | Held out: both right | Held out: unit ignored |",
    "| --- | --- | --- | --- | --- |", ...rows.map(([name, train, held]) => `| ${name} | ${cell(train)} | ${cell(held)} |`)].join("\n");
}

/** Releases that only one of the two prompts got right, and the exact sign test on them. */
export function paired(e: Experiment): { gained: string[]; lost: string[]; p: number } {
  const before = new Map(e.heldOutBaseline.map((a) => [a.id, a.verdict.pass]));
  const gained = e.heldOutFinal.filter((a) => a.verdict.pass && !before.get(a.id)).map((a) => a.id);
  const lost = e.heldOutFinal.filter((a) => !a.verdict.pass && before.get(a.id)).map((a) => a.id);
  const n = gained.length + lost.length;
  let tail = 0;
  for (let k = 0, c = 1; k <= Math.min(gained.length, lost.length); k++) {
    tail += c;
    c = (c * (n - k)) / (k + 1);
  }
  return { gained, lost, p: Math.min(1, (2 * tail) / 2 ** n) };
}

export function figure(e: Experiment, reference?: Reference): string {
  const W = 1000, H = 520, left = 70, top = 120, plot = 300, bottom = top + plot;
  const n = e.train.length, m = e.heldOut.length;
  const x = (round: number) => left + 40 + round * 104;
  const y = (rate: number) => bottom - rate * plot;
  let held = 0;
  const path: string[] = [];
  const marks = e.rounds.map((r) => {
    const rate = r.passed / n;
    const kept = r.decision === "baseline" || r.decision === "kept";
    if (kept) held = rate;
    path.push(`${path.length ? "L" : "M"}${x(r.round)} ${y(held)}`);
    const label = r.decision === "refused" ? "refused" : `${r.passed}/${n}`;
    const at = r.decision === "refused" ? y(held) : y(rate);
    return `<circle cx="${x(r.round)}" cy="${at}" r="6" fill="${kept ? "#0072B2" : "#ffffff"}" stroke="${kept ? "#0072B2" : "#8a96a3"}" stroke-width="2"/>`
      + `<text x="${x(r.round)}" y="${kept || at > bottom - 40 ? Math.min(at, y(held)) - 14 : at + 24}" text-anchor="middle" fill="${kept ? "#0072B2" : "#5c6875"}" font-weight="${kept ? 700 : 400}">${label}</text>`
      + `<text x="${x(r.round)}" y="${bottom + 24}" text-anchor="middle" fill="#5c6875">${r.round === 0 ? "baseline" : `round ${r.round}`}</text>`;
  });
  const groups: [string, Answer[], string][] = [["baseline", e.heldOutBaseline, "#8a96a3"], ["5 rounds", e.heldOutFinal, "#0072B2"]];
  if (reference) groups.push(["outside", reference.heldOut, "#D55E00"]);
  const bars = groups.map(([name, a, colour], i) => {
    const passed = count(a, (v) => v.verdict.pass);
    const bx = 750 + i * 76;
    return `<rect x="${bx}" y="${y(passed / m)}" width="54" height="${(passed / m) * plot}" fill="${colour}"/>`
      + `<text x="${bx + 27}" y="${y(passed / m) - 10}" text-anchor="middle" font-weight="700" fill="${colour === "#8a96a3" ? "#5c6875" : colour}">${passed}/${m}</text>`
      + `<text x="${bx + 27}" y="${bottom + 24}" text-anchor="middle" fill="#5c6875">${name}</text>`;
  });
  const kept = e.rounds.filter((r) => r.decision === "kept").length;
  const title = kept ? `The model kept ${kept} of its ${e.rounds.length - 1} edits` : `None of the model's ${e.rounds.length - 1} edits helped it read earnings releases`;
  const grid = [0, 0.25, 0.5, 0.75, 1].map((r) =>
    `<line x1="${left}" x2="${W - 40}" y1="${y(r)}" y2="${y(r)}" stroke="${r ? "#e3e7ec" : "#b8c0c9"}"/><text x="${left - 10}" y="${y(r) + 5}" text-anchor="end" fill="#5c6875">${r * 100}%</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="'Segoe UI', 'Helvetica Neue', 'DejaVu Sans', sans-serif" font-size="14">
<rect width="${W}" height="${H}" fill="#ffffff"/>
<text x="${left - 40}" y="40" font-size="21" font-weight="700" fill="#1d2733">${title}</text>
<text x="${left - 40}" y="64" fill="#5c6875">Releases with revenue and net income both within 0.5% of XBRL. Model: ${e.model}.${reference ? " Outside: one sentence written by Claude." : ""}</text>
<text x="${left}" y="98" font-weight="700" fill="#1d2733">Training half, round by round (hollow: edit not kept)</text>
<text x="742" y="98" font-weight="700" fill="#1d2733">Held-out half</text>
${grid.join("\n")}
<line x1="708" x2="708" y1="${top - 34}" y2="${bottom + 30}" stroke="#ffffff" stroke-width="22"/>
<path d="${path.join(" ")}" fill="none" stroke="#0072B2" stroke-width="2.5"/>
${marks.join("\n")}
${bars.join("\n")}
<text x="${left - 40}" y="${H - 22}" font-size="12.5" fill="#5c6875">Source: SEC EDGAR, 8-K Exhibit 99.1 and XBRL company facts. ${n} training and ${m} held-out releases, temperature 0.</text>
</svg>
`;
}

export function document(e: Experiment, truths: Truths, reference?: Reference): string {
  const { gained, lost, p } = paired(e);
  const edits = e.rounds.slice(1).map((r) =>
    `${r.round}. **${r.decision}** (${r.reason}): "${r.edit!.sentence}"${r.edit!.replaces && r.decision !== "refused" ? ` In place of: "${r.edit!.replaces}"` : ""}`);
  return `# Results

Model \`${e.model}\` (${e.provider}), ${e.date}, at most ${e.characters.toLocaleString("en-US")} characters of each release.

## Training half

${trainTable(e)}

## Prompts compared

${promptTable(e, truths, reference)}

"Unit ignored" counts an answer such as 115844 for $115,844 million as right.${reference ? ` The sentence from outside the loop, written by Claude: "${reference.sentence}"` : ""}

On the held-out half, right only with the final prompt: ${gained.join(", ") || "none"}; right only with the baseline: ${lost.join(", ") || "none"}.
${gained.length + lost.length ? `Exact sign test on those ${gained.length + lost.length}: p = ${p.toFixed(3)}.` : "The two prompts gave the same results, so there is nothing to test."}

## The edits

${edits.join("\n")}

## The final prompt

\`\`\`text
${e.final}
\`\`\`
`;
}

if (process.argv[1] === import.meta.filename) {
  const read = <T>(path: string) => JSON.parse(readFileSync(path, "utf8")) as T;
  const experiment = read<Experiment>("results/experiment.json");
  const reference = existsSync("results/reference.json") ? read<Reference>("results/reference.json") : undefined;
  const truths: Truths = new Map(read<({ id: string } & Truth)[]>("results/sample.json").map((r) => [r.id, r]));
  mkdirSync("figures", { recursive: true });
  writeFileSync("results/table.md", document(experiment, truths, reference));
  writeFileSync("figures/pass_rates.svg", figure(experiment, reference));
  console.log(`${trainTable(experiment)}\n\n${promptTable(experiment, truths, reference)}`);
}
