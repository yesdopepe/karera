/**
 * Runs the real research pipeline against public company pages with the real
 * model, on a local throwaway database. Prints claims and quotes for a person to
 * judge. Contacts are only counted, never printed.
 *
 *   KARERA_DISPOSABLE_TEST_DB=1 DATABASE_URL=... KARERA_ASSISTANT_TOGETHER_API_KEY=... \
 *     npx tsx scripts/research-live.ts [--draft] example-company.com ...
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";

import { db, pool } from "../server/db/client";
import { companyResearch, contacts, evidenceChunks, outreachDrafts, user } from "../server/db/schema";
import { createDraft } from "../server/research/drafts";
import { addFact } from "../server/research/facts";
import { runResearch } from "../server/research/run";
import { researchLlm, viewResearch } from "../server/research/research";
import { companySite } from "../server/research/site";
import { containsQuote } from "../server/research/text";

const args = process.argv.slice(2);
const withDraft = args.includes("--draft");
const host = new URL(process.env.DATABASE_URL ?? "postgresql://none").hostname;
if (process.env.KARERA_DISPOSABLE_TEST_DB !== "1" || host !== "127.0.0.1") throw new Error("Use a local disposable database.");

async function main() {
  const userId = "live-" + randomUUID();
  await db.insert(user).values({ id: userId, name: "Deniz Example", email: userId + "@example.com" });
  try {
    if (withDraft) {
      await addFact(db, userId, "Built a REST API in TypeScript and PostgreSQL for a student housing service");
      await addFact(db, userId, "Third-year computer engineering student");
    }
    for (const website of args.filter((arg) => !arg.startsWith("--"))) {
      const site = companySite(website);
      if (typeof site === "string") { console.log(website, site); continue; }
      const began = Date.now();
      const [row] = await db.insert(companyResearch).values({ userId, website: site.url, roleTitle: "Backend Engineer" }).returning();
      if (!row) throw new Error("not saved");
      await runResearch(db, row.id);
      const view = await viewResearch(db, userId, row.id);
      if (!view) throw new Error("not readable");
      console.log(`\n## ${site.host} as "${view.company}": ${view.status} ${view.problem ?? ""} in ${Math.round((Date.now() - began) / 1000)}s; `
        + `${view.pages.length} pages, ${view.contacts.length} printed addresses, channels: ${view.channels.map(({ url }) => url).join(" ")}`);
      for (const claim of view.claims) {
        const [chunk] = await db.select().from(evidenceChunks).where(eq(evidenceChunks.id, claim.evidenceChunkId));
        console.log(`- ${claim.text}\n    "${claim.quote}" ${chunk && containsQuote(chunk.text, claim.quote) ? "in stored chunk" : "NOT FOUND"} ${claim.url}`);
      }
      if (!withDraft || view.status !== "ready") continue;
      let contactId = view.contacts[0]?.id;
      if (!contactId) {
        const { companyId } = (await db.select().from(companyResearch).where(eq(companyResearch.id, row.id)))[0]!;
        contactId = (await db.insert(contacts).values({ userId, companyId: companyId!, name: "Sam Sample", email: "sam@example.com", discoverySource: "user" }).returning())[0]!.id;
      }
      for (const options of [{ language: "en", tone: "direct", length: "short" }, { language: "tr", tone: "warm", length: "medium" }] as const) {
        try {
          const result = await createDraft(db, researchLlm(db, userId), { id: userId, name: "Deniz Example" }, { researchId: row.id, contactId: contactId!, options });
          if (!result.ok) { console.log("draft problem", result.problem); continue; }
          const [draft] = await db.select().from(outreachDrafts).where(eq(outreachDrafts.id, result.value));
          console.log(`\n--- ${options.language}\nSubject: ${draft?.subject}\n${draft?.body}\nsupported: ${draft?.sentences.length}, removed: ${JSON.stringify(draft?.removed.map(({ text }) => text))}`);
        } catch (error) { console.log("draft error", error instanceof Error ? error.message : error); }
      }
    }
  } finally {
    await db.delete(user).where(eq(user.id, userId));
    await pool.end();
  }
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
