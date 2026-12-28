# Self-improving extraction prompt

**Can a language model improve its own instructions by reading its mistakes, and do the gains hold on documents it has not seen?** · v0.1

![Training score by round, and held-out scores of the three prompts](figures/pass_rates.svg)

## Why it matters

Agents that rewrite their own instructions are an active idea. Yang and co-authors, [*Organizational AGI: From Autonomous Agents to Self-Evolving Organizations*](https://arxiv.org/abs/2612.31967) (arXiv 2612.31967, December 2026), describe systems that change their roles, memory and rules from past runs, provided that a change justifies its cost. This repository tests the smallest version of that idea on a task where the right answer is known: reading revenue and net income from an earnings press release. The half of the releases that the model never learns from shows whether it learned a rule or only the examples.

## The experiment

1. Take 40 earnings press releases (8-K, Item 2.02, Exhibit 99.1) from 40 listed firms. The correct revenue and net income come from the XBRL data of the same firm's 10-Q for the same quarter.
2. Split them into 20 for training and 20 held out, with a fixed shuffle.
3. Score a [short baseline prompt](src/prompts.ts). An answer passes when both figures are within 0.5% of XBRL.
4. Five times: the model reads its training failures and proposes one edit. The edit stays only if the training score does not fall.
5. Score the first and the last prompt on the held-out half. Those results are never shown to the model.

An edit that names a company or quotes a figure from the examples is refused, because it would carry an answer into the prompt.

## Results in plain words

**No: this model could not repair its own prompt, although one sentence would have done it.** The run used an open model of 7 billion parameters, `qwen2.5:7b`, both to read the releases and to edit the prompt.

| Round | Edit | Training releases with both figures right |
| --- | --- | --- |
| 0 | baseline | 1/20 |
| 1 | dropped | 0/20 |
| 2 | dropped | 0/20 |
| 3 | dropped | 0/20 |
| 4 | dropped | 0/20 |
| 5 | dropped | 0/20 |

| Prompt | Training: both right | Training: unit ignored | Held out: both right | Held out: unit ignored |
| --- | --- | --- | --- | --- |
| Baseline | 1/20 (5%) | 16/20 | 4/20 (20%) | 17/20 |
| After five rounds | 1/20 (5%) | 16/20 | 4/20 (20%) | 17/20 |
| One sentence from outside | 18/20 (90%) | 18/20 | 14/20 (70%) | 14/20 |

- 🔎 **The model reads well and forgets the unit.** It answers 115844 where the release says $115,844 million. Ignoring the unit, the baseline is right on 33 of the 40 releases.
- 🔁 **It was told so and drew the wrong lesson.** Each failure came with a note such as "1,000,000 times too small (unit not applied)". All five edits asked for figures "in millions, not thousands", which is the opposite of what was needed. The rule that drops harmful edits did its job: the final prompt is the baseline.
- ✍️ **One sentence from outside the loop fixes most of it.** "Write both figures out in full in dollars: if the statement is in millions, multiply the printed number by 1,000,000, and if it is in thousands, multiply it by 1,000." Claude, a much larger model, wrote it after seeing the first run. It is a yardstick and not part of the loop.
- 📉 **Even that gain shrinks on new documents**, from 90% to 70%. The question whether the *loop's* gains carry over has no answer here, because the loop gained nothing.

So for this model the weak part is the diagnosis, and not the reading. A stronger editor inside the loop may do better. One sentence written with the results in view does not prove that, so it is the next thing to test. Every answer, edit and prompt is in [results/](results/table.md).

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
| `npm run reference` | Scores the baseline plus the sentence from outside the loop |
| `npm run report` | Writes `results/table.md` and `figures/pass_rates.svg` |
| `jupyter lab notebooks/errors.ipynb` | Every wrong answer beside the right one (needs Python with pandas) |
| `npm test` | Runs the tests with a stand-in model, no network and no key |

The workflow **experiment** (Actions tab) runs everything. It needs the repository secret `SEC_USER_AGENT`, and `ANTHROPIC_API_KEY` for Claude. The Claude path uses Haiku 4.5, because later Claude models refuse a temperature of 0. It is covered by tests on the request it sends and has not been run against the real API.

## Data

[SEC EDGAR](https://www.sec.gov/search-filings/edgar-application-programming-interfaces). [results/sample.json](results/sample.json) lists the 40 releases with their addresses and correct figures. The texts are downloaded and not stored in the repository.

## Limitations

- Twenty held-out releases are few: one release is five percentage points.
- A release is in the sample only if both correct figures are printed in it, which makes the task cleaner than real life. The firms are large and American.
- The local model reads an excerpt of 6,000 characters, the opening and the income statement. Both answers are in the excerpt for 39 of the 40 releases.
- One run of one small model. Another model may choose other edits.
- At temperature 0 the editor proposed the same sentence in rounds 1, 2, 4 and 5, although it was told that it had been dropped. The five rounds therefore tested two different edits.
- XBRL is taken as the truth, and a release can report a second figure with a fair claim to the name. Palantir prints net income before minority interests, and Etsy's summary table shows $114 million where XBRL has $854 million for the quarter.
- The runs: [the loop](https://github.com/aalemoro/self-improving-extraction-prompt/actions/runs/52326312732) and [the sentence from outside](https://github.com/aalemoro/self-improving-extraction-prompt/actions/runs/52347462133).

## Next steps

- Let a stronger model write the edits while the small one reads.
- Refuse repeated edits, so that five rounds are five attempts.
- Take several releases per firm, for a larger held-out half.

MIT licence. Built with AI assistance.
