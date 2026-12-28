/**
 * One question, one JSON answer that follows a schema.
 *
 * anthropic: needs ANTHROPIC_API_KEY. Claude Haiku 4.5 is the default because later
 *            Claude models refuse a request that sets the temperature to 0.
 * ollama:    an open model on this machine, no key, temperature 0, fixed seed.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { Agent, fetch } from "undici";

export type Provider = "anthropic" | "ollama";
export type Ask = (system: string, user: string, schema: object) => Promise<unknown>;

export const DEFAULT_MODEL: Record<Provider, string> = { anthropic: "claude-haiku-4-5", ollama: "qwen2.5:7b" };
const ACCEPTS_TEMPERATURE = ["claude-haiku-4-5", "claude-sonnet-4-5", "claude-sonnet-4-6"];
// Node's own fetch gives up after five minutes without an answer; a CPU can need longer.
const patient = new Agent({ headersTimeout: 1_800_000, bodyTimeout: 1_800_000 });

export function requestBody(provider: Provider, model: string, system: string, user: string, schema: object): object {
  if (provider === "ollama") {
    return {
      model, stream: false, format: schema,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      options: { temperature: 0, seed: 1, num_ctx: 8192, num_predict: 500 },
    };
  }
  return {
    model, max_tokens: 500, system,
    messages: [{ role: "user", content: user }],
    output_config: { format: { type: "json_schema", schema } },
    ...(ACCEPTS_TEMPERATURE.some((name) => model.startsWith(name)) ? { temperature: 0 } : {}),
  };
}

async function post(url: string, headers: Record<string, string>, body: object): Promise<any> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      dispatcher: patient,
    });
    if (response.ok) return response.json();
    const problem = `HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`;
    if (attempt === 6 || ![408, 409, 429, 500, 502, 503, 504, 529].includes(response.status)) throw new Error(problem);
    await sleep(1000 * 2 ** attempt);
  }
}

export function client(provider: Provider, model: string): Ask {
  if (provider === "ollama") {
    const host = process.env.OLLAMA_HOST ?? "http://127.0.0.1:11434";
    return async (system, user, schema) =>
      JSON.parse((await post(`${host}/api/chat`, {}, requestBody(provider, model, system, user, schema))).message.content);
  }
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("Set ANTHROPIC_API_KEY, or use --provider ollama for a local model.");
  return async (system, user, schema) => {
    const answer = await post("https://api.anthropic.com/v1/messages",
      { "x-api-key": key, "anthropic-version": "2023-06-01" }, requestBody(provider, model, system, user, schema));
    return JSON.parse(answer.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join(""));
  };
}
