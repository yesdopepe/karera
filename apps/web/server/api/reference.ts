import { openApiDocument } from "./document";

type Schema = {
  $ref?: string; type?: string | string[]; format?: string; description?: string; enum?: unknown[]; default?: unknown;
  items?: Schema; properties?: Record<string, Schema>; anyOf?: Schema[]; oneOf?: Schema[]; required?: string[];
};
export type Field = { name: string; kind: string; note: string | null; required: boolean };
export type Endpoint = { id: string; method: string; path: string; summary: string; description: string; needsSession: boolean; inputs: Field[]; outputs: Field[] };

const nullable = (schema: Schema) => (Array.isArray(schema.type) && schema.type.includes("null")) || Boolean((schema.anyOf ?? schema.oneOf)?.some(({ type }) => type === "null"));
const solid = (schema: Schema): Schema => (schema.anyOf ?? schema.oneOf)?.find(({ type }) => type !== "null") ?? schema;

/** "list of text", "date and time or empty", "one of: draft, active". */
function kindOf(schema: Schema): string {
  const inner = solid(schema);
  const type = Array.isArray(inner.type) ? inner.type.find((item) => item !== "null") : inner.type;
  const values = inner.enum?.filter((value) => value !== null);
  const kind = values ? "one of: " + values.join(", ")
    : type === "array" ? "list of " + (solid(inner.items ?? {}).type === "object" ? "records" : kindOf(inner.items ?? {}))
      : type === "object" ? "record" : type === "string" ? inner.format === "date-time" ? "date and time" : inner.format === "uuid" ? "id" : "text"
        : type === "integer" ? "whole number" : type === "boolean" ? "true or false" : type ?? "value";
  return nullable(schema) ? kind + ", or null" : kind;
}

/** One line for each field. A record inside a record is written as "jobs.title". */
function fieldsOf(schema: Schema, prefix = ""): Field[] {
  const inner = solid(schema);
  if (inner.items) return fieldsOf(inner.items, prefix);
  return Object.entries(inner.properties ?? {}).flatMap(([name, value]) => [
    { name: prefix + name, kind: kindOf(value), note: value.description ?? solid(value).description ?? null, required: inner.required?.includes(name) ?? false },
    ...fieldsOf(value, prefix + name + "."),
  ]);
}

type Operation = {
  operationId?: string; summary?: string; description?: string; tags?: string[]; security?: unknown[];
  parameters?: { name: string; required?: boolean; description?: string; schema?: Schema }[];
  responses?: Record<string, { content?: Record<string, { schema?: Schema }> }>;
};

/** The same document as /api/openapi.json, arranged for reading. */
export function apiReference(origin: string) {
  const document = openApiDocument(origin);
  const endpoints = Object.entries(document.paths ?? {}).flatMap(([path, methods]) => Object.entries(methods as Record<string, Operation>).map(([method, operation]) => {
    const answer = operation.responses?.["200"]?.content?.["application/json"]?.schema ?? {};
    return {
      tag: operation.tags?.[0] ?? "", id: operation.operationId ?? path, method: method.toUpperCase(), path,
      summary: operation.summary ?? path, description: operation.description ?? "", needsSession: Boolean(operation.security?.length),
      inputs: (operation.parameters ?? []).map(({ name, required, description, schema }) => ({
        name, required: Boolean(required), note: [description ?? schema?.description, schema?.default === undefined ? null : `Default: ${String(schema.default) || "empty"}.`].filter(Boolean).join(" ") || null,
        kind: kindOf(schema ?? {}),
      })),
      outputs: fieldsOf(answer),
    } satisfies Endpoint & { tag: string };
  }));
  return {
    title: document.info.title, version: document.info.version, description: document.info.description ?? "", base: origin + "/api/v1",
    groups: (document.tags ?? []).map(({ name }) => ({ name, endpoints: endpoints.filter(({ tag }) => tag === name) })).filter((group) => group.endpoints.length),
  };
}
