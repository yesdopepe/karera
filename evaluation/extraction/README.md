# Extraction check

Karera reads six facts from each job posting with a model: work mode, type of work, level, job market, type of organisation and language. Every value needs a quote that really occurs in the posting. A value without such a quote is dropped.

## How it was measured

1. `sample.mts` drew 25 current postings from 25 different boards by hash order: 7 from Türkiye, 9 from Europe and 9 global.
2. One annotator, the coding agent, read each full text and wrote `labels.v1.json` using `LABELING_GUIDE.md`. That commit is older than the first model run.
3. `run.mts` read the same stored versions with `zai-org/GLM-5.3-Flash` and compared the values. Null counts as an answer.

## Result on 24 December 2026

| Field | Correct | Precision when a value is given | Recall of stated values |
|---|---|---|---|
| Work mode | 25 of 25 | 1.00 | 1.00 |
| Type of work | 24 of 25 | 0.96 | 0.96 |
| Level | 25 of 25 | 1.00 | 1.00 |
| Job market | 25 of 25 | 1.00 | 1.00 |
| Type of organisation | 24 of 25 | 1.00 | 0.90 |
| Language | 25 of 25 | 1.00 | 1.00 |

In total 148 of 150 fields matched. The two mistakes: a playable-ads engineer read as mobile instead of general software, and a studio owned by Take-Two whose group was missed.

`results.v1-first-run.json` is the first run. There, 10 of 25 calls were cut off by a 900-token limit, because the model spends output on thinking. All 15 completed calls matched the later run except case 06. The limit is now 6,000 tokens. The prompt was not changed between the runs.

`results.v1-no-thinking.json` is the same prompt with the model's thinking switched off. It used a fifth of the output tokens and 143 of 150 fields matched, in two runs. Three levels were wrong instead of none. Reading runs in the background, so Karera keeps the thinking on.

## Limits

- 25 postings is a small sample. For a field with no mistakes, the true error rate can still be above 10 percent.
- The same agent wrote the labels and the prompt, and both use the same rules. A second, independent annotator would be a harder test.
- Only one posting is not in English, and none is in Turkish or open worldwide.
- The posting texts belong to the employers and are not stored here. Each case keeps its link and content hash. `run.mts` needs a database that holds those versions.

## Cost

The run used 45,574 input and 22,652 output tokens for 25 postings, about 0.07 US cents each at 0.15 and 0.50 dollars per million tokens. `KARERA_JOB_EXTRACTION_DAILY_LIMIT` caps the number of postings read per day.
