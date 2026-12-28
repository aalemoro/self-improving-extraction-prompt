/** A small SEC EDGAR client: identified, rate limited and cached on disk. */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const CACHE = join(import.meta.dirname, "..", "data", "cache");
const MIN_INTERVAL_MS = 200; // five requests a second, half the SEC's limit
let lastRequest = 0;

function userAgent(): string {
  const value = process.env.SEC_USER_AGENT?.trim() ?? "";
  if (!value.includes("@")) {
    throw new Error('Set SEC_USER_AGENT to your name and email, for example "Jane Doe jane@example.com".');
  }
  return value;
}

export async function fetchText(url: string): Promise<string> {
  const path = join(CACHE, createHash("sha256").update(url).digest("hex").slice(0, 24));
  if (existsSync(path)) return readFileSync(path, "utf8");
  for (let attempt = 1; ; attempt++) {
    await sleep(Math.max(0, lastRequest + MIN_INTERVAL_MS - Date.now()));
    lastRequest = Date.now();
    const response = await fetch(url, { headers: { "User-Agent": userAgent() } });
    if (response.ok) {
      const body = await response.text();
      mkdirSync(CACHE, { recursive: true });
      writeFileSync(path, body);
      return body;
    }
    if (attempt === 5 || ![403, 429, 500, 502, 503, 504].includes(response.status)) {
      throw new Error(`${response.status} from ${url}`);
    }
    await sleep(3000 * attempt);
  }
}

export const fetchJson = async <T>(url: string): Promise<T> => JSON.parse(await fetchText(url)) as T;
