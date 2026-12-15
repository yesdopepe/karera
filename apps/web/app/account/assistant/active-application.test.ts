import { describe, expect, it } from "vitest";
import { selectedApplication } from "./active-application";

const job = "5934d4a2-14d7-4056-a336-b470b60df581";

describe("selectedApplication", () => {
  it("identifies the exact scoped opening for each supported provider", () => {
    expect(selectedApplication({ review: "application", job: "8963786002" }))
      .toEqual({ provider: "Greenhouse", key: "greenhouse/8963786002", jobId: "8963786002" });
    expect(selectedApplication({ review: "application", board: "getmidas", job }))
      .toEqual({ provider: "Lever", key: `lever/getmidas/${job}`, board: "getmidas", jobId: job });
    expect(selectedApplication({ review: "application", board: "commencis", job })?.key)
      .not.toEqual(selectedApplication({ review: "application", board: "getmidas", job })?.key);
  });
  it("does not select an opening from search results or ambiguous input", () => {
    for (const params of [
      { review: "leads", search: "1", job: "8963786002" },
      { review: "application" },
      { review: ["application", "leads"], job: "8963786002" },
      { review: "application", job: ["8963786002", "8556658002"] },
      { review: "application", board: ["getmidas"], job },
      { review: "application", board: "foobar", job },
      { review: "application", board: "", job: "8963786002" },
    ]) expect(selectedApplication(params)).toBeNull();
  });
});
