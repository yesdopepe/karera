// Measures the signed-in product on this computer with invented people and jobs. Everything it starts is thrown away.
//   cd apps/web && npx tsx ../../evaluation/load/product-run.mts          needs a production build
//   --k6    uses k6 and product.js instead of product.mjs
//   --dev   uses the development server. This only shows that the scenario works; its times mean nothing.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import { localDatabaseUrl } from "../../apps/web/scripts/local-database-url";
import { startLocalDatabase } from "../../apps/web/scripts/local-database";
import { measure, visitor } from "./product.mjs";

const { values } = parseArgs({ options: { dev: { type: "boolean", default: false }, k6: { type: "boolean", default: false }, output: { type: "string" } } });
const jobCount = 5_000;
const campaignsPerPerson = 20;
const ports = { database: 39175, web: 39176, preference: 39178 };
const origin = `http://127.0.0.1:${ports.web}`;
const webDir = fileURLToPath(new URL("../../apps/web/", import.meta.url));
const budget = JSON.parse(await readFile(new URL("product-budget.json", import.meta.url), "utf8")) as { people: number; rounds: number; maxP95Ms: Record<string, number> };
if (!values.dev && !existsSync(webDir + ".next/BUILD_ID")) throw new Error("Make a production build first, or use --dev to only try the scenario.");

// Empty values also keep Next.js from reading real keys out of an .env file.
const noKeys = Object.fromEntries(["KARERA_ASSISTANT_TOGETHER_API_KEY", "KARERA_HUNTER_API_KEY", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET",
  "DATABASE_MIGRATION_URL", "DATABASE_SSL_CA_BASE64", "KARERA_DELIVERY_MODE", "AUTH_TRUSTED_ORIGINS", "AUTH_TRUSTED_IP_HEADER"].map((name) => [name, ""]));
Object.assign(process.env, noKeys, {
  DATABASE_URL: localDatabaseUrl(ports.database, "karera_eval"), DATABASE_MAX_CONNECTIONS: "8", BETTER_AUTH_URL: origin, NEXT_PUBLIC_APP_URL: origin,
  BETTER_AUTH_SECRET: randomBytes(32).toString("hex"), PREFERENCE_SERVICE_URL: `http://127.0.0.1:${ports.preference}`, NEXT_TELEMETRY_DISABLED: "1",
});

async function seed() {
  const { migrateDatabase } = await import("../../apps/web/server/db/migrate");
  await migrateDatabase();
  const { db, pool } = await import("../../apps/web/server/db/client");
  const schema = await import("../../apps/web/server/db/schema");
  const { auth } = await import("../../apps/web/server/auth/index");
  const { storeFeed } = await import("../../apps/web/server/jobs/store");
  const { extractionVersion } = await import("../../apps/web/server/jobs/extract");
  const { vocabulary } = await import("../../apps/web/server/jobs/vocabulary");
  const { seedDraft } = await import("../../apps/web/server/campaigns/test-fixtures/seed");

  const { rows: [board] } = await pool.query<{ id: string }>("insert into job_boards (provider, slug, company) values ('lever', 'load-example', 'Example Load') returning id");
  const cities = ["Istanbul", "Ankara", "Berlin", "London", "Toronto"];
  const titles = ["Software Engineer", "Data Engineer", "Product Designer", "Data Analyst", "Platform Engineer", "Account Manager"];
  const postings = Array.from({ length: jobCount }, (_, index) => ({
    sourceJobId: "load-example:" + randomUUID(), url: "https://jobs.example.com/" + index, postedAt: new Date(Date.UTC(2026, 10, 1) + index * 60_000).toISOString(),
    contentHash: randomUUID(),
    content: { company: "Example Load", title: titles[index % titles.length]!, location: cities[index % cities.length]!, department: null, team: null, commitment: null, workplaceType: null,
      description: "An invented posting. ".repeat(150) },
  }));
  await storeFeed(db, board!.id, { status: "ok", endpoint: "https://jobs.example.com", fetchedAt: new Date().toISOString(), postings, listedIds: postings.map(({ sourceJobId }) => sourceJobId), rejected: 0 });
  const names = Object.keys(vocabulary) as (keyof typeof vocabulary)[];
  // Every value appears, and the facts of one job are not all from the same position of their lists.
  await pool.query(`insert into job_features (job_version_id, extraction_version, model, status, ${names.join(", ")}, language)
    select current_version_id, $1, 'invented', 'ok', ${names.map((_, index) => `($${index + 2}::text[])[1 + (get_byte(uuid_send(id), ${index}) % cardinality($${index + 2}::text[]))]`).join(", ")}, 'en' from jobs`,
  [extractionVersion, ...names.map((name) => Object.keys(vocabulary[name].values))]);

  const people = [];
  const { password: hasher } = await auth.$context;
  // The last person only warms the routes up.
  for (let index = 0; index <= budget.people; index += 1) {
    const person = { email: `load-${randomUUID()}@example.invalid`, password: randomBytes(18).toString("base64url"), label: `Load campaign ${randomUUID()}`, campaigns: campaignsPerPerson };
    const id = randomUUID();
    await db.insert(schema.user).values({ id, name: "Load Example", email: person.email });
    await db.insert(schema.account).values({ id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: await hasher.hash(person.password) });
    for (let campaign = 0; campaign < campaignsPerPerson; campaign += 1) {
      await seedDraft(db, id, [1, 2, 3].map((number) => ({ email: `person-${number}-${randomUUID()}@example.com` })), { name: person.label });
    }
    people.push(person);
  }
  await pool.query("analyze");
  return { people, pool, allowSignIns: () => db.delete(schema.rateLimit) };
}

