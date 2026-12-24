import { z } from "zod";

import { answerSchema } from "../preferences/evidence";
import type { Card, Source } from "./contract";

const text = z.string().max(2_000);
const link = z.string().max(2_048).refine((value) => /^https?:\/\//i.test(value) && URL.canParse(value));
const inside = z.string().max(500).regex(/^\/account\//);
const job = z.object({
  id: z.uuid(), title: text, company: text, location: text.nullable(), facts: text, reason: text.nullable(), closed: z.boolean(),
  places: z.array(z.object({ id: z.uuid(), location: text })).max(50).optional(),
});
const record = <T extends string>(type: T) => z.object({ type: z.literal(type), id: z.uuid() });
const cardSchema: z.ZodType<Card> = z.discriminatedUnion("type", [
  z.object({ type: z.literal("jobs"), jobs: z.array(job).max(25), total: z.number().int(), href: inside }),
  z.object({
    type: z.literal("question"), questionId: z.string(), text, why: text, chosen: text.nullable(),
    choices: z.array(z.object({ id: z.string(), label: text, answer: answerSchema })).max(8),
  }),
  record("application"), record("research"), record("campaign"),
  z.object({ type: z.literal("site"), host: z.string().max(253).regex(/^[a-z0-9.-]+$/) }),
  z.object({ type: z.literal("attention"), items: z.array(z.object({ kind: z.enum(["application", "campaign"]), id: z.uuid(), title: text, detail: text })).max(100) }),
  z.object({ type: z.literal("activity"), items: z.array(z.object({ id: z.string(), at: z.string(), text, href: inside.nullable(), left: z.boolean() })).max(50) }),
]);
const sourceSchema: z.ZodType<Source> = z.object({ label: text, url: link });

export type Shown = { detail?: string[]; sources?: Source[]; card?: Card };

/** Stored rows outlive the code that wrote them, so a part that no longer fits is left out instead of breaking the chat. */
export function readShown(value: unknown): { detail: string[]; sources: Source[]; card: Card | null } {
  const row = z.object({ detail: z.unknown(), sources: z.unknown(), card: z.unknown() }).partial().safeParse(value);
  const { detail, sources, card } = row.success ? row.data : {};
  return {
    detail: z.array(text).max(40).catch([]).parse(detail ?? []),
    sources: Array.isArray(sources) ? sources.slice(0, 20).flatMap((item) => { const found = sourceSchema.safeParse(item); return found.success ? [found.data] : []; }) : [],
    card: cardSchema.nullable().catch(null).parse(card ?? null),
  };
}
