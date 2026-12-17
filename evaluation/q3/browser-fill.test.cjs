const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const replay = require("./real-replay-both.json");
let browser, rehearseFill, reviewRows;
before(async () => {
  ({ rehearseFill, reviewRows } = await import("../../packages/ats-browser/fill.mjs"));
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
});
after(async () => browser?.close());

const escape = value => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

// Reconstruct native controls from inventory metadata, never gold answers.
// Unsupported groups are represented once and remain manual. Option names are
// not in the inventory, so the country list is explicitly synthetic.
function template(groups) {
  return "<form>" + groups.map(({ id, names, kinds, label, requiredness }) => {
    const attrs = 'id="' + escape(id) + '" name="' + escape(names[0] ?? "") + '"' +
      (requiredness === "required" ? " required" : "");
    const type = kinds.length === 1 && kinds[0];
    let field = '<input disabled ' + attrs + '>';
    if (["text", "input_text", "email"].includes(type)) {
      field = '<input type="' + (type === "email" ? "email" : "text") + '" ' + attrs + '>';
    } else if (type === "multi_value_single_select" && label === "What is your current country of residence?") {
      field = '<select ' + attrs + '><option value=""></option><option value="DE">Germany</option>' +
        '<option value="TR">Turkey</option></select>';
    }
    return '<label for="' + escape(id) + '">' + escape(label) + '</label>' + field;
  }).join("") + "</form>";
}

test("Playwright writes only approved answers on all archived form replicas", async t => {
  let total = 0, correct = 0, optional = 0;
  const seen = new Set();
  for (const form of replay.forms) {
    const { forms } = require("./real-corpus-" + form.provider + ".json");
    const source = forms.find(f => f.postingId === form.postingId);
    assert.equal(source.sourceSha256, form.sourceSha256);
    assert.equal(form.state, "replayed");
    seen.add(form.provider + "/" + form.postingId);
    const report = await rehearseFill(browser, template(source.groups), form.groups);
    assert.equal(report.fields.length, source.groups.length);
    for (const group of source.groups) {
      const field = report.fields.find(f => f.id === group.id);
      if (group.requiredness === "required") total++;
      if (field.status !== "filled") continue;
      assert.ok(group.expectedValue);
      const row = form.groups.find(r => r.label === group.label);
      assert.equal(row?.value, group.expectedValue);
      if (field.required) correct++;
      else optional++;
    }
    const unresolved = source.groups.some(g => g.requiredness === "required" && !g.expectedValue);
    assert.equal(report.status, unresolved ? "handoff" : "review");
  }
  t.diagnostic(JSON.stringify({ forms: seen.size, total, correct, optional }));
  assert.deepEqual([seen.size, total, correct, optional], [15, 130, 55, 18]);
});

test("review states, duplicate labels, consent, unverified fields and existing answers", async () => {
  const rows = reviewRows("greenhouse", { answers: [
    { label: "Name", required: true, state: "ready", value: "Deniz" },
    { label: "Why", required: true, state: "manual", value: "draft" },
    { label: "Role", required: true, state: "ready", value: "Developer" },
    { label: "Agree", required: true, state: "ready", value: "yes" },
    { label: "City", required: true, state: "ready", value: "Ankara", requirementUnverified: true },
    { label: "Email", required: true, state: "ready", value: "invalid" },
  ] });
  const html = ["Name", "Why", "Role", "Role", "Agree", "City", "Email"].map((label, i) =>
    '<label for="x' + i + '">' + label + '</label><input required id="x' + i + '" name="n' + i + '" ' +
    (i === 0 ? 'value="Existing"' : i === 4 ? 'type="checkbox" value=""' : i === 6 ? 'type="email"' : "") + ">"
  ).join("");
  const result = await rehearseFill(browser, "<form>" + html + "</form>", rows);
  assert.deepEqual(result.fields.map(f => f.status), [...Array(6).fill("manual"), "invalid"]);
});

test("Lever review fills exact values, ambiguous choices and challenges stay manual", async () => {
  const rows = reviewRows("lever", { answers: [{ label: "Team", requiredness: "required", value: "AI" }] });
  const html = '<form><label for="t">Team</label><select name="team" id="t" required>' +
    '<option value=""></option><option value="1">AI</option></select></form>';
  assert.equal((await rehearseFill(browser, html, rows)).status, "review");
  for (const blocked of [html + html, html + '<div id="captcha"></div>', html + '<input type="password">',
    html.replace("</select>", '<option value="2">AI</option></select>')]) {
    const result = await rehearseFill(browser, blocked, rows);
    assert.equal(result.status, "handoff");
    assert.ok(result.fields.every(f => f.status === "manual"));
  }
});
