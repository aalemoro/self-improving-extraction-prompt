/**
 * Builds data/releases.json: 40 earnings press releases (8-K, Item 2.02, Exhibit
 * 99.1) with the revenue and net income that the same firm later filed in XBRL.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { load } from "cheerio";
import { fetchJson, fetchText } from "./edgar.ts";
import { SAMPLE_SIZE, TICKERS } from "./firms.ts";

export interface Release {
  id: string;
  ticker: string;
  firm: string;
  quarterEnd: string;
  filed: string;
  url: string;
  revenue: number;
  revenueTag: string;
  netIncome: number;
  text: string;
}

interface Fact { start?: string; end: string; val: number; form: string; filed: string }
interface CompanyFacts { facts: { "us-gaap": Record<string, { units: Record<string, Fact[]> }> } }
interface Submissions {
  name: string;
  filings: { recent: Record<"form" | "items" | "accessionNumber" | "filingDate" | "reportDate", string[]> };
}

const REVENUE_TAGS = ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax"];
const NET_INCOME_TAG = "NetIncomeLoss";
const DAY = 86_400_000;

const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY;

/** Three-month values filed in a 10-Q, by quarter end. The last filing wins. */
export function quarterly(facts: CompanyFacts, tag: string): Map<string, number> {
  const out = new Map<string, { filed: string; val: number }>();
  for (const fact of facts.facts["us-gaap"][tag]?.units.USD ?? []) {
    if (!fact.start || fact.form !== "10-Q") continue;
    const length = days(fact.start, fact.end);
    if (length < 75 || length > 115) continue; // some firms have 16-week quarters
    const known = out.get(fact.end);
    if (!known || fact.filed >= known.filed) out.set(fact.end, { filed: fact.filed, val: fact.val });
  }
  return new Map([...out].map(([end, { val }]) => [end, val]));
}

/** Is this amount printed in the text, in dollars, thousands or millions? */
export function isPrinted(amount: number, text: string): boolean {
  const size = Math.abs(amount);
  const forms = [1, 1e3, 1e6].flatMap((unit) =>
    [0, 1, 2].filter((digits) => digits === 0 || unit === 1e6).map((digits) =>
      (size / unit).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })));
  return forms.some((form) => form.replace(/\D/g, "").length >= 3
    && new RegExp(`(?<![\\d,.])${form.replace(/[.]/g, "\\.")}(?![\\d]|[,.]\\d)`).test(text));
}

export function plainText(html: string): string {
  const $ = load(html);
  $("script, style").remove();
  $("tr").each((_, row) => {
    const cells = $(row).find("td, th").toArray().map((cell) => $(cell).text().replace(/\s+/g, " ").trim()).filter(Boolean);
    $(row).replaceWith(`<p>${load("<i></i>")("i").text(cells.join(" ")).html() ?? ""}</p>`);
  });
  $("p, div, br, h1, h2, h3, h4, li").after("\n");
  return $.root().text().replace(/[^\S\n]+/g, " ").replace(/\$ (?=[\d(])/g, "$").replace(/ ?\n\s*/g, "\n").trim();
}

async function exhibit(cik: number, accession: string): Promise<string | undefined> {
  const folder = `https://www.sec.gov/Archives/edgar/data/${cik}/${accession.replaceAll("-", "")}`;
  const $ = load(await fetchText(`${folder}/${accession}-index.htm`));
  const row = $("table.tableFile tr").toArray().find((tr) => /^EX-99\.0?1$/i.test($(tr).find("td").eq(3).text().trim()));
  const href = row && $(row).find("a").attr("href");
  return href ? `https://www.sec.gov${href.replace("/ix?doc=", "")}` : undefined;
}

async function latestRelease(ticker: string, cik: number): Promise<Release | undefined> {
  const id = String(cik).padStart(10, "0");
  const { name, filings } = await fetchJson<Submissions>(`https://data.sec.gov/submissions/CIK${id}.json`);
  const facts = await fetchJson<CompanyFacts>(`https://data.sec.gov/api/xbrl/companyfacts/CIK${id}.json`);
  const income = quarterly(facts, NET_INCOME_TAG);
  const revenues = REVENUE_TAGS.map((tag) => [tag, quarterly(facts, tag)] as const);
  const { recent } = filings;
  for (let i = 0; i < recent.form.length; i++) {
    if (recent.form[i] !== "8-K" || !recent.items[i]!.includes("2.02")) continue;
    const filed = recent.filingDate[i]!;
    // The release follows the quarter it reports by two to ten weeks.
    const quarterEnd = [...income.keys()].filter((end) => days(end, filed) > 5 && days(end, filed) < 70).sort().at(-1);
    if (!quarterEnd) continue;
    const found = revenues.find(([, values]) => values.has(quarterEnd));
    const url = await exhibit(cik, recent.accessionNumber[i]!);
    if (!found || !url) continue;
    const text = plainText(await fetchText(url));
    const revenue = found[1].get(quarterEnd)!;
    const netIncome = income.get(quarterEnd)!;
    // Keep a release only if both answers can be read in it.
    if (!isPrinted(revenue, text) || !isPrinted(netIncome, text)) continue;
    return { id: `${ticker}-${quarterEnd}`, ticker, firm: name, quarterEnd, filed, url, revenue, revenueTag: found[0], netIncome, text };
  }
  return undefined;
}

export async function buildDataset(): Promise<Release[]> {
  const list = await fetchJson<Record<string, { ticker: string; cik_str: number }>>("https://www.sec.gov/files/company_tickers.json");
  const ciks = new Map(Object.values(list).map((row) => [row.ticker, row.cik_str]));
  const releases: Release[] = [];
  for (const ticker of TICKERS) {
    const cik = ciks.get(ticker);
    const release = cik ? await latestRelease(ticker, cik) : undefined;
    console.log(release
      ? `${release.id.padEnd(16)} revenue ${(release.revenue / 1e6).toFixed(0).padStart(7)}m  net income ${(release.netIncome / 1e6).toFixed(0).padStart(6)}m`
      : `${ticker.padEnd(16)} skipped`);
    if (release) releases.push(release);
    if (releases.length === SAMPLE_SIZE) break;
  }
  if (releases.length < SAMPLE_SIZE) throw new Error(`Only ${releases.length} usable releases`);
  return releases;
}

/** The published sample again: same filings, same figures, text downloaded from EDGAR. */
async function publishedSample(path: string): Promise<Release[]> {
  const sources = JSON.parse(readFileSync(path, "utf8")) as Omit<Release, "text">[];
  const releases: Release[] = [];
  for (const { characters: _, ...source } of sources as (Omit<Release, "text"> & { characters: number })[]) {
    releases.push({ ...source, text: plainText(await fetchText(source.url)) });
  }
  return releases;
}

if (process.argv[1] === import.meta.filename) {
  const sample = "results/sample.json";
  const pinned = existsSync(sample) && !process.argv.includes("--latest");
  const releases = pinned ? await publishedSample(sample) : await buildDataset();
  mkdirSync("data", { recursive: true });
  writeFileSync("data/releases.json", JSON.stringify(releases, null, 1));
  if (!pinned) {
    mkdirSync("results", { recursive: true });
    const sources = releases.map(({ text, ...source }) => ({ ...source, characters: text.length }));
    writeFileSync(sample, `${JSON.stringify(sources, null, 1)}\n`);
  }
  console.log(`${releases.length} releases written to data/releases.json (${pinned ? "the published sample" : "the latest of each firm"})`);
}
