import type { FixtureField, PreviewProfile } from "./greenhouse-fixture";

export type FieldPreview = FixtureField & (
  | { status: "ready"; value: string }
  | { status: "missing" | "skipped" | "manual"; reason: string }
);

const mappings = {
  first_name: { source: "firstName", kind: "text" },
  last_name: { source: "lastName", kind: "text" },
  email: { source: "email", kind: "email" },
  phone: { source: "phone", kind: "text" },
  portfolio_url: { source: "portfolio", kind: "url" },
  project_summary: { source: "projectSummary", kind: "textarea" },
} as const satisfies Record<string, { source: keyof PreviewProfile; kind: FixtureField["kind"] }>;

function profileValue(value: string | undefined, kind: FixtureField["kind"]): string | null {
  const clean = value?.trim();
  if (!clean) return null;
  if (kind === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return null;
  if (kind === "url") {
    try {
      const url = new URL(clean);
      if (url.protocol !== "https:" || url.username || url.password) return null;
    } catch {
      return null;
    }
  }
  return clean;
}

export function previewApplication(
  fields: readonly FixtureField[],
  profile: PreviewProfile,
) {
  const rows = fields.map((field): FieldPreview => {
    // Match only field IDs from this adapter and confirm the input type.
    if (field.kind === "file") {
      return { ...field, status: "manual", reason: "Choose the file yourself. This preview does not upload documents." };
    }
    if (!Object.hasOwn(mappings, field.id)) {
      return { ...field, status: "manual", reason: "Review and answer this question yourself; Karera will not guess." };
    }
    const mapping = mappings[field.id as keyof typeof mappings];
    if (mapping.kind !== field.kind) {
      return { ...field, status: "manual", reason: "This field type does not match the fixture mapping." };
    }
    const value = profileValue(profile[mapping.source], field.kind);
    if (!value) {
      return {
        ...field,
        status: field.required ? "missing" : "skipped",
        reason: "No usable value in the sample profile.",
      };
    }
    return { ...field, status: "ready", value };
  });
  return {
    rows,
    ready: rows.filter((row) => row.status === "ready").length,
    requiredOutstanding: rows.filter((row) => row.required && row.status !== "ready").length,
  };
}
