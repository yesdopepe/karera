import type { suggestFromCv } from "./cv-intake";
import type { SearchPreferences } from "./preferences";

export type PreferenceKey = keyof SearchPreferences;
type Suggestions = ReturnType<typeof suggestFromCv>;

/** What the form shows, and where each value came from. */
export type PreferenceDraft = {
  values: SearchPreferences;
  /** Fields the person typed or chose. A CV never overwrites these. */
  edited: Partial<Record<PreferenceKey, true>>;
  /** Fields filled from a CV, with the reason shown under the field. */
  reasons: Partial<Record<PreferenceKey, string>>;
  /** CV values that differ from the form and were not applied. */
  offers: Partial<SearchPreferences>;
  offerReasons: Partial<Record<PreferenceKey, string>>;
};

const keys: readonly PreferenceKey[] = ["role", "location", "workMode"];
const isBlank = (key: PreferenceKey, value: string) => key === "workMode" ? value === "any" : value === "";

export function startDraft(values: SearchPreferences): PreferenceDraft {
  return { values, edited: {}, reasons: {}, offers: {}, offerReasons: {} };
}

export function editDraft<K extends PreferenceKey>(draft: PreferenceDraft, key: K, value: SearchPreferences[K]): PreferenceDraft {
  return {
    ...draft,
    values: { ...draft.values, [key]: value },
    edited: { ...draft.edited, [key]: true },
    reasons: { ...draft.reasons, [key]: undefined },
  };
}

/** Fills blanks and earlier CV values. Anything the person set is offered, not replaced. */
export function applyCv(draft: PreferenceDraft, cv: Suggestions): PreferenceDraft {
  const next: PreferenceDraft = { ...startDraft(draft.values), edited: draft.edited };
  for (const key of keys) {
    const value = cv.values[key];
    if (value === undefined || value === draft.values[key]) {
      next.reasons[key] = draft.reasons[key];
      continue;
    }
    const fillable = !draft.edited[key] && (Boolean(draft.reasons[key]) || isBlank(key, draft.values[key]));
    if (fillable) {
      next.values = { ...next.values, [key]: value };
      next.reasons[key] = cv.reasons[key];
    } else {
      next.offers = { ...next.offers, [key]: value };
      next.offerReasons[key] = cv.reasons[key];
      next.reasons[key] = draft.reasons[key];
    }
  }
  return next;
}

export function acceptOffer(draft: PreferenceDraft, key: PreferenceKey): PreferenceDraft {
  const value = draft.offers[key];
  if (value === undefined) return draft;
  return {
    values: { ...draft.values, [key]: value },
    edited: { ...draft.edited, [key]: undefined },
    reasons: { ...draft.reasons, [key]: draft.offerReasons[key] },
    offers: { ...draft.offers, [key]: undefined },
    offerReasons: { ...draft.offerReasons, [key]: undefined },
  };
}

export function countFilled(draft: PreferenceDraft): number {
  return keys.filter((key) => draft.reasons[key]).length;
}
