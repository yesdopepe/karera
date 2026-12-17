// The caller supplies the approved review, never values scraped from the DOM.
// This adapter only operates in a fresh, offline browser context.
const normalize = text => text.normalize("NFC").trim().replace(/\s+/gu, " ");
const textTypes = ["text", "email", "tel", "url", "date", "textarea"];

export function reviewRows(provider, review) {
  if (!["greenhouse", "lever"].includes(provider)) throw new Error("Unsupported provider");
  return review.answers.map(answer => {
    const greenhouse = provider === "greenhouse";
    const requiredness = greenhouse
      ? answer.requirementUnverified ? "unknown" : answer.required ? "required" : "optional"
      : answer.requiredness;
    return {
      id: answer.id, label: answer.label, requiredness,
      value: greenhouse && answer.state !== "ready" ? null : answer.value,
    };
  });
}

async function inspect(page) {
  return page.evaluate(() => {
    const forms = document.forms;
    if (forms.length !== 1 || document.querySelector(
      'iframe, input[type=password], [data-sitekey], [id*="captcha" i], [class*="captcha" i]'
    )) return null;
    return Array.from(forms[0].elements)
      .filter(el => el.matches("input, textarea, select"))
      .map(el => ({
        id: el.id, name: el.name, type: el.type, required: el.required,
        label: el.labels?.length === 1 ? el.labels[0].innerText : "",
        empty: el.value === "", valid: el.validity.valid,
        writable: !el.matches(":disabled, [readonly], [aria-disabled=true]") &&
          !el.closest("[hidden], [inert]") && el.getClientRects().length > 0,
        options: el.type === "select-one" ? Array.from(el.options)
          .filter(o => !o.matches(":disabled") && o.value)
          .map(o => ({ label: o.label, value: o.value })) : [],
      }));
  });
}

const unique = (items, predicate) => {
  const matches = items.filter(predicate);
  return matches.length === 1 ? matches[0] : null;
};

// html is a trusted local template with escaped metadata. Never load an employer URL.
// The only data returned is field status, never the answer or the source HTML.
export async function rehearseFill(browser, html, rows) {
  const context = await browser.newContext({ offline: true, serviceWorkers: "block", javaScriptEnabled: false });
  try {
    await context.route("**/*", route => route.abort());
    const page = await context.newPage();
    await page.setContent('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; form-action \'none\'; base-uri \'none\'">' + html);
    if (page.url() !== "about:blank") throw new Error("Unexpected navigation");
    const controls = await inspect(page);
    if (!controls) return { status: "handoff", fields: [] };
    const fields = [];
    for (const control of controls) {
      const { id, name, type, required } = control;
      const label = normalize(control.label);
      const row = unique(rows, r => normalize(r.label) === label);
      const result = { id, required, status: "manual" };
      fields.push(result);
      if (!label || !id || !name || !control.writable || !control.empty ||
          !unique(controls, c => normalize(c.label) === label) ||
          !unique(controls, c => c.name === name) ||
          row?.requiredness !== (required ? "required" : "optional") ||
          typeof row.value !== "string" || !row.value.trim()) continue;
      const field = page.getByLabel(control.label, { exact: true });
      if (await field.count() !== 1 || !await field.isVisible() ||
          !await field.evaluate((el, id) => el.id === id && document.getElementById(id) === el, id)) continue;
      let target = row.value;
      if (type === "select-one") {
        const choice = unique(control.options, o => normalize(o.label) === normalize(row.value));
        if (!choice || !unique(control.options, o => o.value === choice.value)) continue;
        target = choice.value;
        await field.selectOption({ value: target }, { timeout: 1500 });
      } else if (textTypes.includes(type)) {
        await field.fill(target, { timeout: 1500 });
      } else continue;
      if (await field.evaluate((el, value) => el.value === value && el.validity.valid, target)) {
        result.status = "filled";
      } else {
        if (type === "select-one") await field.selectOption([]);
        else await field.fill("");
        result.status = "invalid";
      }
    }
    return { status: fields.some(f => f.required && f.status !== "filled") ? "handoff" : "review", fields };
  } finally {
    await context.close();
  }
}
