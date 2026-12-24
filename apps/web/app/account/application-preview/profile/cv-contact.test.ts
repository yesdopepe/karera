import { expect, it } from "vitest";
import { contactSuggestions } from "./cv-contact";

it("recognizes explicit header contacts and filters relationship targets", () => {
  expect(contactSuggestions("Test Person\nhello@example.invalid | +1 555 555 0160",
    ["https://www.linkedin.com/in/example", "https://example.invalid/a"])).toEqual({
      firstName: "Test", lastName: "Person", email: "hello@example.invalid",
      phone: "+1 555 555 0160", linkedinUrl: "https://www.linkedin.com/in/example",
    });
});

it("omits competing identities, ambiguous profiles and unsafe URLs", () => {
  expect(contactSuggestions("Test Person\na@example.invalid b@example.invalid",
    ["https://linkedin.com/in/first", "https://linkedin.com/in/second"])).toEqual({});
  expect(contactSuggestions("Software Engineer\nhello@example.invalid",
    ["https://linkedin.com.example.invalid/in/name"])).toEqual({ email: "hello@example.invalid" });
});

it("reads the city, links and a finished bachelor's degree from an English CV", () => {
  expect(contactSuggestions(`Elif Demir
Backend Engineer · Istanbul, Türkiye · elif.demir@example.com · +90 555 010 20 30
linkedin.com/in/elif-example | github.com/elif-example | https://elif.example.com
Experience
Backend Engineer, Kuzey Lojistik Jul 2024 – Present
Education
BSc Computer Engineering, Example University
2020 – 2024
MSc Statistics, Example College, 2024 – 2026`)).toEqual({
    firstName: "Elif", lastName: "Demir", email: "elif.demir@example.com", phone: "+90 555 010 20 30", city: "Istanbul",
    linkedinUrl: "https://www.linkedin.com/in/elif-example", githubUrl: "https://github.com/elif-example", portfolioUrl: "https://elif.example.com",
    bachelorUniversity: "Example University", bachelorMajor: "Computer Engineering", bachelorGraduationYear: "2024",
  });
});

it("reads the same from a Turkish CV with two first names", () => {
  expect(contactSuggestions(`Ayşe Nur Yılmaz
Şehir: Ankara | ayse@example.com
Eğitim
Örnek Teknik Üniversitesi, Bilgisayar Mühendisliği (Lisans) 2013 – 2018
Örnek Üniversitesi, İşletme (Yüksek Lisans) 2018 – 2020`)).toEqual({
    firstName: "Ayşe Nur", lastName: "Yılmaz", email: "ayse@example.com", city: "Ankara",
    bachelorUniversity: "Örnek Teknik Üniversitesi", bachelorMajor: "Bilgisayar Mühendisliği", bachelorGraduationYear: "2018",
  });
});

it.each([
  ["is not finished", "BSc Computer Engineering, Example University\n2022 – Present"],
  ["is only expected", "BSc Computer Engineering, Example University\n2022 – 2025 (expected)"],
  ["ends in the future", "BSc Computer Engineering, Example University\n2022 – 2099"],
  ["has no end", "BSc Computer Engineering, Example University\n2022 –"],
  ["has no year", "BSc Computer Engineering, Example University"],
  ["is one of two", "BSc Physics, Example University, 2012 – 2016\nBSc Computer Engineering, Example University, 2016 – 2020"],
])("leaves the degree blank when it %s", (_reason, education) => {
  expect(contactSuggestions("Elif Demir\nelif@example.com\nEducation\n" + education)).toEqual({ firstName: "Elif", lastName: "Demir", email: "elif@example.com" });
});
