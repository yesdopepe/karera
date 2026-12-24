import type { Page } from "playwright";

import type { AnswerValue, FormField } from "../form";
import { postingUrls } from "../posting";
import { cleanLabel, type FormAdapter } from "./adapter";
import { byId, byName, fillText, passwordField, matchLookup, tidy } from "./controls";

const form = "#application-form";

/** Runs inside the page. Reads the form in the order a person sees it and changes nothing. */
function readControls(selector: string): FormField[] {
  const root = document.querySelector(selector);
  if (!root) return [];
  const text = (node: Element | null | undefined) => {
    if (!node) return "";
    const copy = node.cloneNode(true) as Element;
    copy.querySelectorAll(".required, [aria-hidden=true], svg").forEach((item) => item.remove());
    return copy.textContent ?? "";
  };
  const find = (id: string) => document.getElementById(id);
  const section = (node: Element, key: string): FormField["section"] =>
    key.startsWith("gdpr_") || node.closest("[class*='data-compliance']") ? "consent"
      : node.closest("#demographic-section, .eeoc__container, .eeoc__question__wrapper, [class*='demographic']") ? "demographic"
        : node.closest(".education--container") ? "education" : "main";
  const fields: FormField[] = [];
  const seen = new Set<string>();
  const add = (node: Element, field: Omit<FormField, "section" | "help">) => {
    if (!field.key || seen.has(field.key)) return;
    seen.add(field.key);
    const help = text(find(field.key + "-description")).trim();
    fields.push({ ...field, section: section(node, field.key), ...(help ? { help: help.slice(0, 600) } : {}) });
  };
  for (const node of root.querySelectorAll<HTMLElement>("input, textarea, select, .checkbox")) {
    if (node.matches(".checkbox")) {
      const inputs = [...node.querySelectorAll<HTMLInputElement>("input[type=checkbox], input[type=radio]")];
      const first = inputs[0];
      if (!first) continue;
      const options = inputs.map((input) => text(root.querySelector(`label[for="${CSS.escape(input.id)}"]`)) || input.value);
      // A lone tick box carries its whole question in its own label.
      add(node, {
        key: node.id || first.name, kind: first.type === "radio" ? "radio" : "checkboxes", options,
        label: text(node.querySelector("legend")) || text(find(node.id + "-label")) || options[0] || "",
        required: node.getAttribute("aria-required") === "true" || node.querySelector("[aria-required=true]") !== null || first.required,
      });
      continue;
    }
    if (node.closest(".checkbox, .iti__dropdown-content, [aria-hidden=true]")) continue;
    const input = node as HTMLInputElement;
    if (input.type === "hidden" || input.type === "submit" || input.type === "button") continue;
    // Bot-check fields are recognised elsewhere and are never a question.
    if (/captcha|turnstile/i.test(input.name + input.id)) continue;
    if (input.type === "file") {
      const group = node.closest(".file-upload");
      add(node, {
        key: input.id || input.name, kind: "file", label: text(group?.querySelector("[id^=upload-label]")) || input.id,
        required: group?.getAttribute("aria-required") === "true" || input.required,
      });
      continue;
    }
    const label = text(find(input.id + "-label")) || text(input.id ? root.querySelector(`label[for="${CSS.escape(input.id)}"]`) : null)
      || input.getAttribute("aria-label") || "";
    const required = input.getAttribute("aria-required") === "true" || input.required;
    if (input.getAttribute("role") === "combobox") {
      const many = node.closest(".select__container")?.querySelector(".select__value-container--is-multi") !== null;
      const lookup = /^(?:candidate-location$|(?:school|degree|discipline)--)/.test(input.id);
      add(node, { key: input.id, kind: lookup ? "lookup" : many || input.id.endsWith("[]") ? "multiselect" : "select", label, required });
      continue;
    }
    const kinds: Record<string, FormField["kind"]> = { text: "text", "": "text", number: "text", search: "text", email: "email", tel: "phone", url: "url", textarea: "textarea" };
    const kind = node.tagName === "TEXTAREA" ? "textarea" : input.id === "email" ? "email" : kinds[input.type] ?? "unknown";
    add(node, { key: input.id || input.name, kind, label, required, ...(input.maxLength > 0 ? { maxLength: input.maxLength } : {}) });
  }
  return fields;
}

const menu = (page: Page, key: string) => page.locator(byId(`react-select-${key}-listbox`)).getByRole("option");
const control = (page: Page, key: string) => page.locator(".select__container").filter({ has: page.locator(byId(key)) });

async function openMenu(page: Page, key: string): Promise<boolean> {
  const input = page.locator(byId(key));
  // The page may still be starting up, so the first click can be lost.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (await input.getAttribute("aria-expanded") !== "true") await control(page, key).locator(".select__control").click();
    const shown = await menu(page, key).first().waitFor({ timeout: 1_500 }).then(() => true, () => false);
    if (shown) return true;
  }
  return false;
}

