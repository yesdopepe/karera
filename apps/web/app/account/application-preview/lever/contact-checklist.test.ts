import { describe, expect, it } from "vitest";

import { buildLeverContactChecklist } from "./contact-checklist";

describe("Lever generic contact checklist", () => {
  it("uses only valid approved facts and marks no employer requirements", () => {
    expect(buildLeverContactChecklist({ firstName: "  Yara ", lastName: " Öztürk ",
      email: "yara@example.invalid", phone: " +90 (555) 123 45 67 " })).toEqual([
      { id: "name", label: "Full name", value: "Yara Öztürk" },
      { id: "email", label: "Email", value: "yara@example.invalid" },
      { id: "phone", label: "Phone", value: "+90 (555) 123 45 67" },
    ]);
  });

  it("does not make up unknown or invalid contact facts", () => {
    expect(buildLeverContactChecklist(null).map(({ value }) => value)).toEqual([null, null, null]);
    expect(buildLeverContactChecklist({ firstName: "Yara", lastName: "", phone: "not a phone", email: "broken" })
      .map(({ value }) => value)).toEqual([null, null, null]);
  });
});
