import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const web = fileURLToPath(new URL("../..", import.meta.url));
const checklist = readFileSync(join(web, "../../docs/SECURITY_CHECKLIST.md"), "utf8");

const sources = ["server", "worker", "app", "lib"].flatMap((folder) => readdirSync(join(web, folder), { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !/\.test\.|fixture|test-database/.test(join(entry.parentPath, entry.name)))
  .map((entry) => {
    const file = join(entry.parentPath, entry.name);
    return { path: relative(web, file).replaceAll("\\", "/"), code: readFileSync(file, "utf8") };
  });
const isClient = ({ code }: { code: string }) => /^\s*["']use client["']/.test(code);
/** Runs in the browser: marked as such, or only used by files that are. */
const inBrowser = sources.filter((file) => isClient(file) || ["app/account/campaigns/api.ts", "app/account/outreach/api.ts", "app/account/onboarding/save-cv.ts", "app/account/cv/saved-cv.ts", "app/account/applications/rpc.ts", "app/account/jobs/call.ts", "app/account/assistant/stream.ts"].includes(file.path));

/** Ways to reach another computer. Database connections go to one address from the settings. */
const network = [
  /(?<!typeof |[\w.$"'`-])fetch\b(?!\s*[:?"'`])/, /import \{[^}]*\bsafeFetch\b[^}]*\} from/, /import (?!type)[^;]*from "(?:node:(?:http|https|net|tls|dgram)|playwright)"/, /import\("@huggingface/,
];
const withoutComments = (code: string) => code.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, "");

it("lists every server file that reaches another computer in the security checklist", () => {
  const reaching = sources.filter((file) => !inBrowser.includes(file) && network.some((pattern) => pattern.test(withoutComments(file.code)))).map(({ path }) => path);
  expect(reaching.length).toBeGreaterThan(10);
  // A new one needs a row under "Where data goes": what is sent, and what limits the address.
  expect(reaching.filter((path) => !checklist.includes("`" + path + "`"))).toEqual([]);
});

it("lists every outside host the server names", () => {
  const hosts = new Set(sources.filter(({ path }) => path.startsWith("server/")).flatMap(({ code }) => [...code.matchAll(/https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/g)].map(([, host]) => host!)));
  const documents = ["docs.greenhouse.io", "github.com"];
  expect([...hosts].filter((host) => !documents.includes(host) && !host.startsWith("www.") && !checklist.includes(host)).sort()).toEqual([]);
});

it("keeps the browser on Karera's own address", () => {
  for (const { path, code } of inBrowser) {
    expect(/(?<![\w.$])fetch\(\s*["'`](?!\/)/.test(code), `${path} calls another site`).toBe(false);
    expect([...code.matchAll(/process\.env\.(\w+)/g)].map(([, name]) => name).filter((name) => !name!.startsWith("NEXT_PUBLIC_") && name !== "NODE_ENV"), path).toEqual([]);
  }
});

it("never sends server code or settings to the browser", () => {
  const byPath = new Map(sources.map((file) => [file.path, file]));
  const find = (from: string, target: string) => {
    const base = target.startsWith("@/") ? target.slice(2) : target.startsWith(".") ? join(from, "..", target).replaceAll("\\", "/") : null;
    return base === null ? undefined : [base, base + ".ts", base + ".tsx", base + "/index.ts"].map((name) => byPath.get(name)).find(Boolean);
  };
  // Follows value imports only. A type import leaves nothing behind.
  const seen = new Set<string>();
  const visit = (file: { path: string; code: string }, trail: string[]) => {
    if (seen.has(file.path) || /^\s*["']use server["']/.test(file.code)) return;
    seen.add(file.path);
    expect(/from "(?:pg|drizzle-orm[^"]*|pg-boss|better-auth|node:[^"]+|playwright)"/.test(file.code.replace(/import type [^;]+;/g, "")), [...trail, file.path].join(" -> ")).toBe(false);
    for (const [statement, target] of file.code.matchAll(/(?:import|export)\s+(?!type\b)[^;]*?from\s+"([^"]+)"/g)) {
      if (/^\w+\s*\{\s*(?:type\s+\w+\s*,?\s*)+\}/.test(statement)) continue;
      const next = find(file.path, target!);
      if (next) visit(next, [...trail, file.path]);
    }
  };
  sources.filter(isClient).forEach((file) => visit(file, []));
  expect(seen.size).toBeGreaterThan(20);
});

it("asks who is calling in every server action", () => {
  const actions = sources.filter(({ code }) => /^\s*["']use server["']/.test(code)).flatMap(({ path, code }) => {
    const parts = code.split(/^export (?=async function|const|function)/m).slice(1);
    return parts.map((body) => ({ name: path + "#" + (/(?:function|const)\s+(\w+)/.exec(body)?.[1] ?? "?"), body }));
  });
  expect(actions.length).toBeGreaterThan(5);
  expect(actions.filter(({ body }) => !/await getServerSession\(\)/.test(body)).map(({ name }) => name)).toEqual([]);
});

it("gives a model only instructions that were written before any request arrived", () => {
  const callers = sources.filter(({ path, code }) => path.startsWith("server/") && path !== "server/llm/client.ts" && /\.json\(\{[^}]*\binstructions\b/.test(code));
  expect(callers.length).toBeGreaterThan(5);
  for (const { path, code } of callers) {
    for (const [, given] of code.matchAll(/\.json\(\{[^}]*?\binstructions\b(?::\s*([^,\n}]+))?/g)) {
      const name = given?.trim() ?? "instructions";
      // A constant at the top of a file cannot contain anything from a page, a posting or a person.
      expect(new RegExp(`^(?:export )?const ${name}\\b`, "m").test(code) || new RegExp(`^import \\{[^}]*\\b${name}\\b`, "m").test(code), `${path}: ${name}`).toBe(true);
    }
  }
});
