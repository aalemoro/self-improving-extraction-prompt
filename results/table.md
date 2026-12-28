# Results

Model `qwen2.5:7b` (ollama), 2026-12-28, at most 6,000 characters of each release.

## Training half

| Round | Edit | Both right | Revenue right | Net income right |
| --- | --- | --- | --- | --- |
| 0 | baseline | 1/20 (5%) | 1/20 | 2/20 |
| 1 | dropped | 0/20 (0%) | 0/20 | 0/20 |
| 2 | dropped | 0/20 (0%) | 0/20 | 0/20 |
| 3 | dropped | 0/20 (0%) | 0/20 | 0/20 |
| 4 | dropped | 0/20 (0%) | 0/20 | 0/20 |
| 5 | dropped | 0/20 (0%) | 0/20 | 0/20 |

## Prompts compared

| Prompt | Training: both right | Training: unit ignored | Held out: both right | Held out: unit ignored |
| --- | --- | --- | --- | --- |
| Baseline | 1/20 (5%) | 16/20 | 4/20 (20%) | 17/20 |
| After five rounds | 1/20 (5%) | 16/20 | 4/20 (20%) | 17/20 |
| One sentence from outside | 18/20 (90%) | 18/20 | 14/20 (70%) | 14/20 |

"Unit ignored" counts an answer such as 115844 for $115,844 million as right. The sentence from outside the loop, written by Claude: "Write both figures out in full in dollars: if the statement is in millions, multiply the printed number by 1,000,000, and if it is in thousands, multiply it by 1,000."

On the held-out half, right only with the final prompt: none; right only with the baseline: none.
The two prompts gave the same results, so there is nothing to test.

## The edits

1. **dropped** (0 passed, against 1): "Ensure the extracted revenue and net income are in US dollars and in millions, not thousands."
2. **dropped** (0 passed, against 1): "Ensure the extracted revenue and net income are in US dollars and in millions, not thousands."
3. **dropped** (0 passed, against 1): "Return the revenue and net income in US dollars and in millions, not thousands." In place of: "Answer with JSON: {"revenue": number, "net_income": number}."
4. **dropped** (0 passed, against 1): "Ensure the extracted revenue and net income are in US dollars and in millions, not thousands."
5. **dropped** (0 passed, against 1): "Ensure the extracted revenue and net income are in US dollars and in millions, not thousands."

## The final prompt

```text
You read an earnings press release. Extract the company's total revenue and net income for the most recent quarter. Answer with JSON: {"revenue": number, "net_income": number}.
```
