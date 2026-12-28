/**
 * A yardstick for the loop: npm run reference -- --provider anthropic
 *
 * The baseline plus one sentence from outside the loop, scored on both halves. Claude,
 * a much larger model, wrote it after the first run, and the loop never sees it. It
 * answers one question: could a single edit have fixed the prompt?
 */
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { Release } from "./dataset.ts";
import { client, DEFAULT_MODEL, type Provider } from "./llm.ts";
import { evaluate, remember, type Answer } from "./loop.ts";
import { BASELINE } from "./prompts.ts";
import { split } from "./split.ts";

export const SENTENCE = "Write both figures out in full in dollars: if the statement is in millions, multiply the printed number by 1,000,000, and if it is in thousands, multiply it by 1,000.";

export interface Reference { model: string; sentence: string; train: Answer[]; heldOut: Answer[] }

if (process.argv[1] === import.meta.filename) {
  const { values } = parseArgs({
    options: { provider: { type: "string", default: "anthropic" }, model: { type: "string" }, characters: { type: "string" } },
  });
  const provider = values.provider as Provider;
  const model = values.model || DEFAULT_MODEL[provider];
  const characters = Number(values.characters || (provider === "ollama" ? 6000 : 60000));
  const { train, heldOut } = split(JSON.parse(readFileSync("data/releases.json", "utf8")) as Release[]);
  const ask = remember(client(provider, model), `data/answers-${model.replace(/[^\w.]+/g, "-")}-${characters}.jsonl`);
  const prompt = `${BASELINE}\n${SENTENCE}`;
  const result: Reference = {
    model, sentence: SENTENCE,
    train: await evaluate(ask, prompt, train, characters),
    heldOut: await evaluate(ask, prompt, heldOut, characters),
  };
  writeFileSync("results/reference.json", `${JSON.stringify(result, null, 1)}\n`);
  const passed = (answers: Answer[]) => `${answers.filter((a) => a.verdict.pass).length}/${answers.length}`;
  console.log(`one sentence from outside: ${passed(result.train)} on the training half, ${passed(result.heldOut)} held out`);
}
