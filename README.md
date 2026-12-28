# Self-improving extraction prompt

**Can a language model improve its own instructions by reading its mistakes, and do the gains hold on documents it has not seen?** · v0.1

> ⏳ **Results pending.** The experiment is running on GitHub's machines. The tables and the figure are added here when it ends, from its output.

## Why it matters

Agents that rewrite their own instructions are an active idea. Yang and co-authors, [*Organizational AGI: From Autonomous Agents to Self-Evolving Organizations*](https://arxiv.org/abs/2612.31967) (arXiv 2612.31967, December 2026), describe systems that change their roles, memory and rules from past runs, provided that a change justifies its cost. This repository tests the smallest version of that idea on a task where the right answer is known: reading revenue and net income from an earnings press release. The half of the releases that the model never learns from shows whether it learned a rule or only the examples.

## The experiment

1. Take 40 earnings press releases (8-K, Item 2.02, Exhibit 99.1) from 40 listed firms. The correct revenue and net income come from the XBRL data of the same firm's 10-Q for the same quarter.
2. Split them into 20 for training and 20 held out, with a fixed shuffle.
3. Score a [short baseline prompt](src/prompts.ts). An answer passes when both figures are within 0.5% of XBRL.
4. Five times: the model reads its training failures and proposes one edit. The edit stays only if the training score does not fall.
5. Score the first and the last prompt on the held-out half. Those results are never shown to the model.

An edit that names a company or quotes a figure from the examples is refused, because it would carry an answer into the prompt.

## Run it

```bash
npm ci
export SEC_USER_AGENT="Your Name your@email.com" ANTHROPIC_API_KEY="your-key"
npm run data && npm run loop && npm run report
```

Node 22 or later. No key? Install [Ollama](https://ollama.com), run `ollama pull qwen2.5:7b` and use `npm run loop -- --provider ollama`.

| Command | What it does |
| --- | --- |
| `npm run data` | Downloads the 40 releases of the published sample; `-- --latest` takes each firm's newest one |
| `npm run loop` | Runs the experiment; answers are stored, so it can be stopped and started again |
| `npm run loop -- --limit 3 --rounds 1` | A quick try with three releases in each half |
| `npm run report` | Writes `results/table.md` and `figures/pass_rates.svg` |
| `npm test` | Runs the tests with a stand-in model, no network and no key |

The workflow **experiment** (Actions tab) runs everything. It needs the repository secret `SEC_USER_AGENT`, and `ANTHROPIC_API_KEY` for Claude. The Claude path uses Haiku 4.5, because later Claude models refuse a temperature of 0. It is covered by tests on the request it sends and has not been run against the real API.

## Data

[SEC EDGAR](https://www.sec.gov/search-filings/edgar-application-programming-interfaces). [results/sample.json](results/sample.json) lists the 40 releases with their addresses and correct figures. The texts are downloaded and not stored in the repository.

## Limitations

- Twenty held-out releases are few: one release is five percentage points.
- A release is in the sample only if both correct figures are printed in it, which makes the task cleaner than real life. The firms are large and American.
- The local model reads an excerpt of 6,000 characters, the opening and the income statement. Both answers are in the excerpt for 39 of the 40 releases.
- One run of one model. Another seed or another model may choose other edits.

MIT licence. Built with AI assistance.
