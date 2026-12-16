import { z } from "zod";

const searchTerm = z.string().max(80)
  .regex(/^[\p{L}\p{M}\p{N}\p{Zs}.'’(),&+/#·-]*$/u)
  .transform((value) => value.trim());

export const searchPreferencesSchema = z.object({
  role: searchTerm,
  location: searchTerm,
  workMode: z.enum(["any", "remote", "hybrid", "onsite"]),
}).strict();

export type SearchPreferences = z.infer<typeof searchPreferencesSchema>;
export const blankSearchPreferences: SearchPreferences = Object.freeze({ role: "", location: "", workMode: "any" });

const roleFields = ["role", "location", "workMode"] as const;
const confirmation = "REMOVE_SEARCH_PREFERENCES";
const actionField = /^\$ACTION_(?:ID_|REF_|KEY$|\d+:)/;

function readExactForm(formData: FormData, names: readonly string[]) {
  const values: Record<string, string> = Object.create(null);
  for (const [name, value] of formData) {
    // React includes internal server-action routing metadata in native forms.
    if (actionField.test(name)) continue;
    if (!names.includes(name) || typeof value !== "string" || Object.hasOwn(values, name)) return null;
    values[name] = value;
  }
  return names.every((name) => Object.hasOwn(values, name)) ? values : null;
}

export function parseSearchPreferencesForm(formData: FormData): SearchPreferences | null {
  const result = searchPreferencesSchema.safeParse(readExactForm(formData, roleFields));
  return result.success ? result.data : null;
}

export function hasSearchPreferencesRemovalConfirmation(formData: FormData): boolean {
  return readExactForm(formData, ["confirmation"])?.confirmation === confirmation;
}
