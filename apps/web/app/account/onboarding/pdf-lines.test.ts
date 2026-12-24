import { describe, expect, it } from "vitest";

import { isDateLine, pdfPageText } from "./pdf-lines";

const run = (text: string, x: number, y: number) => ({ text, x, y });

describe("the text of a PDF page", () => {
  it("puts dates from the right edge behind their own job", () => {
    expect(pdfPageText([
      run("Jul 2024 – Present", 480, 600), run("2020 – 2024", 480, 300), run("Elif Demir", 50, 760),
      run("Backend Engineer, Kuzey Lojistik", 50, 601), run("Built an API.", 60, 580), run("BSc Computer Engineering", 50, 300),
    ])).toBe("Elif Demir\nBackend Engineer, Kuzey Lojistik  Jul 2024 – Present\nBuilt an API.\nBSc Computer Engineering  2020 – 2024");
  });

  it("leaves columns and dates without a neighbour on the left as they are", () => {
    const runs = [run("Skills", 50, 600), run("2019 – 2021", 200, 500), run("Analyst", 300, 500), run("Experience", 200, 600)];
    expect(pdfPageText(runs)).toBe("Skills\n2019 – 2021\nAnalyst\nExperience");
  });

  it("knows a line of dates in English and Turkish", () => {
    for (const line of ["Jul 2024 – Present", "2020 – 2024", "09/2018 - 02/2022", "Mart 2022 – Günümüz", "(2019)"]) expect(isDateLine(line)).toBe(true);
    for (const line of ["Elif Demir", "Engineer 2024", "2024 Example Award winner", "Built 2000 tests"]) expect(isDateLine(line)).toBe(false);
  });
});
