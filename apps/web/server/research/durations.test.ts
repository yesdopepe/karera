import { describe, expect, it } from "vitest";

import { durationsIn } from "./durations";

const today = new Date("2026-12-24T10:00:00Z");

describe("durations in facts", () => {
  it.each([
    ["Backend Engineer at Kuzey Lojistik since July 2024", "2 years 5 months so far"],
    ["Backend Engineer, Jul 2024 – Present", "2 years 5 months so far"],
    ["Backend Engineer, 07/2024 - current", "2 years 5 months so far"],
    ["Temmuz 2024'ten beri Kuzey Lojistik'te backend geliştirici", "2 years 5 months so far"],
    ["Temmuz 2024’ten bu yana geliştirici", "2 years 5 months so far"],
    ["Yazılım mühendisi, Ağustos 2023 - günümüz", "3 years 4 months so far"],
    ["Stajyer, Şubat 2025 – Mayıs 2025", "3 months"],
    ["Analyst, January 2020 to March 2022", "2 years 2 months"],
    ["Analyst since December 2026", "less than a month so far"],
    ["Developer since 15 November 2025", "1 year 1 month so far"],
    ["Developer, 2024 - present", "2 to 3 years so far (the months are not known)"],
    ["Geliştirici, 2024 yılından beri", "2 to 3 years so far (the months are not known)"],
    ["Analyst, 2019-2022", "2 to 4 years (the months are not known)"],
    ["Intern, 2025 - 2026", "at most 2 years (the months are not known)"],
  ])("%s", (text, length) => {
    expect(durationsIn(text, today).map((found) => found.length)).toEqual([length]);
  });

  it.each([
    "Backend developer for two years at a delivery company", "Graduated in 2024", "Built a job queue that handles 40,000 deliveries a day",
    "Handled 2024 tickets", "Engineer from summer 2024", "Engineer since 2031", "Engineer, March 2022 - January 2020", "Version 07.2024.1 of the app", "Started in July 2024",
  ])("does not guess: %s", (text) => {
    expect(durationsIn(text, today)).toEqual([]);
  });

  it("keeps two periods apart and names each one", () => {
    expect(durationsIn("Data analyst Jan 2020 - Jan 2021, backend developer since March 2025", today)).toEqual([
      { period: "January 2020 to January 2021", length: "1 year" }, { period: "since March 2025", length: "1 year 9 months so far" },
    ]);
  });
});
