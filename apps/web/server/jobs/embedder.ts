import { join } from "node:path";

import type { JobContent } from "./posting";

/** Pinned so every stored vector comes from the same weights. */
const modelId = "Xenova/multilingual-e5-small";
const revision = "761b726dd34fb83930e26aab4e9ac3899aa1fa78";
export const embeddingModel = modelId + "@" + revision.slice(0, 8) + ":q8";
export const embeddingSize = 384;

export type Embed = (texts: string[], kind: "query" | "passage") => Promise<number[][]>;

async function load() {
  const { env, pipeline } = await import("@huggingface/transformers");
  // Weights are downloaded once. Text is embedded on this machine and never sent anywhere.
  env.cacheDir = process.env.KARERA_MODEL_DIR?.trim() || join(process.cwd(), ".karera-models");
  return pipeline("feature-extraction", modelId, { revision, dtype: "q8", session_options: { intraOpNumThreads: 4, enableCpuMemArena: false } });
}
let loading: ReturnType<typeof load> | undefined;

/** Worker only: loading the model takes about 500 MB of memory. */
export const embedLocally: Embed = async (texts, kind) => {
  loading ??= load().catch((error: unknown) => { loading = undefined; throw error; });
  const extractor = await loading;
  // E5 was trained with these prefixes.
  const output = await extractor(texts.map((text) => kind + ": " + text), { pooling: "mean", normalize: true });
  const rows = output.tolist() as number[][];
  output.dispose();
  if (rows.length !== texts.length || rows.some((row) => row.length !== embeddingSize)) throw new Error("Unexpected embedding shape");
  return rows;
};

/**
 * Role text for the embedding. Postings open with paragraphs about the company
 * that look alike across roles, so the duties and requirements go first.
 */
export function embeddingText(content: JobContent): string {
  const description = content.description ?? "";
  const bullets = description.split("\n").filter((line) => line.startsWith("- ") && line.length > 25).map((line) => line.slice(2)).join(" ");
  const body = bullets.length > 200 ? bullets : description;
  return [content.title, content.department, content.team, body.replace(/\s+/g, " ").slice(0, 900)].filter(Boolean).join(". ");
}