const started: ChildProcess[] = [];
let database: Awaited<ReturnType<typeof startLocalDatabase>> | undefined;
let closePool: () => Promise<unknown> = () => Promise.resolve();
const work = await mkdtemp(join(tmpdir(), "karera-load-"));

async function start(command: string, args: string[], cwd: string, ready: string) {
  if (await fetch(ready).then(() => true, () => false)) throw new Error("Something else already answers at " + ready);
  const child = spawn(command, args, { cwd, windowsHide: true, stdio: ["ignore", "ignore", "inherit"] });
  started.push(child);
  for (const end = Date.now() + 180_000; Date.now() < end;) {
    if (child.exitCode !== null) throw new Error(`${command} stopped with code ${child.exitCode}`);
    if (await fetch(ready, { signal: AbortSignal.timeout(60_000) }).then(({ ok }) => ok, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error("No answer from " + ready);
}

try {
  database = await startLocalDatabase({ port: ports.database, databases: ["karera_eval"], directory: join(work, "db") });
  const { people, pool, allowSignIns } = await seed();
  closePool = () => pool.end();
  await start(process.env.KARERA_PYTHON || (process.platform === "win32" ? "python" : "python3"),
    ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", String(ports.preference), "--no-access-log", "--log-level", "warning"],
    fileURLToPath(new URL("../../services/preference-service/", import.meta.url)), `http://127.0.0.1:${ports.preference}/health`);
  await start(process.execPath, ["node_modules/next/dist/bin/next", values.dev ? "dev" : "start", "--hostname", "127.0.0.1", "--port", String(ports.web)], webDir, origin + "/api/ready");

  const problems: string[] = [];
  const warmUp = visitor(origin, people.at(-1)!, { timeoutMs: 120_000, time: () => undefined, fail: (what: string) => problems.push(what) });
  await warmUp.signIn();
  await warmUp.round(0);
  if (problems.length) throw new Error("The scenario does not work here: " + problems.join("; "));
  // Eight sign-ins a minute are allowed, and the warm-up used one.
  await allowSignIns();

  if (values.k6) {
    const file = join(work, "people.json");
    await writeFile(file, JSON.stringify({ origin, people }));
    const { PATH, SYSTEMROOT } = process.env;
    const run = spawnSync("k6", ["run", "--no-usage-report", "--summary-time-unit=ms", fileURLToPath(new URL("product.js", import.meta.url))],
      { stdio: "inherit", env: { PATH, SYSTEMROOT, KARERA_DISPOSABLE_LOAD: "1", KARERA_LOAD_PEOPLE: file } as unknown as NodeJS.ProcessEnv });
    if (run.error) throw run.error;
    process.exitCode = run.status ?? 1;
  } else {
    const result = {
      scenario: "karera-product/v1", ranAt: new Date().toISOString(), server: values.dev ? "development, times mean nothing" : "production build",
      computer: { system: process.platform, processors: cpus().length, node: process.version }, people: budget.people, rounds: budget.rounds, jobs: jobCount, campaignsPerPerson,
      ...await measure({ origin, people, budget }),
    };
    const text = JSON.stringify(result, null, 2) + "\n";
    if (values.output) await writeFile(values.output, text);
    console.log(text);
    process.exitCode = result.passed ? 0 : 1;
  }
} finally {
  for (const child of started.reverse()) {
    if (child.exitCode !== null || child.pid === undefined) continue;
    const ended = new Promise((resolve) => child.once("exit", resolve));
    // Next.js starts helpers of its own, which Windows does not end with their parent.
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true }); else child.kill("SIGTERM");
    await ended;
  }
  await closePool();
  await database?.stop();
  await rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