const optionTexts = async (page: Page, key: string) => (await menu(page, key).allTextContents()).map(tidy);

/** The phone country menu lists "Turkey +90" and then shows a flag and "+90". Returns the listed text, or null when it is not clear which one. */
async function countryOfDialCode(page: Page, field: FormField, code: string): Promise<string | null> {
  const listed = (field.options ?? []).filter((option) => option.endsWith(" " + code));
  if (listed.length < 2) return listed[0] ?? null;
  // +1 and +44 belong to several countries. Only the flag tells them apart.
  const flags = (names: string[]) => names.map((name) => /\biti__[a-z]{2}\b/.exec(name)?.[0] ?? null);
  const className = (nodes: Element[]) => nodes.map((node) => node.querySelector(".iti__flag")?.className ?? "");
  const [chosen] = flags(await control(page, field.key).locator(".select__single-value").evaluateAll(className));
  if (!chosen || !await openMenu(page, field.key)) return null;
  const index = flags(await menu(page, field.key).evaluateAll(className)).indexOf(chosen);
  const text = index < 0 ? null : (await optionTexts(page, field.key))[index] ?? null;
  await page.keyboard.press("Escape");
  return text !== null && listed.includes(text) ? text : null;
}

async function current(page: Page, field: FormField): Promise<AnswerValue | null> {
  if (field.kind === "select" || field.kind === "lookup") {
    const shown = control(page, field.key).locator(".select__single-value");
    if (!await shown.count()) return null;
    const value = tidy(await shown.first().textContent() ?? "");
    // Without a clear match the code stays visible, so it can never pass for the approved country.
    return field.key === "country" && /^\+\d+$/.test(value) ? await countryOfDialCode(page, field, value) ?? value : value;
  }
  if (field.kind === "multiselect") return (await control(page, field.key).locator(".select__multi-value__label").allTextContents()).map(tidy);
  if (field.kind === "radio" || field.kind === "checkboxes") {
    const chosen = await page.locator(byId(field.key)).locator("input:checked").evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).labels?.[0]?.textContent ?? ""));
    const values = chosen.map(cleanLabel);
    return field.kind === "radio" ? values[0] ?? null : values;
  }
  if (field.kind === "file") {
    const group = page.locator(".file-upload").filter({ has: page.locator(byId(field.key)) });
    const name = page.locator(`.file-upload[aria-labelledby="upload-label-${field.key}"] .file-upload__filename`).or(group.locator(".file-upload__filename"));
    return await name.count() ? tidy(await name.first().textContent() ?? "") : null;
  }
  return page.locator(byId(field.key)).inputValue();
}

/** Takes out what a menu already has selected. Some menus do not allow it, and then the value stays visible. */
async function clearMenu(page: Page, field: FormField): Promise<void> {
  const input = page.locator(byId(field.key));
  const count = async () => { const shown = await current(page, field); return Array.isArray(shown) ? shown.length : shown ? 1 : 0; };
  for (let left = await count(); left > 0; ) {
    await input.focus();
    await page.keyboard.press("Backspace");
    const now = await count();
    if (now >= left) break;
    left = now;
  }
  await page.keyboard.press("Escape");
}

