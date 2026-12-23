import { describe, expect, it } from "vitest";

import { searchMessage } from "../assistant/search-message";
import { jobsHref } from "./jobs-href";
import { acceptOffer, applyCv, countFilled, editDraft, startDraft } from "./preference-draft";
import { blankSearchPreferences } from "./preferences";

const cv = {
  values: { role: "Data Engineer", location: "Istanbul", workMode: "hybrid" as const },
  reasons: { role: "role reason", location: "location reason", workMode: "mode reason" },
};

describe("filling preferences from a CV", () => {
  it("fills blanks and says where each value came from", () => {
    const draft = applyCv(startDraft(blankSearchPreferences), cv);
    expect(draft.values).toEqual({ role: "Data Engineer", location: "Istanbul", workMode: "hybrid" });
    expect(draft.reasons.role).toBe("role reason");
    expect(countFilled(draft)).toBe(3);
  });

  it("offers, but never applies, a value over something the person typed", () => {
    const typed = editDraft(startDraft(blankSearchPreferences), "role", "Product manager");
    const draft = applyCv(typed, cv);
    expect(draft.values.role).toBe("Product manager");
    expect(draft.offers.role).toBe("Data Engineer");
    expect(acceptOffer(draft, "role").values.role).toBe("Data Engineer");
    expect(acceptOffer(draft, "role").offers.role).toBeUndefined();
  });

  it("keeps a field the person cleared on purpose", () => {
    const cleared = editDraft(applyCv(startDraft(blankSearchPreferences), cv), "location", "");
    expect(applyCv(cleared, cv).values.location).toBe("");
  });

  it("does not replace saved preferences without a choice", () => {
    const draft = applyCv(startDraft({ role: "Designer", location: "Berlin", workMode: "remote" }), cv);
    expect(draft.values).toEqual({ role: "Designer", location: "Berlin", workMode: "remote" });
    expect(draft.offers).toEqual(cv.values);
  });

  it("lets a second CV replace what the first one filled, but not edits", () => {
    const first = applyCv(startDraft(blankSearchPreferences), cv);
    const edited = editDraft(first, "location", "Ankara");
    const second = applyCv(edited, { values: { role: "ML Engineer", location: "Berlin" }, reasons: { role: "new reason" } });
    expect(second.values).toEqual({ role: "ML Engineer", location: "Ankara", workMode: "hybrid" });
    expect(second.reasons.role).toBe("new reason");
    expect(second.offers.location).toBe("Berlin");
  });
});

describe("using saved preferences", () => {
  it("opens Jobs with the search already run", () => {
    expect(jobsHref({ role: "C++ & data", location: "İzmir", workMode: "any" })).toBe("/account/jobs?search=1&keyword=C%2B%2B+%26+data&location=%C4%B0zmir");
    expect(jobsHref({ role: "", location: "", workMode: "remote" })).toBe("/account/jobs?search=1&location=remote");
    expect(jobsHref(blankSearchPreferences)).toBe("/account/jobs");
  });

  it("writes the first chat message", () => {
    expect(searchMessage({ role: "Data Engineer", location: "Istanbul", workMode: "any" })).toBe("Find data engineer jobs in Istanbul");
    expect(searchMessage({ role: "AI Engineer", location: "", workMode: "remote" })).toBe("Find remote AI engineer jobs");
    expect(searchMessage({ role: "", location: "Istanbul", workMode: "any" })).toBeNull();
  });
});
