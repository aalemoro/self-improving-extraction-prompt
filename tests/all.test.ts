import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { isPrinted, plainText, quarterly } from "../src/dataset.ts";
import { excerpt } from "../src/excerpt.ts";
import { client, requestBody } from "../src/llm.ts";
import { describeFailures, evaluate, improve } from "../src/loop.ts";
import { applyEdit, BASELINE, leaks } from "../src/prompts.ts";
import { diagnose, judge, rightUpToUnit } from "../src/score.ts";
import { promptTable, type Truths } from "../src/report.ts";
import { split } from "../src/split.ts";

const release = (id: string, revenue: number, netIncome: number) => ({
  id, ticker: id, firm: `${id} Inc.`, quarterEnd: "2026-09-30", filed: "2026-10-30", url: "", revenue, revenueTag: "Revenues", netIncome,
  text: `Revenue ${revenue} Net income ${netIncome}`,
});

describe("scoring", () => {
  it("accepts half a percent and no more", () => {
    const truth = { revenue: 1000e6, netIncome: -50e6 };
    expect(judge({ revenue: 1005e6, net_income: -50.2e6 }, truth).pass).toBe(true);
    expect(judge({ revenue: 1005.1e6, net_income: -50e6 }, truth)).toEqual({ revenue: false, netIncome: true, pass: false });
    expect(judge(null, truth).pass).toBe(false);
  });
  it("can ignore the unit, but not a wrong figure", () => {
    const truth = { revenue: 115_844e6, netIncome: 65_287e6 };
    expect(rightUpToUnit({ revenue: 115_844, net_income: 65_287 }, truth)).toBe(true);
    expect(rightUpToUnit({ revenue: 115_844, net_income: 66_000 }, truth)).toBe(false);
  });
  it("names the kind of mistake", () => {
    expect(diagnose(12_345, 12_345e3)).toContain("1,000 times too small");
    expect(diagnose(116e6, -116e6)).toBe("wrong sign");
    expect(diagnose(undefined, 1)).toBe("no number");
    expect(diagnose(7, 12_345e3)).toBe("a different figure");
  });
});

describe("data", () => {
  it("takes three-month values from 10-Qs, the last filing first", () => {
    const facts = { facts: { "us-gaap": { NetIncomeLoss: { units: { USD: [
      { start: "2026-07-01", end: "2026-09-30", val: 5, form: "10-Q", filed: "2026-10-30" },
      { start: "2026-07-01", end: "2026-09-30", val: 6, form: "10-Q", filed: "2027-10-30" },
      { start: "2026-01-01", end: "2026-09-30", val: 15, form: "10-Q", filed: "2026-10-30" },
      { start: "2025-10-01", end: "2025-12-31", val: 9, form: "10-K", filed: "2026-02-01" },
    ] } } } } };
    expect([...quarterly(facts, "NetIncomeLoss")]).toEqual([["2026-09-30", 6]]);
  });
  it("finds an amount in thousands or millions, and no part of a longer number", () => {
    expect(isPrinted(4_869e6, "Revenue $4,869 $4,095")).toBe(true);
    expect(isPrinted(547_123_000, "Revenues $547,123 $549,517")).toBe(true);
    expect(isPrinted(-116e6, "Net loss (116)")).toBe(true);
    expect(isPrinted(869e6, "Revenue 4,869")).toBe(false);
    expect(isPrinted(512e6, "512,300 units")).toBe(false);
  });
  it("keeps a table row on one line", () => {
    expect(plainText("<table><tr><td>Revenue</td><td>$</td><td>4,869</td></tr><tr><td>Net income</td><td>12</td></tr></table>"))
      .toBe("Revenue $4,869\nNet income 12");
  });
  it("splits in half, the same way each time", () => {
    const items = Array.from({ length: 40 }, (_, i) => ({ id: `F${i}` }));
    const { train, heldOut } = split(items);
    expect([train.length, heldOut.length]).toEqual([20, 20]);
    expect(new Set([...train, ...heldOut]).size).toBe(40);
    expect(split([...items].reverse())).toEqual({ train, heldOut });
  });
  it("keeps the opening and the income statement in an excerpt", () => {
    const text = `Opening. ${"words ".repeat(3000)}CONSOLIDATED STATEMENTS OF OPERATIONS Revenue 4,869 Net income 1,890 ${"more ".repeat(3000)}`;
    const short = excerpt(text, 2000);
    expect(short.length).toBeLessThan(2020);
    expect(short).toMatch(/^Opening\./);
    expect(short).toContain("Net income 1,890");
  });
});

