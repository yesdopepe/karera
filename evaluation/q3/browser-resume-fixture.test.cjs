const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");

let browser, rehearseFill, reviewRows;
before(async () => {
  ({ rehearseFill, reviewRows } = await import("../../packages/ats-browser/fill.mjs"));
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
});
after(async () => browser?.close());

// Test-only PDF, generated here; never load real candidate data.
function makePdf() {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const offset = Buffer.byteLength(pdf);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += "xref\n0 4\n0000000000 65535 f \n";
  for (const offset of offsets) pdf += String(offset).padStart(10, "0") + " 00000 n \n";
  pdf += `trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

const pdf = { name: "synthetic-resume.pdf", mimeType: "application/pdf", buffer: makePdf() };
const fact = "I improved an API by caching repeat reads.";
const sourcedAnswer = { question: "Describe a project contribution", answer: fact, sources: ["project"] };
const coverLetter = '<label for="letter">Cover letter</label><input type="file" name="cover_letter" id="letter">';
const resume = '<label for="resume">Résumé / CV</label><input type="file" id="resume" name="resume" accept="application/pdf" required>';
const leverHiddenResume = resume.replace("required", "required hidden");
const ghTextAlternative = '<label for="resume_text">Résumé as text</label><textarea id="resume_text" name="resume_text"></textarea>';
const field = '<label for="answer">Describe a project contribution</label><textarea id="answer" name="answer"></textarea>';

function rows(provider) {
  return reviewRows(provider, { answers: [{
    id: "answer",
    label: sourcedAnswer.question,
    required: false, requiredness: "optional",
    state: "ready", value: sourcedAnswer.answer,
  }, {
    id: "resume",
    label: "Résumé / CV",
    required: true, requiredness: "required",
    state: "manual", value: null,
  }] });
}

function form(controls) {
  return '<form action="https://example.invalid/never" method="post" enctype="multipart/form-data">' +
    field + controls + '<button type="submit" disabled>Submit (disabled)</button></form>';
}

// Fixture-only experiment, not a runtime adapter. No website, scripts,
// transports, app routes, consent receipts, credentials or CV vault.
async function offlineReview(controls, action = "keep-private", file = pdf) {
  const context = await browser.newContext({ offline: true, serviceWorkers: "block", javaScriptEnabled: false });
  try {
    let requests = 0;
    await context.route("**/*", route => { requests += 1; return route.abort(); });
    const page = await context.newPage();
    await page.setContent('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; form-action \'none\'; base-uri \'none\'">' + form(controls));
    await page.locator("#answer").fill(sourcedAnswer.answer);
    const files = page.locator('input[type="file"]');
    const target = page.getByLabel("Résumé / CV", { exact: true });
    // Test the intentionally conservative case: a single enabled, visible
    // exact résumé control and a synthetic PDF. Keep everything else manual.
    const eligible = await target.count() === 1 && await target.isVisible() && await target.isEnabled()
      && await target.evaluate(el => el.type === "file" && el.name === "resume" &&
        el.id === "resume" && el.required && !el.multiple && el.accept === "application/pdf" &&
        el.files.length === 0 &&
        Array.from(el.form.elements).filter(node => node.name === "resume" || node.id === "resume").length === 1);
    const validPdf = file.mimeType === "application/pdf" && file.name.endsWith(".pdf") &&
      file.buffer.subarray(0, 5).equals(Buffer.from("%PDF-"));
    if (action === "choose-in-fixture" && eligible && validPdf) {
      const event = page.waitForEvent("filechooser");
      await target.click();
      const chooser = await event;
      assert.equal(chooser.isMultiple(), false);
      await chooser.setFiles(file);
      const contents = await target.evaluate(async el => Array.from(new Uint8Array(await el.files[0].arrayBuffer())));
      assert.deepEqual(Buffer.from(contents), file.buffer);
    }

    assert.equal(await page.locator("#answer").inputValue(), sourcedAnswer.answer);
    const pasteAlternative = page.locator("#resume_text");
    if (await pasteAlternative.count()) assert.equal(await pasteAlternative.inputValue(), "");
    assert.equal(await page.getByRole("button", { name: "Submit (disabled)" }).isDisabled(), true);
    assert.equal(await page.url(), "about:blank");
    assert.equal(requests, 0);
    return await files.evaluateAll(list => list.map(el => [...el.files].map(f => ({ name: f.name, type: f.type, size: f.size }))));
  } finally {
    await context.close();
  }
}

for (const [provider, controls] of [
  ["greenhouse", resume + ghTextAlternative],
  ["lever", leverHiddenResume + coverLetter],
]) {
  test(`${provider}: current #155 fills approved text but leaves CV manual`, async () => {
    const report = await rehearseFill(browser, form(controls), rows(provider));
    assert.equal(report.status, "handoff");
    assert.equal(report.fields.find(field => field.id === "answer").status, "filled");
    assert.equal(report.fields.find(field => field.id === "resume").status, "manual");
  });
}

test("Greenhouse-shaped fixture: explicit file choice sets only the résumé, never the paste alternative", async () => {
  assert.deepEqual(await offlineReview(resume + ghTextAlternative), [[]]);
  assert.deepEqual(await offlineReview(resume + ghTextAlternative, "choose-in-fixture"), [[{
    name: pdf.name, type: pdf.mimeType, size: pdf.buffer.length,
  }]]);
});

test("Lever-shaped fixture: visible file choice sets résumé, not cover letter; hidden input is not automated", async () => {
  assert.deepEqual(await offlineReview(resume + coverLetter, "choose-in-fixture"), [[{
    name: pdf.name, type: pdf.mimeType, size: pdf.buffer.length,
  }], []]);
  assert.deepEqual(await offlineReview(leverHiddenResume + coverLetter, "choose-in-fixture"), [[], []]);
});

test("Ambiguity and incompatible files leave attachment manual without discarding sourced answers", async () => {
  for (const controls of [
    resume + resume.replace(/resume/g, "duplicate"),
    resume + '<input type="file" name="resume" id="also-resume">',
    resume.replace("required", "multiple required"),
    resume.replace("required", "disabled required"),
    resume.replace("application/pdf", ".docx"),
  ]) {
    const actual = await offlineReview(controls, "choose-in-fixture");
    assert.ok(actual.length > 0 && actual.every(files => files.length === 0));
  }
  for (const invalid of [
    { ...pdf, buffer: Buffer.from("not a pdf") },
    { ...pdf, mimeType: "application/octet-stream" },
  ]) {
    assert.deepEqual(await offlineReview(resume, "choose-in-fixture", invalid), [[]]);
  }
});
