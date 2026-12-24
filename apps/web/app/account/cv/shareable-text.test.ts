import { describe, expect, it } from "vitest";

import { hasContactDetails, isShareable, personNameIn, shareableCharacters, shareableText } from "./shareable-text";

const english = `Elif Demir
Backend Engineer · Istanbul, Türkiye · elif.demir@example.com · +90 555 010 20 30
linkedin.com/in/elif-demir | https://github.com/elifdemir | elifdemir.dev
221 Example Street, Kadikoy 34710
Summary
Two years with Node.js/Express, ASP.NET/C# and PostgreSQL.
Experience
Backend Engineer, Kuzey Lojistik 06/2023 - 09/2024
• Cut the run time from 3 hours to 20 minutes for 1,200 users.
References
ELİF DEMİR, elif [at] example.com`;

const turkish = `ÖZGEÇMİŞ
Ayşe Nur Yılmaz
Adres: Örnek Mah. Deneme Sok. No: 5 Daire: 3 Çankaya/Ankara
Tel: 0532 000 00 00
E-posta: ayse@example.com
Doğum Tarihi: 01.02.1999
Medeni Hali: Bekar
Deneyim
Yazılım Mühendisi, Mavi Yazılım 2021 - 2024
Eğitim
Bilgisayar Mühendisliği, Örnek Üniversitesi 2017-2021`;

describe("what a CV says to the AI model", () => {
  it("leaves the contact details out and the work in", () => {
    const { text, removed, cut } = shareableText(english);
    expect(text).not.toMatch(/elif|demir|@|555|linkedin|github|example\.com|example street|34710/i);
    for (const kept of ["Backend Engineer · Istanbul, Türkiye", "Node.js/Express, ASP.NET/C#", "Kuzey Lojistik 06/2023 - 09/2024", "• Cut the run time from 3 hours to 20 minutes for 1,200 users."]) expect(text).toContain(kept);
    expect(removed.sort()).toEqual(["address", "email", "link", "name", "phone"]);
    expect(cut).toBe(false);
  });

  it("does the same for a Turkish CV, with its personal data", () => {
    const { text, removed } = shareableText(turkish);
    expect(text).toBe("ÖZGEÇMİŞ\nDeneyim\nYazılım Mühendisi, Mavi Yazılım 2021 - 2024\nEğitim\nBilgisayar Mühendisliği, Örnek Üniversitesi 2017-2021");
    expect(removed.sort()).toEqual(["address", "email", "name", "personal", "phone"]);
  });

  it("finds the account's own name when it is not on the first line", () => {
    const text = "Backend Engineer\nExperience\nExample Ltd\nIŞIL ÇINAR";
    expect(shareableText(text).text).toContain("IŞIL ÇINAR");
    expect(shareableText(text, "Işıl Çınar").text).not.toContain("IŞIL");
    expect(isShareable(text, "Işıl Çınar")).toBe(false);
  });

  it.each([["Backend Engineer"], ["Yazılım Mühendisi"], ["Work Experience"], ["elif demir"], ["Built a job queue"], ["Elif"]])("does not take “%s” for a name", (line) => {
    expect(personNameIn(line)).toBeNull();
  });

  it.each([
    ["Budget of 2019-2021 and 2021-2023", false], ["01.2020 - 05.2022", false], ["GPA 3.5/4.0 2019-2023", false], ["Backend Engineer (Jul 2024 – Present)", false],
    ["Served 1 200 000 users", false], ["Call 0532 000 00 00", true], ["+44 20 7946 0958", true], ["555-201-2020", true], ["Tel 555 01 02", true], ["me@example.com", true], ["see example.com/me", true],
  ])("reads “%s” correctly", (text, expected) => expect(hasContactDetails(text)).toBe(expected));

  it("gives a text the server accepts, and refuses one with details put back", () => {
    for (const cv of [english, turkish, "Mavi Deniz\nProduct Owner\nSite: ornek.com\n\n\n" + "a\n".repeat(12) + "ornek.dev 34710"]) {
      const { text } = shareableText(cv);
      expect(isShareable(text)).toBe(true);
      expect(isShareable(text + "\nayse@example.com")).toBe(false);
    }
    expect(isShareable("")).toBe(false);
  });

  it("says when a CV is too long and ends at a whole line", () => {
    const { text, cut } = shareableText("Built one more small service in Go\n".repeat(900));
    expect(cut).toBe(true);
    expect(text.length).toBeLessThanOrEqual(shareableCharacters);
    expect(text.endsWith("in Go")).toBe(true);
    expect(isShareable(text)).toBe(true);
  });
});

describe("a name that is not on the first line", () => {
  it.each([
    ["dates that the PDF stores first", "Jul 2024 – Present\n2020 – 2024\nElif Demir\nBackend Engineer · elif@example.com"],
    ["a side column", "Skills\nTypeScript, SQL\nELİF DEMİR\nBackend Engineer\nelif.demir@example.com"],
  ])("is removed after %s", (_reason, text) => {
    const { text: sent, removed } = shareableText(text);
    expect(sent).not.toMatch(/el[iİ]f|dem[iİ]r/iu);
    expect(sent).toContain("Backend Engineer");
    expect(removed).toContain("name");
  });
});
