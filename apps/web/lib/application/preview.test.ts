import { describe, expect, it } from "vitest";

import { greenhouseFixture, sampleProfile, type FixtureField } from "./greenhouse-fixture";
import { previewApplication } from "./preview";

describe("Greenhouse fixture application preview", () => {
  it("maps only known profile values and reports every required blocker", () => {
    const result = previewApplication(greenhouseFixture.fields, sampleProfile);
    expect(result.ready).toBe(5);
    expect(result.requiredOutstanding).toBe(3);
    expect(result.rows.find((row) => row.id === "email")).toMatchObject({
      status: "ready", value: "ada.sample@example.com",
    });
    expect(result.rows.find((row) => row.id === "phone")).toMatchObject({ status: "missing" });
    expect(result.rows.find((row) => row.id === "resume")).toMatchObject({ status: "manual" });
    expect(result.rows.find((row) => row.id === "work_authorization")).not.toHaveProperty("value");
  });

  it("does not guess from display labels, inherited object keys, or changed types", () => {
    const fields = [
      { id: "unrecognized", label: "Email", required: true, kind: "email" },
      { id: "toString", label: "Some question", required: true, kind: "text" },
      { id: "email", label: "Email", required: true, kind: "text" },
    ] as const satisfies readonly FixtureField[];
    expect(previewApplication(fields, sampleProfile).rows.map((row) => row.status)).toEqual([
      "manual", "manual", "manual",
    ]);
  });

  it("marks absent required and optional values differently and trims known answers", () => {
    const result = previewApplication(greenhouseFixture.fields, {
      firstName: "  Ada  ", email: "not-an-address", portfolio: "javascript:alert(0)",
    });
    expect(result.rows.find((row) => row.id === "first_name")).toMatchObject({ value: "Ada" });
    expect(result.rows.find((row) => row.id === "email")).toMatchObject({ status: "missing" });
    expect(result.rows.find((row) => row.id === "portfolio_url")).toMatchObject({ status: "skipped" });
  });
});
