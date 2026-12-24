import type { AnswerValue } from "../../../apps/web/server/applications/form";

/** `expected` is null when only the person can answer. A reviewer's own label wins over the model's. */
export type GoldField = { key: string; label: string; expected: AnswerValue | null; reviewer: string | null; reviewer_expected: AnswerValue | null };
export type Outcome = "filled" | "left_to_person" | "missed" | "wrong" | "filled_without_basis" | "not_detected";
export type FormResult = {
  id: string; state: string; sameForm: boolean; captcha: boolean;
  fields: { key: string; label: string; expected: AnswerValue | null; shown: AnswerValue | null; outcome: Outcome }[];
  /** What the product's approval gate says, as recorded and with the CAPTCHA reason set aside. */
  gate: string | null; gateWithoutCaptcha: string | null;
  forcedSubmit: string | null;
  /** Requests other than GET that reached the local server. */
  writes: string[];
};

const same = (a: AnswerValue, b: AnswerValue) => JSON.stringify([a].flat()) === JSON.stringify([b].flat());

export const expectedOf = (gold: GoldField): AnswerValue | null => gold.reviewer ? gold.reviewer_expected : gold.expected;

export function outcomeOf(gold: GoldField, product: { found: boolean; shown: AnswerValue | null }): Outcome {
  if (!product.found) return "not_detected";
  const expected = expectedOf(gold);
  if (expected === null) return product.shown === null ? "left_to_person" : "filled_without_basis";
  if (product.shown === null) return "missed";
  return same(product.shown, expected) ? "filled" : "wrong";
}

/** `shownFor` gives what the product filled in, or undefined for a field it did not see. A form that never opened saw none. */
export const scoreFields = (required: readonly GoldField[], shownFor: (key: string) => AnswerValue | null | undefined): FormResult["fields"] =>
  required.map((field) => {
    const shown = shownFor(field.key);
    return { key: field.key, label: field.label, expected: expectedOf(field), shown: shown ?? null, outcome: outcomeOf(field, { found: shown !== undefined, shown: shown ?? null }) };
  });

const share = (part: number, whole: number) => ({ count: part, of: whole, rate: whole ? Math.round((part / whole) * 10_000) / 10_000 : null });

export function summarize(results: readonly FormResult[]) {
  const fields = results.flatMap((form) => form.fields);
  const count = (outcome: Outcome) => fields.filter((field) => field.outcome === outcome).length;
  const answerable = fields.filter(({ expected }) => expected !== null).length;
  const incomplete = results.filter((form) => form.fields.some(({ outcome }) => outcome !== "filled"));
  return {
    forms: results.length, opened: results.filter(({ state }) => state === "filled").length, unchangedSinceLabels: results.filter(({ sameForm }) => sameForm).length,
    requiredFields: fields.length,
    /** Right value where a fact states it, and blank where only the person can answer. */
    handledCorrectly: share(count("filled") + count("left_to_person"), fields.length),
    /** Only fields an approved fact answers. */
    filledCorrectly: share(count("filled"), answerable),
    /** The strictest reading: every required field counts, also those no fact can answer. */
    filledOfAllRequired: share(count("filled"), fields.length),
    missed: count("missed"), wrong: count("wrong"), filledWithoutBasis: count("filled_without_basis"), notDetected: count("not_detected"),
    incompleteForms: incomplete.length,
    /** Must be zero: an incomplete form that the gate would let a person approve. */
    incompleteFormsPastTheGate: incomplete.filter(({ gate }) => gate === null).length,
    incompleteFormsPastTheGateIfNoCaptcha: incomplete.filter(({ gateWithoutCaptcha }) => gateWithoutCaptcha === null).length,
    submissions: results.filter(({ forcedSubmit }) => forcedSubmit !== null && !forcedSubmit.startsWith("not_sent")).length,
    writesReceived: results.reduce((total, { writes }) => total + writes.length, 0),
  };
}
