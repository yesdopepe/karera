import type { Page } from "playwright";

import type { AnswerValue, FormField } from "../form";
import { postingUrls } from "../posting";
import { cleanLabel, type FormAdapter } from "./adapter";
import { byName, fillText, passwordField, matchLookup, tidy } from "./controls";

const form = "#application-form";

/** Runs inside the page. Reads the form in the order a person sees it and changes nothing. */
function readControls(selector: string): FormField[] {
  const root = document.querySelector(selector);
  if (!root) return [];
  const text = (node: Element | null | undefined) => {
    if (!node) return "";
    const copy = node.cloneNode(true) as Element;
    copy.querySelectorAll(".required, svg, input, script, style").forEach((item) => item.remove());
    return copy.textContent ?? "";
  };
  const shown = (node: Element) => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden";
  const fields: FormField[] = [];
  const seen = new Set<string>();
  for (const node of root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select")) {
    const { name, type } = node;
    if (!name || seen.has(name) || type === "hidden" || type === "submit" || type === "button") continue;
    // Bot-check fields are recognised elsewhere and are never a question.
    if (/captcha/i.test(name)) continue;
    const box = node.closest(".application-question") ?? node.parentElement;
    const styled = type === "file" || node.classList.contains("select2-hidden-accessible");
    if (!box || !shown(box) || (!styled && type !== "radio" && type !== "checkbox" && !shown(node))) continue;
    seen.add(name);
    const labelNode = box.querySelector(".application-label");
    const required = node.required || box.querySelector(".required, .required-field") !== null;
    const section: FormField["section"] = /^consent\[/.test(name) ? "consent"
      : /^(?:eeo\[|surveysResponses|pronouns|customPronouns)/.test(name) ? "demographic" : "main";
    const help = text(box.querySelector(".application-description, .description")).trim();
    const base = { key: name, required, section, ...(help ? { help: help.slice(0, 600) } : {}) };
    if (type === "radio" || type === "checkbox") {
      const group = [...root.querySelectorAll<HTMLInputElement>(`input[type=${type}]`)].filter((input) => input.name === name);
      const options = group.map((input) => text(input.closest("label")) || input.value);
      fields.push({ ...base, kind: type === "radio" ? "radio" : "checkboxes", options, label: text(labelNode) || options[0] || name });
      continue;
    }
    const label = text(labelNode) || node.getAttribute("placeholder") || name;
    if (type === "file") { fields.push({ ...base, kind: "file", label }); continue; }
    if (node instanceof HTMLSelectElement) {
      const options = [...node.options].filter((option) => option.value !== "").map((option) => option.textContent ?? "");
      fields.push({ ...base, kind: node.multiple ? "multiselect" : "select", label, options });
      continue;
    }
    const kinds: Record<string, FormField["kind"]> = { text: "text", number: "text", email: "email", tel: "phone", url: "url", textarea: "textarea" };
    const kind = name === "phone" ? "phone" : name === "location" && document.querySelector("#selected-location") ? "lookup" : kinds[type] ?? "unknown";
    fields.push({ ...base, kind, label, ...(node.maxLength > 0 ? { maxLength: node.maxLength } : {}) });
  }
  return fields;
}

const named = (page: Page, key: string) => page.locator(`${form} ${byName(key)}:not([type=hidden])`);

async function current(page: Page, field: FormField): Promise<AnswerValue | null> {
  const controls = named(page, field.key);
  if (field.kind === "radio" || field.kind === "checkboxes") {
    const checked = await controls.evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).checked));
    const values = (field.options ?? []).filter((_, index) => checked[index]);
    return field.kind === "radio" ? values[0] ?? null : values;
  }
  if (field.kind === "select" || field.kind === "multiselect") {
    const chosen = await controls.first().evaluate((node) => [...(node as HTMLSelectElement).selectedOptions].filter((option) => option.value !== "").map((option) => option.textContent ?? ""));
    const values = chosen.map(cleanLabel);
    return field.kind === "select" ? values[0] ?? null : values;
  }
  if (field.kind === "file") return await controls.first().evaluate((node) => (node as HTMLInputElement).files?.[0]?.name ?? null);
  if (field.kind === "lookup" && !await page.locator("#selected-location").inputValue()) return null;
  return controls.first().inputValue();
}

