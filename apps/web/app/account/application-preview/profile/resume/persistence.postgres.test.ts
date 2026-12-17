import { randomUUID } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { expect, it, vi } from "vitest";

import type { Database } from "@/server/db/client";
import * as schema from "../../../../../server/db/schema";
import { onboardingFixturePoolOptions } from "../../../onboarding/fixture-postgres";
import { resumeConsent, resumeRoute } from "./contract";
import { fixtureDocx, fixturePdf, fixtureSite } from "./fixtures";
import { createResumeHandlers } from "./http";

const fixture = vi.hoisted(() => ({ db: undefined as Database | undefined }));
vi.mock("@/server/db/client", () => ({ get db() { return fixture.db; } }));
vi.mock("@/server/db/schema", () => import("../../../../../server/db/schema"));

it.skipIf(process.env.KARERA_RUN_RESUME_STORE_TEST !== "1")(
  "stores exactly one current owner-only CV, rejects stale updates, and deletes on remove or account removal", async () => {
    // Reuse the project's hard loopback-only disposable DB safety check.
    const pool = new Pool({ ...onboardingFixturePoolOptions({
      ...process.env, KARERA_RUN_ONBOARDING_STORE_TEST: "1",
    }), max: 2, connectionTimeoutMillis: 3_000 });
    fixture.db = drizzle({ client: pool, schema });
    const persistence = await import("./persistence");
    const owner = randomUUID();
    const peer = randomUUID();
    const route = fixtureSite + resumeRoute;
    function upload(id: string, revision: string, name: string, bytes: Uint8Array) {
      return handlers.POST(new Request(route, { method: "POST", headers: {
        origin: fixtureSite, "content-type": "application/octet-stream", "x-fixture-owner": id, "x-karera-resume-consent": resumeConsent,
        "x-karera-resume-name": name, "x-karera-resume-revision": revision,
      }, body: new Uint8Array(bytes) }));
    }
    function download(id: string, revision: string) {
      return handlers.GET(new Request(route + "?revision=" + revision, { headers: { "x-fixture-owner": id } }));
    }
    function remove(id: string, revision: string) {
      return handlers.DELETE(new Request(route, { method: "DELETE", headers: {
        origin: fixtureSite, "x-fixture-owner": id, "x-karera-resume-revision": revision,
      } }));
    }
    const handlers = createResumeHandlers({
      enabled: persistence.resumeVaultEnabled, getUserId: async req => req.headers.get("x-fixture-owner"),
      trustedOrigins: () => [fixtureSite], read: persistence.readSavedResume, save: persistence.saveResume, remove: persistence.removeResume,
    });
    vi.stubEnv("KARERA_RESUME_VAULT", "1");
    try {
      expect((await pool.query("select relrowsecurity from pg_class where oid = 'candidate_resumes'::regclass")).rows)
        .toEqual([{ relrowsecurity: true }]);
      expect((await pool.query("select policyname from pg_policies where schemaname='public' and tablename='candidate_resumes'")).rows).toEqual([]);
      for (const id of [owner, peer]) {
        await pool.query('insert into "user" (id, email, name) values ($1, $2, $3)', [id, id + "@example.invalid", "Synthetic CV owner"]);
      }
      const first = await upload(owner, "none", "v1.pdf", fixturePdf);
      expect(first.status).toBe(201);
      const old = (await persistence.getSavedResumeMetadata(owner))!;
      expect(old).toMatchObject({ filename: "v1.pdf", size: fixturePdf.byteLength });
      expect(old).not.toHaveProperty("bytes");
      expect(await persistence.getSavedResumeMetadata(peer)).toBeNull();
      expect((await download(peer, old.id)).status).toBe(404);
      expect((await remove(peer, old.id)).status).toBe(409);
      expect((await upload(peer, old.id, "forged.docx", fixtureDocx)).status).toBe(409);
      expect((await upload(owner, "none", "second.docx", fixtureDocx)).status).toBe(409);
      expect((await upload(owner, old.id, "v2.docx", fixtureDocx)).status).toBe(201);
      const current = (await persistence.getSavedResumeMetadata(owner))!;
      expect(current.id).not.toBe(old.id);
      expect((await download(owner, old.id)).status).toBe(404);
      expect((await remove(owner, old.id)).status).toBe(409);
      expect((await upload(owner, old.id, "stale.pdf", fixturePdf)).status).toBe(409);
      const active = await download(owner, current.id);
      expect(active.headers.get("Content-Disposition")).toContain("attachment");
      expect(Buffer.from(await active.arrayBuffer())).toEqual(Buffer.from(fixtureDocx));
      expect((await remove(owner, current.id)).status).toBe(200);
      expect(await persistence.getSavedResumeMetadata(owner)).toBeNull();
      expect((await download(owner, current.id)).status).toBe(404);
      expect((await upload(owner, "none", "again.pdf", fixturePdf)).status).toBe(201);
      await pool.query('delete from "user" where id=$1', [owner]);
      expect(await persistence.getSavedResumeMetadata(owner)).toBeNull();
    } finally {
      vi.unstubAllEnvs();
      try { await pool.query('delete from "user" where id = ANY($1::text[])', [[owner, peer]]); }
      finally { await pool.end(); }
    }
  },
);
