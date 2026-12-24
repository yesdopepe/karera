import { join } from "node:path";

import type { ModelScript } from "./model";

/** An invented person. The name, address and phone in it must never reach the model. */
export const exampleCv = join(__dirname, "example-cv.pdf");

const cite = (value: string, quote = value) => ({ value, evidence: { blockId: "b1", quote } });
const quote = (text: string) => ({ blockId: "b1", quote: text });

/** What the model finds in example-cv.pdf, and one job it made up. */
export const cvReading: ModelScript = { when: "Kuzey Lojistik", replies: [{ json: { schemaVersion: 1, records: [
  { kind: "experience", role: cite("CEO"), employer: cite("Example Bank") },
  {
    kind: "experience", role: cite("Backend Engineer", "Backend Engineer, Kuzey Lojistik"), employer: cite("Kuzey Lojistik"), start: cite("2024-07", "Jul 2024"), end: cite("present", "Present"),
    highlights: [quote("Built the shipment tracking API in TypeScript and PostgreSQL, used by 40 internal users.")],
  },
  { kind: "project", name: cite("Job queue in TypeScript"), highlights: [quote("A small PostgreSQL-backed job queue with retries and dead letters")] },
  { kind: "education", qualification: cite("BSc Computer Engineering"), institution: cite("Example University"), start: cite("2020", "2020 – 2024"), end: cite("2024", "2020 – 2024") },
  { kind: "skill", name: cite("TypeScript, Node.js, Python, PostgreSQL, Docker, GitHub Actions, React") },
] } }] };
