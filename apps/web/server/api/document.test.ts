import { beforeAll, expect, it, vi } from "vitest";

type Schema = { $ref?: string; type?: string | string[]; properties?: Record<string, Schema>; [key: string]: unknown };
type Operation = {
  operationId?: string; summary?: string; description?: string; tags?: string[]; security?: Record<string, string[]>[];
  parameters?: { name: string; in: string; required?: boolean; schema?: Schema }[];
  responses: Record<string, { description?: string; content?: Record<string, { schema?: Schema }> }>;
};

let document: { openapi: string; info: { version: string }; servers: { url: string }[]; tags: { name: string }[]; paths: Record<string, Record<string, Operation>>; components: Record<string, Record<string, unknown>> };
let operations: { at: string; path: string; operation: Operation }[];

beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", "postgresql://nobody@127.0.0.1:1/none");
  vi.stubEnv("BETTER_AUTH_SECRET", "document-test-only-not-a-real-secret");
  const { openApiDocument } = await import("./document");
  // As a program receives it.
  document = JSON.parse(JSON.stringify(openApiDocument("https://karera.example.com"))) as typeof document;
  operations = Object.entries(document.paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, operation]) => ({ at: `${method} ${path}`, path, operation })));
}, 60_000);

it("describes every operation completely", () => {
  expect(document.openapi).toMatch(/^3\.1\./);
  expect(document.servers).toEqual([{ url: "https://karera.example.com/api/v1" }]);
  expect(operations.length).toBeGreaterThanOrEqual(9);
  expect(new Set(operations.map(({ operation }) => operation.operationId)).size).toBe(operations.length);
  const tags = document.tags.map(({ name }) => name);
  for (const { at, path, operation } of operations) {
    expect(operation.summary && operation.description, at).toBeTruthy();
    expect(operation.tags?.every((tag) => tags.includes(tag)), at).toBe(true);
    expect(Object.keys(operation.responses["200"]?.content?.["application/json"]?.schema ?? {}).length, at + " has no answer").toBeGreaterThan(0);
    const named = [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => name);
    expect(operation.parameters?.filter((item) => item.in === "path").map(({ name }) => name) ?? [], at).toEqual(named);
    expect(operation.parameters?.every((item) => item.schema && (item.in !== "path" || item.required)) ?? true, at).toBe(true);
  }
});

it("asks for a session everywhere except the service check", () => {
  expect(Object.keys(document.components.securitySchemes ?? {})).toEqual(["session"]);
  expect(operations.filter(({ operation }) => !operation.security?.some((item) => "session" in item)).map(({ at }) => at)).toEqual(["get /health"]);
});

it("points only at definitions that exist", () => {
  const refs = new Set([...JSON.stringify(document).matchAll(/"\$ref":"([^"]+)"/g)].map(([, ref]) => ref!));
  expect(refs.size).toBeGreaterThan(0);
  for (const ref of refs) {
    const found = ref.replace(/^#\//, "").split("/").reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key.replaceAll("~1", "/").replaceAll("~0", "~")], document);
    expect(found, ref).toBeDefined();
  }
});

it("offers nothing that sends, submits or approves", () => {
  expect(operations.filter(({ at }) => !at.startsWith("get ")).map(({ at }) => at)).toEqual(["delete /account/sessions/{sessionId}"]);
});
