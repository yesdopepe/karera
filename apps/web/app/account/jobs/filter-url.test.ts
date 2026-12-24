import { describe, expect, it } from "vitest";

import { filterQuery, readFilter } from "./filter-url";

const params = (query: string) => Object.fromEntries(new URLSearchParams(query));

describe("the jobs address", () => {
  it("survives a round trip", () => {
    const query = "?q=veri+m%C3%BChendisi&view=saved&work_mode=remote&language=tr";
    expect(filterQuery(readFilter(params(query)))).toBe(query);
    expect(filterQuery(readFilter({}))).toBe("");
  });

  it("opens links from onboarding and saved chats", () => {
    expect(readFilter(params("search=1&keyword=data+engineer&location=Istanbul")).text).toBe("data engineer Istanbul");
  });

  it("ignores values it does not know", () => {
    expect(readFilter({ view: "all'--", work_mode: "moon", seniority: ["mid", "senior"], q: "x".repeat(300) })).toEqual({ ...readFilter({}), text: "x".repeat(100) });
  });
});
