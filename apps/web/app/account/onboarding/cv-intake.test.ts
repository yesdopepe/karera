import { describe, expect, it } from "vitest";

import { cvDocumentMaxBytes, cvFileAccept, cvTextMaxCharacters, readCvText, suggestFromCv } from "./cv-intake";

describe("CV preferences are explicit or clearly labeled suggestions", () => {
  it("recognizes controlled role, known location, and exact work mode from explicit preferences", () => {
    const result = suggestFromCv([
      "Synthetic Candidate", "Senior Software Engineer", "Address: Ankara", "Email: private@example.invalid",
      "Preferred role: Data Engineer", "**Preferred location:** Berlin, Germany",
      "Preferred work arrangement: Hybrid", "Salary expectation: 1234", "Nationality: Sample",
    ].join("\n"));
    expect(result.values).toEqual({ role: "Data Engineer", location: "Berlin, Germany", workMode: "hybrid" });
    expect(result.reasons.role).toContain("listed as your target role");
    expect(JSON.stringify(result)).not.toMatch(/private@|Candidate|Ankara|1234|Nationality/);
  });

  it("suggests a clearly stated historical title but never adopts contact or past work settings", () => {
    const result = suggestFromCv([
      "Aylin Example", "Senior Data Engineer", "private@example.invalid | Istanbul | +00 123 456",
      "Professional Experience", "Senior Data Engineer | Synthetic Studio (Remote) | 2022 – Present",
      "Location: Istanbul", "Work mode: Remote", "Education", "Bachelor of Science",
    ].join("\n"));
    expect(result.values).toEqual({ role: "Senior Data Engineer" });
    expect(result.reasons.role).toContain("a job title you have held");
    expect(suggestFromCv("Experience\nData Engineer | 2022 – Present").values).toEqual({ role: "Data Engineer" });
  });

  it("reads the title from a one-line header, and older jobs do not cancel it", () => {
    const cv = "Elif Demir\nBackend Engineer · Istanbul, Türkiye · elif@example.com\nExperience\nSoftware Engineering Intern · Example · 2023 - 2024";
    expect(suggestFromCv(cv).values).toEqual({ role: "Backend Engineer" });
    expect(suggestFromCv("Elif Demir\nSenior Data Engineer | Berlin").values).toEqual({ role: "Senior Data Engineer" });
    expect(suggestFromCv("Elif Demir\nBackend Engineer | Data Analyst").values).toEqual({});
  });

  it("refuses contradictory, unsupported, or identity-bearing values", () => {
    expect(suggestFromCv([
      "Target role: Data Engineer or Data Scientist", "Current role: Software Engineer",
      "Preferred location: Berlin, France", "Preferred work mode: Hybrid or Remote",
    ].join("\n")).values).toEqual({});
    expect(suggestFromCv([
      "Target role: Private Name Data Engineer", "Preferred location: Private Name",
      "Preferred work mode: Remote", "Preferred work mode: Hybrid",
    ].join("\n")).values).toEqual({});
    expect(suggestFromCv([
      "Experience", "Data Engineer | 2022 – Present", "Software Engineer | 2020 – 2022",
    ].join("\n")).values).toEqual({});
    expect(suggestFromCv("Preferred location: Berlin\nPreferred location: Paris").values).toEqual({});
    expect(suggestFromCv("Address: London\nWork experience: Remote\nSkills\nData Engineer").values).toEqual({});
  });

  it("accepts repeat identical values and unambiguous Turkish labels", () => {
    expect(suggestFromCv([
      "Hedef pozisyon: Veri Mühendisi", "Tercih edilen şehir: Elazığ",
      "Çalışma biçimi tercihi: Uzaktan", "Çalışma biçimi tercihi: uzaktan",
    ].join("\r\n")).values).toEqual({ role: "Veri Mühendisi", location: "Elazığ", workMode: "remote" });
    expect(suggestFromCv("Preferred work mode: no preference").values).toEqual({ workMode: "any" });
    expect(suggestFromCv("Preferred role: Data Engineer\n" + "a".repeat(cvTextMaxCharacters)).values).toEqual({});
  });
});

describe("CV file intake entry boundary", () => {
  it("accepts PDF/DOCX/TXT only and safely decodes UTF-8 text", async () => {
    expect(cvFileAccept).toContain(".pdf");
    expect(cvFileAccept).toContain(".docx");
    expect(await readCvText(new File(["Hedef pozisyon: Veri Mühendisi"], "CV.TXT", { type: "text/plain" })))
      .toBe("Hedef pozisyon: Veri Mühendisi");
    expect(await readCvText(new File(["First line"], "cv.txt"))).toBe("First line");
  });

  it("rejects forged, oversized, empty and malformed files without exposing parser details", async () => {
    await expect(readCvText(new File(["test"], "resume.txt.exe"))).rejects.toThrow("Choose a PDF");
    await expect(readCvText(new File(["test"], "resume.txt", { type: "image/png" }))).rejects.toThrow("Choose a PDF");
    await expect(readCvText(new File([], "resume.pdf"))).rejects.toThrow("file is empty");
    await expect(readCvText(new File([new Uint8Array(cvDocumentMaxBytes + 1)], "resume.pdf"))).rejects.toThrow("5 MB");
    await expect(readCvText(new File(["x".repeat(cvTextMaxCharacters + 1)], "resume.txt"))).rejects.toThrow("64 KB");
    await expect(readCvText(new File([new Uint8Array([0xff, 0])], "resume.txt"))).rejects.toThrow("found no text it can read");
  });
});

describe("tab-separated employment rows", () => {
  const text = "Experience\nSenior AI Developer\tJan 2024 – Present";
  it("uses only the ongoing title and stops at section boundaries", () => {
    const cv = text + "\nML Engineer\t2021–2023\nVolunteering\nWeb Developer\t2023 – Present";
    expect(suggestFromCv(cv).values).toEqual({ role: "Senior AI Developer" });
    expect(suggestFromCv(cv + "\nPreferred role: Data Analyst").values).toEqual({ role: "Data Analyst" });
  });

  it("abstains with conflicting or unknown current positions", () => {
    expect(suggestFromCv(text + "\nData Engineer\t2022 – Present").values).toEqual({});
    expect(suggestFromCv("Experience\nPrivate Person\t2023 – Present").values).toEqual({});
    expect(suggestFromCv("Education\nML Engineer\t2023 – Present").values).toEqual({});
  });
});