describe("prompt edits", () => {
  it("replaces an exact sentence and otherwise adds a line", () => {
    expect(applyEdit("A. B.", { diagnosis: "", replaces: "B.", sentence: "C $& D." })).toBe("A. C $& D.");
    expect(applyEdit("A. B.", { diagnosis: "", replaces: "not there", sentence: "C." })).toBe("A. B.\nC.");
  });
  it("refuses an edit that carries a name or an answer", () => {
    const known = [{ firm: "Netflix, Inc.", ticker: "NFLX", revenue: 12_874e6, netIncome: 3_664e6 }];
    const edit = (sentence: string) => leaks({ diagnosis: "", replaces: "", sentence }, known);
    expect(edit("For Netflix use the total.")).toBe("names Netflix, Inc.");
    expect(edit("For example 12,874 means 12874000000.")).toContain("figure");
    expect(edit("If the table is in millions, multiply by 1,000,000.")).toBeUndefined();
  });
  it("sets temperature 0 only where the model accepts it", () => {
    expect(requestBody("anthropic", "claude-haiku-4-5", "", "", {})).toHaveProperty("temperature", 0);
    expect(requestBody("anthropic", "claude-haiku-5-5", "", "", {})).not.toHaveProperty("temperature");
    expect(requestBody("ollama", "qwen2.5:7b", "", "", {})).toHaveProperty("options.temperature", 0);
  });
});

describe("the loop", () => {
  const train = [release("AAAA", 100e6, 10e6), release("BBBB", 200e6, 20e6)];
  /** A stand-in for the model: it applies the unit only when told to, and forgets revenue when told "BAD". */
  const fake = (edits: string[]) => async (system: string, user: string): Promise<any> => {
    if (user.startsWith("Current instructions")) return { diagnosis: "", replaces: "", sentence: edits.shift()! };
    const [, revenue, income] = user.match(/Revenue (\S+) Net income (\S+)/)!;
    const unit = system.includes("GOOD") ? 1 : 1e6;
    return { revenue: system.includes("BAD") ? 0 : Number(revenue) / unit, net_income: Number(income) / unit };
  };
  it("keeps edits that do not lower the score, drops the others, refuses leaks", async () => {
    const rounds = await improve(fake(["GOOD", "BAD", "Use AAAA figures", "NEUTRAL"]), train, 6000, 4, () => {});
    expect(rounds.map((r) => r.decision)).toEqual(["baseline", "kept", "dropped", "refused", "kept"]);
    expect(rounds.map((r) => r.passed)).toEqual([0, 2, 0, 2, 2]);
    expect(rounds.at(-1)!.prompt).toBe(`${BASELINE}\nGOOD\nNEUTRAL`);
  });
  it("tells the editor what went wrong", async () => {
    const answers = await evaluate(fake([]), BASELINE, train, 6000);
    expect(describeFailures(answers, train)).toContain("1,000,000 times too small (unit not applied)");
  });
  it("counts an answer that is not JSON as wrong", async () => {
    const broken = async () => { throw new SyntaxError("not JSON"); };
    expect((await evaluate(broken, BASELINE, train, 6000)).map((a) => a.verdict.pass)).toEqual([false, false]);
  });
});

describe("the local model", () => {
  it("is asked over a real connection, with the schema and temperature 0", async () => {
    let body: any;
    const server = createServer((request, response) => {
      let text = "";
      request.on("data", (chunk) => (text += chunk)).on("end", () => {
        body = JSON.parse(text);
        response.end(JSON.stringify({ message: { content: '{"revenue": 1, "net_income": 2}' } }));
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    process.env.OLLAMA_HOST = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      expect(await client("ollama", "some-model")("system", "user", { type: "object" })).toEqual({ revenue: 1, net_income: 2 });
      expect(body).toMatchObject({ model: "some-model", format: { type: "object" }, options: { temperature: 0 } });
    } finally {
      delete process.env.OLLAMA_HOST;
      server.closeAllConnections();
      server.close();
    }
  });
});

describe("the README", () => {
  const read = (path: string) => readFileSync(path, "utf8");
  const readme = read("README.md");
  const experiment = JSON.parse(read("results/experiment.json"));
  const reference = JSON.parse(read("results/reference.json"));
  const truths: Truths = new Map(JSON.parse(read("results/sample.json")).map((r: any) => [r.id, r]));
  it("shows the tables that the results give", () => {
    expect(readme).toContain(promptTable(experiment, truths, reference));
    for (const r of experiment.rounds) expect(readme).toContain(`| ${r.round} | ${r.decision} | ${r.passed}/20 |`);
    expect(readme).toContain(reference.sentence);
  });
  it("describes the edits as they were", () => {
    const edits = experiment.rounds.slice(1).map((r: any) => r.edit.sentence);
    expect(edits.every((s: string) => s.includes("in millions, not thousands"))).toBe(true);
    expect(new Set(edits).size).toBe(2);
    const right = [...experiment.rounds[0].answers, ...experiment.heldOutBaseline].filter((a) => rightUpToUnit(a.got, truths.get(a.id)!));
    expect(readme).toContain(`right on ${right.length} of the 40`);
  });
});