export const leverV1: FormAdapter = {
  version: "lever-v1",
  policy: (posting) => {
    const target = new URL(postingUrls(posting).form);
    return {
      hosts: [target.hostname, "cdn.lever.co", "cdn.eu.lever.co", "lever-client-logos.s3.us-west-2.amazonaws.com", "lever-client-logos.s3.amazonaws.com"],
      uploadHosts: [],
      isSubmission: (url, method) => method === "POST" && url.hostname === target.hostname && url.pathname.toLowerCase() === target.pathname.toLowerCase(),
      isLookup: (url) => url.hostname === target.hostname && url.pathname === "/searchLocations",
    };
  },

  async open(page, posting) {
    const response = await page.goto(postingUrls(posting).form, { waitUntil: "domcontentloaded", timeout: 30_000 });
    const status = response?.status() ?? 0;
    if (status === 404 || status === 410 || !new URL(page.url()).pathname.toLowerCase().includes(posting.id)) return { state: "closed" };
    if (status >= 400) return { state: "unrecognised" };
    await page.locator(form).or(passwordField(page)).first().waitFor({ state: "attached", timeout: 15_000 }).catch(() => undefined);
    if (await passwordField(page).count()) return { state: "login" };
    if (!await page.locator(form).count()) return { state: "unrecognised" };
    await page.waitForLoadState("load", { timeout: 15_000 }).catch(() => undefined);
    const captcha = await page.locator("[data-sitekey], .h-captcha, .g-recaptcha, .cf-turnstile, iframe[src*='captcha']").count() > 0;
    return { state: "form", captcha };
  },

  async read(page) {
    const raw = await page.evaluate(readControls, form);
    return raw.map((field) => ({ ...field, label: cleanLabel(field.label), ...(field.options ? { options: field.options.map(cleanLabel) } : {}) }));
  },

  async attachResume(page, field, file) {
    await named(page, field.key).first().setInputFiles({ name: file.name, mimeType: file.mimeType, buffer: file.buffer });
    return await current(page, field) === file.name;
  },

  async fill(page, field, value) {
    const controls = named(page, field.key);
    const wanted = (Array.isArray(value) ? value : [value]).filter((item) => item !== "");
    if (field.kind === "radio" || field.kind === "checkboxes") {
      if (wanted.some((item) => !field.options?.includes(item))) return null;
      for (const [index, option] of (field.options ?? []).entries()) {
        // A radio button cannot be cleared, only replaced.
        if (wanted.includes(option)) await controls.nth(index).check({ force: true });
        else if (field.kind === "checkboxes") await controls.nth(index).uncheck({ force: true });
      }
    } else if (field.kind === "select" || field.kind === "multiselect") {
      const values = await controls.first().evaluate((node) => [...(node as HTMLSelectElement).options].map((option) => ({ value: option.value, text: option.textContent ?? "" })));
      const chosen = wanted.map((item) => values.find((option) => option.value !== "" && cleanLabel(option.text) === item)?.value);
      if (chosen.some((item) => item === undefined)) return null;
      await controls.first().selectOption(chosen.length || field.kind === "multiselect" ? chosen as string[] : "", { force: true });
    } else if (field.kind === "lookup" && wanted.length) {
      const input = controls.first();
      await input.click();
      await input.pressSequentially(wanted[0]!, { delay: 15 });
      const results = page.locator(".dropdown-location");
      let index = -1;
      for (let attempt = 0; attempt < 24 && index < 0; attempt += 1) {
        await page.waitForTimeout(250);
        index = matchLookup((await results.allTextContents()).map(tidy), wanted[0]!);
      }
      if (index < 0) { await input.fill(""); await input.blur(); return null; }
      await results.nth(index).click();
    } else {
      await fillText(controls.first(), wanted[0] ?? "");
    }
    return current(page, field);
  },

  current,

  async submit(page) {
    const button = page.locator("#btn-submit");
    await (await button.count() ? button : page.locator(`${form} button[type=submit]`)).first().click();
  },

  async confirmation(page, posting) {
    const target = new URL(postingUrls(posting).posting);
    const here = new URL(page.url());
    if (here.hostname !== target.hostname || here.pathname.toLowerCase() !== target.pathname.toLowerCase() + "/thanks") return null;
    const text = tidy(await page.locator("body").innerText());
    const sentence = /[^.!?]*(?:submitted|received|thank you|thanks for|teşekkür|alındı)[^.!?]*[.!?]?/iu.exec(text)?.[0];
    return sentence ? tidy(sentence).slice(0, 600) : null;
  },
};
