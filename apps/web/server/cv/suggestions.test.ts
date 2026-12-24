import { describe, expect, it } from "vitest";

import { keepVerifiedRecords, type CandidateMemoryRecord } from "./proposal";
import { maxSuggestions, suggestedFacts } from "./suggestions";

const cv = `Backend Engineer, Kuzey Lojistik
Jul 2024 – Present
• Built the shipment tracking API in TypeScript,
used by 40 internal users.
• Reach me at elif@example.com for the demo.
Intern, Mavi Yazılım Jun 2023 – Sep 2023
Job queue. A small queue with retries
Bilgisayar Mühendisliği (Lisans), Örnek Üniversitesi 2020 – 2024
MSc Statistics, Example College 2024 – 2190
Tools: Docker, Git`;
const source = { documentRevision: "08eae656-376f-4f8a-9026-ab756e3a0a74", blocks: [{ id: "b1", text: cv }] };
const cite = <T extends string>(value: T, quote: string = value) => ({ value, evidence: { blockId: "b1", quote } });
const line = (quote: string) => ({ blockId: "b1", quote });
const job: CandidateMemoryRecord = {
  kind: "experience", role: cite("Backend Engineer"), employer: cite("Kuzey Lojistik"), start: cite("2024-07", "Jul 2024"), end: cite("present", "Present"),
  highlights: [line("Built the shipment tracking API in TypeScript, used by 40 internal users.")],
};
const facts = (...records: CandidateMemoryRecord[]) => suggestedFacts(keepVerifiedRecords(source, records));

describe("facts suggested from a CV", () => {
  it("makes one line per fact, in the CV's own words, with the passage it came from", () => {
    expect(facts(job)).toEqual([
      { kind: "experience", text: "Backend Engineer, Kuzey Lojistik (Jul 2024 – Present)", quote: "Backend Engineer … Kuzey Lojistik … Jul 2024 … Present", currentRole: "Backend Engineer" },
      { kind: "experience", text: "Kuzey Lojistik: Built the shipment tracking API in TypeScript, used by 40 internal users.", quote: "Built the shipment tracking API in TypeScript, used by 40 internal users." },
    ]);
  });

  it("keeps both ends of a range inside one year and calls only an ongoing job current", () => {
    const range = "Jun 2023 – Sep 2023";
    expect(facts({ kind: "experience", role: cite("Intern"), employer: cite("Mavi Yazılım"), start: cite("2023-06", range), end: cite("2023-09", range) }))
      .toEqual([{ kind: "experience", text: "Intern, Mavi Yazılım (Jun 2023 – Sep 2023)", quote: "Intern … Mavi Yazılım … Jun 2023 – Sep 2023" }]);
  });

  it("never shows a degree as finished when its end is in the future", () => {
    expect(facts({ kind: "education", qualification: cite("MSc Statistics"), institution: cite("Example College"), start: cite("2024", "2024 – 2190"), end: { value: "2099", evidence: line("2024 – 2190") } as never })[0]?.text)
      .toBe("MSc Statistics, Example College (2024 –)");
  });

  it("writes Turkish degrees and groups of skills the way people do", () => {
    expect(facts(
      { kind: "education", qualification: cite("Lisans"), field: cite("Bilgisayar Mühendisliği"), institution: cite("Örnek Üniversitesi"), end: cite("2024", "2020 – 2024") },
      { kind: "skill", name: cite("Tools", "Tools: Docker, Git") },
    ).map(({ text }) => text)).toEqual(["Docker, Git", "Bilgisayar Mühendisliği (Lisans), Örnek Üniversitesi (2024)"]);
  });

  it("does not take the title of a section for a skill", () => {
    const blocks = [{ id: "b1", text: "Technical skills\nLanguages\nBECERİLER\nGo" }];
    const skills = ["Technical skills", "Languages", "BECERİLER", "Go"].map((name): CandidateMemoryRecord => ({ kind: "skill", name: cite(name) }));
    expect(suggestedFacts(keepVerifiedRecords({ ...source, blocks }, skills)).map(({ text }) => text)).toEqual(["Go"]);
  });

  it("drops a line with contact details and shows at most 15, jobs before details", () => {
    expect(facts({ ...job, highlights: [line("Reach me at elif@example.com for the demo.")] })).toHaveLength(1);
    const many = "ABCDEFGHIJKL".split("").map((letter): CandidateMemoryRecord => ({ kind: "experience", role: cite("Engineer " + letter), employer: cite("Company " + letter), highlights: [line("Wrote " + letter), line("Ran " + letter)] }));
    const text = "ABCDEFGHIJKL".split("").map((letter) => `Engineer ${letter}, Company ${letter}\nWrote ${letter}\nRan ${letter}`).join("\n");
    const found = suggestedFacts(keepVerifiedRecords({ ...source, blocks: [{ id: "b1", text }] }, many));
    expect(found).toHaveLength(maxSuggestions);
    expect(found.filter(({ text: words }) => words.startsWith("Engineer"))).toHaveLength(12);
  });
});

describe("what does not match the CV", () => {
  const texts = (...records: CandidateMemoryRecord[]) => facts(...records).map(({ text }) => text);
  it("drops an invented record and keeps the others", () => {
    expect(texts(job, { kind: "experience", role: cite("CTO"), employer: cite("Example Bank") }, { kind: "skill", name: cite("Rust", "Tools: Docker, Git") })).toEqual(facts(job).map(({ text }) => text));
  });
  it("drops a wrong date or highlight and keeps the job", () => {
    expect(texts({ ...job, start: cite("2014", "Jul 2024"), highlights: [line("Led a team of 50 people")] })).toEqual(["Backend Engineer, Kuzey Lojistik"]);
  });
  it("does not repeat a job", () => expect(texts(job, job)).toHaveLength(2));
});
