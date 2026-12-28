/**
 * The experiment: npm run loop -- --provider anthropic
 *
 * Score the baseline on the training half. Then, five times: show the model its
 * failures, take one edit, score the edited prompt, and keep it only if the training
 * score does not fall. The held-out half is scored twice, with the first prompt and
 * with the last one, and its results are never shown to the model.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import type { Release } from "./dataset.ts";
import { excerpt } from "./excerpt.ts";
import { client, DEFAULT_MODEL, type Ask, type Provider } from "./llm.ts";
import { applyEdit, BASELINE, EDIT_SCHEMA, EDITOR, EXTRACTION_SCHEMA, leaks, type Edit } from "./prompts.ts";
import { diagnose, judge, type Extraction, type Verdict } from "./score.ts";
import { split } from "./split.ts";

export interface Answer { id: string; got: Extraction | null; verdict: Verdict }
export interface Round {
  round: number;
  edit: Edit | null;
  decision: "baseline" | "kept" | "dropped" | "refused";
  reason?: string;
  passed: number;
  prompt: string;
  answers: Answer[];
}
export interface Experiment {
  provider: string; model: string; characters: number; date: string;
  train: string[]; heldOut: string[];
  rounds: Round[];
  final: string;
  heldOutBaseline: Answer[]; heldOutFinal: Answer[];
}

const passes = (answers: Answer[]) => answers.filter((a) => a.verdict.pass).length;

export async function evaluate(ask: Ask, prompt: string, releases: Release[], characters: number): Promise<Answer[]> {
  const answers: Answer[] = [];
  for (const release of releases) {
    let got: Extraction | null = null;
    try {
      got = await ask(prompt, `Press release of ${release.firm}, filed ${release.filed}:\n\n${excerpt(release.text, characters)}`, EXTRACTION_SCHEMA) as Extraction;
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error; // an answer that is not JSON is a wrong answer
    }
    answers.push({ id: release.id, got, verdict: judge(got, release) });
  }
  return answers;
}

export function describeFailures(answers: Answer[], releases: Release[], limit = 8): string {
  const byId = new Map(releases.map((r) => [r.id, r]));
  return answers.filter((a) => !a.verdict.pass).slice(0, limit).map((a) => {
    const truth = byId.get(a.id)!;
    return [`- ${truth.firm}`,
      `  revenue: answered ${a.got?.revenue ?? "nothing"}, correct ${truth.revenue} (${diagnose(a.got?.revenue, truth.revenue)})`,
      `  net income: answered ${a.got?.net_income ?? "nothing"}, correct ${truth.netIncome} (${diagnose(a.got?.net_income, truth.netIncome)})`].join("\n");
  }).join("\n");
}

export async function improve(ask: Ask, train: Release[], characters: number, rounds: number, log = console.log): Promise<Round[]> {
  const history: Round[] = [];
  let prompt = BASELINE;
  let current = await evaluate(ask, prompt, train, characters);
  history.push({ round: 0, edit: null, decision: "baseline", passed: passes(current), prompt, answers: current });
  log(`round 0: ${passes(current)}/${train.length} with the baseline`);
  for (let round = 1; round <= rounds; round++) {
    const dropped = history.filter((r) => r.decision === "dropped" || r.decision === "refused");
    const edit = await ask(EDITOR, [
      `Current instructions:\n${prompt}`,
      `Passed ${passes(current)} of ${train.length}. Mistakes:\n${describeFailures(current, train) || "none"}`,
      `Edits tried and dropped:\n${dropped.map((r) => `- ${r.edit!.sentence} (${r.reason})`).join("\n") || "none"}`,
    ].join("\n\n"), EDIT_SCHEMA) as Edit;
    const leak = leaks(edit, train);
    if (leak || !edit.sentence.trim()) {
      const reason = leak ?? "empty edit";
      history.push({ round, edit, decision: "refused", reason, passed: passes(current), prompt, answers: current });
      log(`round ${round}: refused, ${reason}`);
      continue;
    }
    const candidate = applyEdit(prompt, edit);
    const answers = await evaluate(ask, candidate, train, characters);
    const keep = passes(answers) >= passes(current);
    const reason = `${passes(answers)} passed, against ${passes(current)}`;
    history.push({ round, edit, decision: keep ? "kept" : "dropped", reason, passed: passes(answers), prompt: candidate, answers });
    log(`round ${round}: ${keep ? "kept" : "dropped"}, ${reason}: ${edit.sentence}`);
    if (keep) [prompt, current] = [candidate, answers];
  }
  return history;
}

/** Answers are stored as they come, so that a long run can be picked up again. */
export function remember(ask: Ask, path: string): Ask {
  const known = new Map<string, unknown>();
  if (existsSync(path)) {
    for (const line of readFileSync(path, "utf8").split("\n").filter(Boolean)) {
      const { key, answer } = JSON.parse(line);
      known.set(key, answer);
    }
  }
  return async (system, user, schema) => {
    const key = createHash("sha256").update(JSON.stringify([system, user, schema])).digest("hex");
    if (!known.has(key)) {
      const answer = await ask(system, user, schema);
      known.set(key, answer);
      appendFileSync(path, `${JSON.stringify({ key, answer })}\n`);
    }
    return known.get(key);
  };
}

if (process.argv[1] === import.meta.filename) {
  const { values } = parseArgs({
    options: {
      provider: { type: "string", default: "anthropic" }, model: { type: "string" },
      rounds: { type: "string", default: "5" }, characters: { type: "string" },
      limit: { type: "string" }, fresh: { type: "boolean", default: false },
    },
  });
  const provider = values.provider as Provider;
  if (!(provider in DEFAULT_MODEL)) throw new Error("--provider takes anthropic or ollama");
  const model = values.model || DEFAULT_MODEL[provider];
  const characters = Number(values.characters || (provider === "ollama" ? 6000 : 60000));
  const releases = JSON.parse(readFileSync("data/releases.json", "utf8")) as Release[];
  let { train, heldOut } = split(releases);
  if (values.limit) [train, heldOut] = [train.slice(0, Number(values.limit)), heldOut.slice(0, Number(values.limit))];

  const store = `data/answers-${model.replace(/[^\w.]+/g, "-")}-${characters}.jsonl`;
  if (values.fresh) rmSync(store, { force: true });
  const ask = remember(client(provider, model), store);
  const started = Date.now();
  const rounds = await improve(ask, train, characters, Number(values.rounds));
  const final = rounds.filter((r) => r.decision !== "dropped" && r.decision !== "refused").at(-1)!.prompt;
  const heldOutBaseline = await evaluate(ask, BASELINE, heldOut, characters);
  const heldOutFinal = final === BASELINE ? heldOutBaseline : await evaluate(ask, final, heldOut, characters);
  const experiment: Experiment = {
    provider, model, characters, date: new Date().toISOString().slice(0, 10),
    train: train.map((r) => r.id), heldOut: heldOut.map((r) => r.id), rounds, final, heldOutBaseline, heldOutFinal,
  };
  mkdirSync("results", { recursive: true });
  writeFileSync("results/experiment.json", `${JSON.stringify(experiment, null, 1)}\n`);
  console.log(`held out: ${passes(heldOutBaseline)}/${heldOut.length} with the baseline, ${passes(heldOutFinal)}/${heldOut.length} with the final prompt`);
  console.log(`${Math.round((Date.now() - started) / 1000)} s`);
}
