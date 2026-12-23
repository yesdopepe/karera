import type { Locator, Page } from "playwright";

import { countryKey } from "../answers";
import type { AnswerValue, FormField } from "../form";
import { normalizeText } from "../questions";

export const byId = (id: string) => `[id="${id.replace(/["\\]/g, "\\$&")}"]`;
export const byName = (name: string) => `[name="${name.replace(/["\\]/g, "\\$&")}"]`;
export const tidy = (value: string) => value.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim();

/** Picks a search result. The person sees the exact result before approving, so first place wins a tie. */
export function matchLookup(options: readonly string[], value: string): number {
  const exact = options.findIndex((option) => normalizeText(option) === normalizeText(value));
  if (exact >= 0) return exact;
  const parts = value.split(",").map((part) => part.trim()).filter(Boolean);
  const country = parts.length > 1 ? countryKey(parts.at(-1)!) : null;
  return options.findIndex((option) => {
    const found = option.split(",").map((part) => part.trim()).filter(Boolean);
    return found.length > 1 && normalizeText(found[0]!) === normalizeText(parts[0] ?? "")
      && (country === null || countryKey(found.at(-1)!) === country);
  });
}

/** Whether the page shows the approved answer, allowing for a phone number the form reformats. */
export function sameAnswer(field: FormField, shown: AnswerValue | null, expected: AnswerValue): boolean {
  if (shown === null) return false;
  if (Array.isArray(expected)) {
    return Array.isArray(shown) && shown.length === expected.length && expected.every((item) => shown.includes(item));
  }
  if (Array.isArray(shown)) return false;
  if (field.kind === "phone") {
    const digits = (text: string) => text.replace(/\D/g, "").replace(/^0+/, "");
    const [a, b] = [digits(shown), digits(expected)];
    return a.length >= 6 && (a.endsWith(b) || b.endsWith(a));
  }
  const text = (item: string) => item.replace(/\r\n?/g, "\n").trim();
  return text(shown) === text(expected);
}

export async function fillText(control: Locator, value: string): Promise<string> {
  await control.fill(value);
  await control.blur();
  return control.inputValue();
}

export const passwordField = (page: Page): Locator => page.locator("input[type=password]");
