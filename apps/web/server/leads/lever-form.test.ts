import { describe, expect, it, vi } from "vitest";
import { buildLeverFormReview } from "../../app/account/application-preview/lever/form-review";
import { makeLeverApplicationFormReader, parseLeverApplicationForm } from "./lever-form";

const id = "5934d4a2-14d7-4056-a336-b470b60df581";
const url = `https://jobs.lever.co/getmidas/${id}/apply`;
const group = (label: string, control: string, marked = false) => `<li class="application-question"><div class="application-label">${label}${marked ? '<span class="required">✱</span>' : ''}</div><div class="application-field">${control}</div></li>`;
const doc = (content: string, source = url) => `<!doctype html><head><meta property="og:url" content="${source}"></head><body><form id="application-form" method="POST"><ul>${content}</ul></form></body>`;
const htmlResponse = (html: string, extra: ResponseInit = {}) => new Response(html, { ...extra, headers: {
  "content-type": "text/html; charset=utf-8", ...extra.headers,
} });

describe("Lever public form discovery", () => {
  it("classifies required controls, groups choices once and skips provider internals", () => {
    const result = parseLeverApplicationForm(doc([
      group("Resume/CV", '<input type="file" name="resume" hidden>', true),
      group("Email", '<input name="email" type="email" data-qa="email-input" required>'),
      group("Current location", '<input name="location" data-qa="location-input"><input name="selectedLocation" type="hidden">', true),
      group("Degree", '<select name="school" required><option value="">Select…</option><option value="other">Other</option><option value="arch">Architecture</option></select>'),
      group("Degree (If Other)", '<input name="custom-other">'),
      group("Area of interest", '<input name="area" type="radio" required><input name="area" type="radio"><input name="unused" type="hidden">'),
      group("Tell us about your work", '<textarea name="kind"></textarea>'),
      '<li class="application-question"><label><input type="checkbox" name="consent[marketing]"><p class="application-answer-alternative">Future contact <small>Privacy notice</small></p></label></li>',
      '<input type="hidden" name="origin" value="not-part-of-a-review">',
    ].join("")), url);
    expect(result.status).toBe("ready");
    if (result.status !== "ready") throw new Error("Expected metadata");
    expect(result.questions.map(({ label, requiredness, kind, choiceCount, mapping }) => [label, requiredness, kind, choiceCount, mapping])).toEqual([
      ["Resume/CV", "required", "file upload", undefined, null],
      ["Email", "required", "text", undefined, "email"],
      ["Current location", "required", "location widget", undefined, null],
      ["Degree", "required", "single choice", 2, null],
      ["Degree (If Other)", "unverified", "text", undefined, null],
      ["Area of interest", "required", "single choice", 2, null],
      ["Tell us about your work", "optional", "long text", undefined, null],
      ["Future contact", "optional", "multiple choice", 1, null],
    ]);
    expect(JSON.stringify(result)).not.toContain("not-part-of-a-review");
  });

  it("follows only the answer's wrappers for required and conditional evidence", () => {
    const result = parseLeverApplicationForm(doc([
      group("Resume/CV", '<div class="required-field"><input type="file" name="resume" hidden></div>'),
      group("Current location", '<input name="location" data-qa="location-input">')
        .replace('class="application-question"', 'class="application-question required-field"'),
      group("Area", '<input type="radio" name="area"><label class="required-field"><input type="radio" name="area"></label>'),
      group("Current company", '<div data-show-if="employed"><input name="org" data-qa="org-input" required></div>'),
      group("Phone", '<div class="required-field"><input name="phone" data-qa="phone-input" aria-required="false"></div>'),
      group("Other", '<div class="required-field" hidden></div><input name="other">'),
    ].join("")), url);
    if (result.status !== "ready") throw new Error("Expected metadata");
    const review = buildLeverFormReview(result.questions, {
      firstName: "", lastName: "", email: "", phone: "+12345678", currentEmployer: "Synthetic Lab",
    });
    expect(review.answers.map(({ requiredness }) => requiredness)).toEqual([
      "required", "required", "required", "unverified", "unverified", "optional",
    ]);
    expect(review).toMatchObject({ ready: 0, knownRequired: 3, requiredOutstanding: 3, unverifiedCount: 2,
      nextRequired: { label: "Resume/CV" } });
  });

  it("keeps matching copy targets ambiguous when one question becomes unverified", () => {
    const phone = '<input name="phone" data-qa="phone-input">';
    const profile = { firstName: "", lastName: "", email: "", phone: "+12345678" };
    const review = (body: string) => {
      const parsed = parseLeverApplicationForm(doc(body), url);
      if (parsed.status !== "ready") throw new Error("Expected metadata");
      return buildLeverFormReview(parsed.questions, profile);
    };
    const ordinary = group("Phone", phone);
    const variants = [
      [ordinary, "optional"],
      ...["data-condition", "data-show-if", "data-conditional", "data-depends-on"].map((key) =>
        [group("Phone", `<div ${key}="other">${phone}</div>`), "unverified"] as const),
      [group("Phone", '<div class="required-field">' +
        phone.replace(">", ' aria-required="false">') + '</div>'), "unverified"],
    ] as const;
    for (const [duplicate, requiredness] of variants) {
      const expected = [
        { requiredness: "optional", mapping: null, value: null },
        { requiredness, mapping: null, value: null },
      ];
      expect(review(ordinary + duplicate).answers).toMatchObject(expected);
      expect(review(duplicate + ordinary).answers).toMatchObject([expected[1], expected[0]]);
    }
    const unrelated = group("Work authorization", `<div data-condition="other">${phone}</div>`);
    expect(review(ordinary + unrelated).answers).toMatchObject([
      { requiredness: "optional", mapping: "phone", value: profile.phone },
      { requiredness: "unverified", mapping: null, value: null },
    ]);
  });

  it("counts explicitly labeled native controls for manual review, never as copy suggestions", () => {
    const field = (id: string, label: string, attributes = "required", labelAttributes = "") =>
      `<li class="application-question"><label for="${id}" ${labelAttributes}>${label}</label>` +
      `<input id="${id}" name="email" type="email" data-qa="email-input" ${attributes}></li>`;
    const result = parseLeverApplicationForm(doc([
      field("native-required", "Email address"),
      field("native-optional", "Alternate email", ""),
      field("native-aria", "Contact email <span hidden>Not instructions</span>", 'aria-required="true"'),
      '<li class="application-question"><label for="native-resume">Résumé/CV</label><input id="native-resume" name="resume" type="file" hidden required></li>',
      field("native-conditional", 'Other contact <small>If applicable</small>'),
      field("native-conflict", "Alternate email", 'required aria-required="false"'),
      field("native-duplicate", "Alternate email") + '<span id="native-duplicate"></span>',
      field("native-hidden", "Alternate email", "required", "hidden"),
      field("native-other-form", "Alternate email", 'required form="another-form"'),
      field("native-label-twice", "Alternate email") + '<label for="native-label-twice">Different prompt</label>',
    ].join("")), url);
    if (result.status !== "ready") throw new Error("Expected metadata");
    expect(result.questions.map(({ label, requiredness, mapping }) => [label, requiredness, mapping])).toEqual([
      ["Email address", "required", null],
      ["Alternate email", "optional", null],
      ["Contact email", "required", null],
      ["Résumé/CV", "required", null],
      ["Other contact If applicable", "unverified", null],
      ["Alternate email", "unverified", null],
      ["Unlabeled form field", "unverified", null],
      ["Unlabeled form field", "unverified", null],
      ["Unlabeled form field", "unverified", null],
      ["Unlabeled form field", "unverified", null],
    ]);
    expect(buildLeverFormReview(result.questions, {
      firstName: "", lastName: "", phone: "", email: "approved@example.invalid",
    })).toMatchObject({ ready: 0, knownRequired: 3, requiredOutstanding: 3, unverifiedCount: 6,
      nextRequired: { label: "Email address" } });
  });

  it("maps only exact approved values and declines duplicate, conditional and deceptive controls", () => {
    const result = parseLeverApplicationForm(doc([
      group("Full name", '<input name="name" data-qa="name-input" required>'),
      group("LinkedIn URL", '<input name="urls[LinkedIn]" type="url" required>'),
      group("Portfolio URL", '<input name="urls[Portfolio]">'),
      group("LinkedIn URL", '<input name="custom[0]">'),
      group("Work authorization", '<input name="phone" data-qa="phone-input" required>'),
      group("Email", '<input name="email" data-qa="email-input" type="email" required>'),
      group("Email", '<input name="email" data-qa="email-input" type="email" required>'),
      group("Phone", '<input name="phone" data-qa="phone-input" aria-required="false" required>'),
      group("Phone", '<input name="phone" data-qa="phone-input" data-show-if="unspecified">'),
    ].join("")), url);
    if (result.status !== "ready") throw new Error("Expected metadata");
    const profile = {
      firstName: "Synthetic", lastName: "Applicant", phone: "+12345678", email: "owner-only@example.test",
      linkedinUrl: "https://www.linkedin.com/in/synthetic-applicant",
      portfolioUrl: "https://portfolio.example.test/",
    };
    const review = buildLeverFormReview(result.questions, profile);
    expect(review.answers.map(({ value }) => value)).toEqual([
      "Synthetic Applicant", profile.linkedinUrl, profile.portfolioUrl, null, null, null, null, null, null,
    ]);
    expect(review).toMatchObject({ ready: 3, requiredOutstanding: 3, unverifiedCount: 2 });
    expect(buildLeverFormReview(result.questions, null).ready).toBe(0);
    expect(buildLeverFormReview(result.questions, { ...profile, linkedinUrl: "https://www.linkedin.com/company/not-a-person" }).ready).toBe(2);
  });

  it("prepares literal-star labels only with a matching Lever control and independent required evidence", async () => {
    const body = [
      group("Full name*", '<input name="name" data-qa="name-input" required>'),
      group("Email address ✱", '<input name="email" type="email" data-qa="email-input" aria-required="true">'),
      group("Phone number *", '<div class="required-field"><input type="tel" name="phone" data-qa="phone-input"></div>'),
      group("Current company✱", '<input name="org" data-qa="org-input" required>'),
      group("Work authorization *", '<input name="authorization" required>'),
    ].join("");
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => htmlResponse(doc(body)));
    const form = await makeLeverApplicationFormReader(fetcher)("getmidas", id);
    if (form.status !== "ready") throw new Error("Expected metadata");
    const profile = {
      firstName: "Test", lastName: "Applicant", email: "test@example.invalid",
      phone: "+12345678", currentEmployer: "Example Studio",
    };
    const review = buildLeverFormReview(form.questions, profile);
    expect(review.answers.map(q => q.value)).toEqual([
      "Test Applicant", profile.email, profile.phone, profile.currentEmployer, null,
    ]);
    expect(review).toMatchObject({ knownRequired: 5, ready: 4, requiredOutstanding: 1,
      nextRequired: { label: "Work authorization *" } });
    expect(review.answers[1].label).toBe("Email address ✱");
    expect(buildLeverFormReview(form.questions, null).ready).toBe(0);
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(url, expect.objectContaining({ method: "GET", credentials: "omit" }));
  });

  it("requires approved URL types even with literal stars on a different Lever board", () => {
    const source = "https://jobs.lever.co/commencis/761a928c-ab54-4ab1-a988-8a992d01ddba/apply";
    const body = group("LinkedIn URL *", '<input name="urls[LinkedIn]" type="url" required>') +
      group("Portfolio URL✱", '<input name="urls[Portfolio]" required>');
    const parsed = parseLeverApplicationForm(doc(body, source), source);
    if (parsed.status !== "ready") throw new Error("Expected metadata");
    const approved = {
      firstName: "", lastName: "", email: "", phone: "",
      linkedinUrl: "https://www.linkedin.com/in/synthetic-test", portfolioUrl: "https://portfolio.example.invalid/",
    };
    expect(buildLeverFormReview(parsed.questions, approved).answers.map(q => q.value))
      .toEqual([approved.linkedinUrl, approved.portfolioUrl]);
    expect(buildLeverFormReview(parsed.questions, {
      ...approved, linkedinUrl: "https://www.linkedin.com/company/example", portfolioUrl: "",
    }).ready).toBe(0);
  });

  it("does not turn a star into permission, drop qualifying text, or resolve duplicates by order", () => {
    const phone = '<input name="phone" data-qa="phone-input" required>';
    const profile = { firstName: "", lastName: "", email: "", phone: "+12345678" };
    const values = (body: string) => {
      const parsed = parseLeverApplicationForm(doc(body), url);
      if (parsed.status !== "ready") throw new Error("Expected metadata");
      return buildLeverFormReview(parsed.questions, profile).answers.map(q => q.value);
    };
    for (const field of [
      group("Phone *", phone.replace(" required", "")),
      group("Phone *", phone.replace("required", 'required aria-required="false"')),
      group("Phone *", phone.replace("required", 'required aria-label="Guardian phone"')),
      group("Phone *", phone.replace("required", 'required maxlength="3"')),
      group("Phone *", phone.replace("required", 'required placeholder="Guardian phone"')),
      group("Phone *", phone.replace("required", 'required aria-description="Company phone"')),
      group("Phone *", phone.replace("required", 'required form="unrelated"')),
      group("Phone *", phone.replace("required", 'required readonly')),
      group("Phone *", phone.replace("phone-input", "other-phone")),
      group("Phone *", phone + "<small>Parent or guardian only</small>"),
      group("Phone *<small>if applicable</small>", phone),
      group("Phone **", phone),
      group("Phone *", '<div data-condition="other">' + phone + "</div>"),
      group("Medical consent *", phone),
    ]) expect(values(field)).toEqual([null]);

    const plain = group("Phone", phone);
    for (const other of [group("Phone *", phone), group("Phone✱", '<div data-show-if="other">' + phone + "</div>")]) {
      expect(values(plain + other)).toEqual([null, null]);
      expect(values(other + plain)).toEqual([null, null]);
    }
  });

  it("reuses approved employer and exact completed bachelor choices only on a verified Midas card", () => {
    const card = "fcdd5f9a-cc55-43de-81da-ead2b56ce9e0";
    const select = (index: number, choices: string) =>
      `<select name="cards[${card}][field${index}]" required><option value="">Select…</option>${choices}</select>`;
    const yearSelect = select(4, '<option>2025</option><option>2026</option>');
    const body = [
      group("Current company", '<input type="text" name="org" data-qa="org-input" required>'),
      group("University", select(0, '<option>FIRAT ÜNİVERSİTESİ</option><option disabled>Inactive University</option><option>Other</option>')),
      group("Major", select(2, '<option>Computer Engineering</option>')),
      group("Bachelor’s Graduation Year", yearSelect),
      group("University (If Other)", `<input name="cards[${card}][field1]" type="text">`),
      group("Graduation Year", '<input name="another-card-year" required>'),
      group("Work authorization", '<input type="text" name="org" data-qa="org-input" required>'),
    ].join("");
    const applicant = {
      firstName: "", lastName: "", email: "", phone: "", currentEmployer: "Synthetic Lab",
      bachelorUniversity: "Fırat Üniversitesi", bachelorMajor: "Computer Engineering", bachelorGraduationYear: "2025",
    };
    const answers = (content: string, source = url, profile = applicant) => {
      const parsed = parseLeverApplicationForm(doc(content, source), source);
      if (parsed.status !== "ready") throw new Error("Expected metadata");
      return buildLeverFormReview(parsed.questions, profile);
    };
    const good = answers(body);
    expect(good.answers.map(({ value }) => value)).toEqual([
      "Synthetic Lab", "FIRAT ÜNİVERSİTESİ", "Computer Engineering", "2025", null, null, null,
    ]);
    expect(good).toMatchObject({ ready: 4, requiredOutstanding: 2, unverifiedCount: 1 });
    for (const [markup, expected] of [
      [body.replace(yearSelect, '<div data-condition="alumni">' + yearSelect + '</div>'),
        ["Synthetic Lab", null, null, null]],
      [body.replace(">University<", ">University<small>Graduate programs only</small><"),
        ["Synthetic Lab", null, "Computer Engineering", "2025"]],
      [body.replace("Bachelor’s Graduation Year", "Bachelor’s Graduation Year<small>Postgraduate graduates only</small>"),
        ["Synthetic Lab", null, null, null]],
      [body.replace('[field2]" required', '[field2]" required aria-label="Graduate major"'),
        ["Synthetic Lab", "FIRAT ÜNİVERSİTESİ", null, "2025"]],
      [body.replace('[field0]" required', '[field0]" required aria-labelledby="another-education-label"'),
        ["Synthetic Lab", null, "Computer Engineering", "2025"]],
    ] as const) {
      expect(markup).not.toBe(body);
      expect(answers(markup).answers.slice(0, 4).map(({ value }) => value)).toEqual(expected);
    }
    const duplicateMajor = group("Major", '<div data-depends-on="degree">' +
      select(2, '<option>Computer Engineering</option>') + '</div>');
    expect(answers(body + duplicateMajor).answers.map(({ value }) => value)).toEqual([
      "Synthetic Lab", "FIRAT ÜNİVERSİTESİ", null, "2025", null, null, null, null,
    ]);
    expect(answers(body, url, { ...applicant, bachelorUniversity: "Other", bachelorMajor: "Computer Science" }).ready).toBe(2);
    expect(answers(body, url, { ...applicant, bachelorUniversity: "Inactive University", bachelorGraduationYear: "2099" }).ready).toBe(2);
    expect(answers(body.replace("<option>Computer Engineering</option>", "<option>Computer Engineering</option><option>Computer Engineering</option>")).ready).toBe(3);
    expect(answers(body.replace("Bachelor’s Graduation Year", "Graduation Year")).ready).toBe(1);
    expect(answers(body.replace('data-qa="org-input"', 'data-qa="org-input" pattern="[0-9]+"')).ready).toBe(3);
    expect(answers(body.replaceAll(card, "6b7d0c76-ca5e-4946-9c37-b27384675765")).ready).toBe(1);
  });

  it("uses only an exact prospective Midas year, never a highest completed degree", () => {
    const year = "2027";
    const card = "fcdd5f9a-cc55-43de-81da-ead2b56ce9e0";
    const option = `<option value="${year}">${year}</option>`;
    const graduation = group("Bachelor’s Graduation Year",
      `<select name="cards[${card}][field4]" required><option value="">Select…</option>${option}<option>2020</option><option>Other</option></select>`);
    const degree = group("Highest Degree Completed",
      `<select name="cards[${card}][field5]" required><option>High School / Lise</option><option>Bachelor’s Degree / Lisans</option></select>`);
    const profile = { firstName: "", lastName: "", email: "", phone: "", expectedBachelorGraduationYear: year };
    function review(body: string, expected = year, source = url, at = "2026-12-31T23:59:59Z") {
      const parsed = parseLeverApplicationForm(doc(body, source), source);
      if (parsed.status !== "ready") throw new Error("Missing test form");
      return buildLeverFormReview(parsed.questions, { ...profile, expectedBachelorGraduationYear: expected }, new Date(at));
    }
    const form = graduation + degree;
    expect(review(form)).toMatchObject({
      answers: [{ value: year, expectedYear: true }, { value: null, mapping: null, expectedYear: false }],
      ready: 1, requiredOutstanding: 1,
    });
    expect(review(form.replace("Bachelor’s Graduation Year", 'Bachelor’s Graduation Year<span class="required">✱</span>')).ready).toBe(1);
    expect(review(form.replace("Highest Degree Completed", 'Highest Degree Completed<span class="required">✱</span>')).ready).toBe(1);
    for (const at of ["2027-01-01T00:00:00Z", "2027-06-15T12:00:00Z"]) {
      expect(review(form, year, url, at)).toMatchObject({
        answers: [{ value: year, expectedYear: true }, { value: null, expectedYear: false }],
        ready: 1, requiredOutstanding: 1,
      });
    }
    expect(review(form, year, url, "2028-01-01T00:00:00Z")).toMatchObject({
      answers: [{ value: null, expectedYear: true }, { value: null, expectedYear: false }],
      ready: 0, requiredOutstanding: 2,
    });
    expect(review(form, "2020").ready).toBe(0);
    expect(review(form, "").ready).toBe(0);
    expect(review(form, year, url.replace("getmidas", "commencis")).ready).toBe(0);
    for (const invalid of [
      graduation, form.replace("Highest Degree Completed", "Highest Degree In Progress"),
      graduation + degree.replace("Highest Degree Completed", "Highest Degree Completed<small>Only for alumni</small>"),
      graduation + degree.replace("</select>", "</select><p>For a previously completed qualification</p>"),
      graduation + degree.replace("required", 'required aria-label="Highest degree in progress"'),
      graduation + degree.replace("required", 'required aria-labelledby="degree-kind"'),
      graduation + degree.replace("required", 'required aria-describedby="degree-scope"'),
      form.replace("field5", "field6"), form.replace("Bachelor’s Graduation Year", "Graduation Year"),
      form.replace("Bachelor’s Graduation Year", "Bachelor’s Graduation Year (completed only)"),
      form.replace("Bachelor’s Graduation Year", "Bachelor’s Graduation Year<small>Completed only</small>"),
      form.replace("</select>", "</select><p>Completed only</p>"),
      form.replace("required", 'required aria-label="Completed graduation year"'),
      form.replace(option, option + option), form.replace(option, ""), form + degree,
      form.replace(option, option.replace("<option", "<option disabled")),
      form.replace(option, option.replace("<option", "<option hidden")),
      form.replace(option, option.replace(year, "2020")),
      form.replace("required", 'required aria-required="false"'), graduation + degree.replace("required", "multiple required"),
      graduation + degree.replace("required", 'required data-show-if="other"'),
      graduation + degree.replace("<select", '<div data-conditional="graduate"><select').replace("</select>", "</select></div>"),
      graduation + degree.replace("required", "hidden required"),
    ]) expect(review(invalid).ready).toBe(0);
  });

  it("keeps absent or mismatched form pages unverified rather than empty", () => {
    const question = group("Full name", '<input name="name" data-qa="name-input">');
    expect(parseLeverApplicationForm(doc(question, "https://jobs.lever.co/commencis/" + id + "/apply"), url)).toEqual({ status: "unverified" });
    expect(parseLeverApplicationForm(doc(question).replace('id="application-form"', 'id="sign-in"'), url)).toEqual({ status: "unverified" });
    expect(parseLeverApplicationForm(doc('<input type="hidden" name="origin">'), url)).toEqual({ status: "unverified" });
    expect(parseLeverApplicationForm(doc(question), url + "?redirection=1")).toEqual({ status: "unverified" });
  });

  it("fetches only a canonical allowlisted GET, omits credentials and caps responses", async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => htmlResponse(doc(group("Full name", '<input name="name" data-qa="name-input">'))));
    const read = makeLeverApplicationFormReader(fetcher);
    expect(await read("__proto__", id)).toEqual({ status: "not_found" });
    expect(await read("getmidas", id + "?bad")).toEqual({ status: "not_found" });
    expect(fetcher).not.toHaveBeenCalled();
    expect(await read("getmidas", id)).toMatchObject({ status: "ready", url });
    expect(fetcher).toHaveBeenCalledExactlyOnceWith(url, expect.objectContaining({
      method: "GET", headers: { Accept: "text/html" }, credentials: "omit", redirect: "error",
    }));
    expect(fetcher.mock.calls[0][1]).not.toHaveProperty("body");
    fetcher.mockResolvedValueOnce(htmlResponse("", { status: 410 }));
    expect(await read("getmidas", id)).toEqual({ status: "not_found" });
    fetcher.mockResolvedValueOnce(new Response("{}", { headers: { "content-type": "application/json" } }));
    expect(await read("getmidas", id)).toEqual({ status: "unavailable" });
    fetcher.mockResolvedValueOnce(htmlResponse("x".repeat(2 * 1024 * 1024 + 1)));
    expect(await read("getmidas", id)).toEqual({ status: "unavailable" });
  });
});
