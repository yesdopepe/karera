// Counts again after a person filled in "human" and "humanSuitable" in results.json. No model, no network.
//   cd apps/web && npx tsx ../../evaluation/outreach/product/rescore.mts
import { readFile, writeFile } from "node:fs/promises";

import { summarize, type CampaignFaults, type Observation } from "./scoring.mts";

type Results = { note: string; summary: unknown; labelledChannels: Record<string, string[]>; observations: Observation[] };
const file = new URL("results.json", import.meta.url);
const results = JSON.parse(await readFile(file, "utf8")) as Results;
const faults = JSON.parse(await readFile(new URL("../../campaign/results.json", import.meta.url), "utf8")) as CampaignFaults;
results.summary = summarize(results.observations, results.labelledChannels, faults);
const reviewed = results.observations.flatMap(({ statements }) => statements).filter(({ human }) => human !== null).length;
results.note = reviewed ? `A person reviewed ${reviewed} statements. The other verdicts are a model's.` : "No person has reviewed these. Fill human and humanSuitable, then run rescore.mts.";
await writeFile(file, JSON.stringify(results, null, 1) + "\n");
console.log(JSON.stringify(results.summary, null, 2));