export const greenhouseV1: FormAdapter = {
  version: "greenhouse-v1",
  policy: ({ board, id }) => ({
    hosts: ["job-boards.greenhouse.io", "boards.greenhouse.io", "job-boards.cdn.greenhouse.io", "s2-recruiting.cdn.greenhouse.io", "api-geocode-earth-proxy.greenhouse.io"],
    uploadHosts: ["grnhse-prod-jben-us-east-1.s3.amazonaws.com"],
    isSubmission: (url, method) => method === "POST" && url.hostname === "boards.greenhouse.io" && url.pathname.toLowerCase() === `/${board}/jobs/${id}`,
    isLookup: (url) => url.hostname === "api-geocode-earth-proxy.greenhouse.io"
      || (url.hostname === "boards.greenhouse.io" && url.pathname.toLowerCase().startsWith(`/v1/boards/${board}/education/`)),
  }),

  async open(page, posting) {
    const response = await page.goto(postingUrls(posting).form, { waitUntil: "domcontentloaded", timeout: 30_000 });
    const status = response?.status() ?? 0;
    const here = new URL(page.url());
    if (status === 404 || status === 410 || !here.pathname.toLowerCase().includes("/jobs/" + posting.id)) return { state: "closed" };
    if (status >= 400) return { state: "unrecognised" };
    await page.locator(form).or(passwordField(page)).first().waitFor({ state: "attached", timeout: 15_000 }).catch(() => undefined);
    if (await passwordField(page).count()) return { state: "login" };
    if (!await page.locator(form).count()) return { state: "unrecognised" };
    // Typing before the page has started up would be thrown away.
    await page.waitForLoadState("load", { timeout: 15_000 }).catch(() => undefined);
    await page.waitForFunction((selector) => {
      if (!("__remixContext" in window)) return true;
      const node = document.querySelector(selector);
      return node !== null && Object.keys(node).some((key) => key.startsWith("__react"));
    }, form, { timeout: 15_000 }).catch(() => undefined);
    const html = await page.content();
    const marked = await page.locator("[data-sitekey], .g-recaptcha, .h-captcha, .cf-turnstile, iframe[src*='captcha']").count() > 0;
    return { state: "form", captcha: marked || /"disable_captcha":\s*false/.test(html) || /"use_cloudflare_turnstile":\s*true/.test(html) };
  },

  async read(page, known = []) {
    const raw = await page.evaluate(readControls, form);
    const fields: FormField[] = [];
    for (const field of raw) {
      const earlier = known.find(({ key, label }) => key === field.key && label === cleanLabel(field.label));
      if (earlier) { fields.push({ ...earlier, required: field.required }); continue; }
      const item: FormField = { ...field, label: cleanLabel(field.label) };
      if (field.options) item.options = field.options.map(cleanLabel);
      if (field.kind === "select" || field.kind === "multiselect") {
        // Options exist only while the menu is open.
        if (await openMenu(page, field.key)) item.options = [...new Set(await optionTexts(page, field.key))];
        else item.kind = "unknown";
        await page.keyboard.press("Escape");
      }
      fields.push(item);
    }
    return fields;
  },

  async attachResume(page, field, file) {
    await page.locator(byId(field.key)).setInputFiles({ name: file.name, mimeType: file.mimeType, buffer: file.buffer });
    const name = page.locator(`.file-upload[aria-labelledby="upload-label-${field.key}"] .file-upload__filename`);
    return name.waitFor({ timeout: 30_000 }).then(() => true, () => false);
  },

  async fill(page, field, value) {
    const empty = Array.isArray(value) ? value.length === 0 : value === "";
    if (empty && (field.kind === "select" || field.kind === "multiselect" || field.kind === "lookup")) {
      await clearMenu(page, field);
    } else if (field.kind === "select" || field.kind === "multiselect") {
      let chosen: AnswerValue = value;
      if (Array.isArray(value)) {
        // A chosen option is no longer in the menu, so keep it, or start over when the form chose something else.
        const before = await current(page, field);
        const kept = Array.isArray(before) && before.every((item) => value.includes(item)) ? before : [];
        if (!kept.length) await clearMenu(page, field);
        chosen = value.filter((item) => !kept.includes(item));
      }
      for (const wanted of Array.isArray(chosen) ? chosen : [chosen]) {
        if (!await openMenu(page, field.key)) return null;
        const index = (await optionTexts(page, field.key)).indexOf(wanted);
        if (index < 0) { await page.keyboard.press("Escape"); return null; }
        await menu(page, field.key).nth(index).click();
      }
    } else if (field.kind === "lookup" && !Array.isArray(value)) {
      const input = page.locator(byId(field.key));
      await control(page, field.key).locator(".select__control").click();
      await input.pressSequentially(value, { delay: 15 });
      let index = -1;
      // Results arrive in steps while the search runs.
      for (let attempt = 0; attempt < 24 && index < 0; attempt += 1) {
        await page.waitForTimeout(250);
        index = matchLookup(await optionTexts(page, field.key), value);
      }
      if (index < 0) {
        await input.fill("");
        await page.keyboard.press("Escape");
        return null;
      }
      await menu(page, field.key).nth(index).click();
    } else if (field.kind === "radio" || field.kind === "checkboxes") {
      const group = page.locator(byId(field.key)).or(page.locator(".checkbox").filter({ has: page.locator(byName(field.key)) })).first();
      const inputs = group.locator("input[type=checkbox], input[type=radio]");
      const wanted = (Array.isArray(value) ? value : [value]).filter((item) => item !== "");
      if (wanted.some((item) => !field.options?.includes(item))) return null;
      for (const [index, option] of (field.options ?? []).entries()) {
        // A radio button cannot be cleared, only replaced.
        if (wanted.includes(option)) await inputs.nth(index).check({ force: true });
        else if (field.kind === "checkboxes") await inputs.nth(index).uncheck({ force: true });
      }
    } else if (!Array.isArray(value)) {
      await fillText(page.locator(byId(field.key)), value);
    }
    return current(page, field);
  },

  current,

  async submit(page) {
    await page.locator(`${form} .application--submit button[type=submit]`).click();
  },

  async confirmation(page, { board, id }) {
    const here = new URL(page.url());
    if (here.hostname !== "job-boards.greenhouse.io" || here.pathname.toLowerCase() !== `/${board}/jobs/${id}/confirmation`) return null;
    const content = page.locator(".confirmation__content, .confirmation").first();
    if (!await content.waitFor({ timeout: 5_000 }).then(() => true, () => false)) return null;
    return tidy(await content.innerText()).slice(0, 600) || null;
  },
};
