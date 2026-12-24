// Local copies of the structure of the public Greenhouse and Lever forms: the same ids, classes,
// request paths and order of events, with invented questions. No employer text and no real people.

export type FormVariant = {
  captcha?: boolean; login?: boolean; closed?: boolean;
  /** The board now lives on the employer's own site. */
  elsewhere?: boolean;
  /** The employer edited the form after it was reviewed. */
  extraQuestion?: boolean;
  unknownRequired?: boolean;
  preselected?: boolean;
  noResume?: boolean;
};

const text = (id: string, label: string, options: { required?: boolean; type?: string; max?: number } = {}) => `
<div class="field-wrapper"><div class="text-input-wrapper"><div class="input-wrapper">
<label id="${id}-label" for="${id}" class="label">${label}${options.required ? "<span aria-hidden=\"true\">*</span>" : ""}</label>
<input id="${id}" class="input input__single-line" aria-label="${label}" aria-required="${options.required === true}" type="${options.type ?? "text"}" maxlength="${options.max ?? 255}" value="">
</div></div></div>`;
const area = (id: string, label: string, required: boolean) => `
<div class="field-wrapper"><label id="${id}-label" for="${id}">${label}${required ? "<span aria-hidden=\"true\">*</span>" : ""}</label>
<textarea id="${id}" aria-required="${required}"></textarea><div id="${id}-description">Two or three sentences.</div></div>`;
const combo = (id: string, label: string, required: boolean, options: string[] | "remote", many = false) => `
<div class="select"><div class="select__container" data-options='${JSON.stringify(options).replace(/'/g, "&#39;")}' data-many="${many}">
<label id="${id}-label" for="${id}" class="label select__label">${label}${required ? "<span aria-hidden=\"true\">*</span>" : ""}</label>
<div class="select__control"><div class="select__value-container${many ? " select__value-container--is-multi" : ""}">
<div class="values"></div><input class="select__input" id="${id}" role="combobox" aria-expanded="false" aria-labelledby="${id}-label" aria-required="${required}" type="text" autocomplete="off">
</div></div>${required ? "<input required tabindex=\"-1\" aria-hidden=\"true\" value=\"\" style=\"display:none\">" : ""}</div></div>`;
const file = (id: string, label: string, required: boolean) => `
<div role="group" aria-labelledby="upload-label-${id}" aria-required="${required}" class="file-upload" data-allow-s3="true">
<div id="upload-label-${id}">${label}${required ? "<span class=\"required\">*</span>" : ""}</div>
<div class="file-upload__wrapper"><input id="${id}" class="visually-hidden" type="file" accept=".pdf,.doc,.docx,.txt,.rtf"></div></div>`;
const boxes = (id: string, label: string, options: string[], checked: string | null = null) => `
<fieldset class="checkbox" id="${id}" aria-required="true"><legend class="label">${label} <span class="required">*</span></legend>
${options.map((option, index) => `<div class="checkbox__wrapper"><input type="checkbox" id="${id}_${index}" name="${id}" value="${index}"${option === checked ? " checked" : ""}><label for="${id}_${index}">${option}</label></div>`).join("")}</fieldset>`;

export const greenhouseCountries = ["Afghanistan +93", "Canada +1", "Turkey +90", "United Kingdom +44", "United States +1"];

export function greenhouseForm(board: string, id: string, variant: FormVariant): string {
  if (variant.login) return `<!doctype html><title>Sign in</title><form><input name="user"><input type="password" name="password"></form>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Job application</title><style>.visually-hidden{position:absolute;opacity:0}</style>
<script>window.boardConfiguration = {"board":"${board}","disable_captcha":${variant.captcha !== true},"use_cloudflare_turnstile":false};</script>
${variant.captcha ? "<script src=\"https://www.recaptcha.net/recaptcha/enterprise.js\"></script>" : ""}</head><body><h1>Data Engineer</h1>
<form method="get" id="application-form" class="application--form"><div class="application--questions">
${text("first_name", "First Name", { required: true })}${text("last_name", "Last Name", { required: true })}
${text("preferred_name", "Preferred First Name")}${text("email", "Email", { required: true })}
<fieldset class="phone-input"><legend>Phone</legend>${combo("country", "Country", true, greenhouseCountries)}
${text("phone", "Phone", { required: true, type: "tel" })}
<div class="iti__dropdown-content" style="display:none"><input type="search" class="iti__search-input" role="combobox" aria-expanded="true"></div></fieldset>
${combo("candidate-location", "Location (City)", true, "remote")}
${file("resume", "Resume/CV", true)}${file("cover_letter", "Cover Letter", false)}
<div class="education--container">${combo("school--0", "School", false, "remote")}${combo("degree--0", "Degree", false, "remote")}</div>
</div><hr><div class="application--questions">
${text("question_101", "LinkedIn Profile", { required: true })}
${combo("question_102", "Which team interests you most?", true, ["Data", "Platform"])}
${combo("question_103[]", "Which languages do you use?", false, ["Python", "TypeScript", "Go"], true)}
${area("question_104", "Describe a project you are proud of", true)}
${combo("question_105", "Are you legally authorized to work in Türkiye?", true, ["Yes", "No"])}
<div id="follow-up"></div>
${boxes("question_106[]", "Where have you used Python?", ["At work", "At university", "In open source"], variant.preselected ? "At university" : null)}
${variant.extraQuestion ? text("question_199", "Notice period in weeks", { required: true }) : ""}
${variant.unknownRequired ? "<label for=\"question_198\">Favourite colour</label><input id=\"question_198\" type=\"color\" aria-required=\"true\">" : ""}
</div>
<div class="eeoc__container">${combo("gender", "Gender", false, ["Female", "Male", "Decline to self identify"])}</div>
<fieldset class="checkbox" id="gdpr_consent_given" aria-required="true"><div class="checkbox__wrapper"><input type="checkbox" id="gdpr_consent_given_1" name="gdpr_consent_given" value="1"><label for="gdpr_consent_given_1">I agree that Example Company may store my data for 180 days.</label></div></fieldset>
<p id="submit-error" aria-live="polite"></p>
<div class="application--submit"><button type="submit">Submit application</button></div></form>
<script>(${greenhouseScript.toString()})(${JSON.stringify({ board, id, captcha: variant.captcha === true, preselected: variant.preselected === true })});</script></body></html>`;
}

function greenhouseScript({ board, id, captcha, preselected }: { board: string; id: string; captcha: boolean; preselected: boolean }) {
  const answers: Record<string, string | string[]> = {};
  const api = "https://boards.greenhouse.io";
  const flag = (option: string) => ({ Afghanistan: "af", Canada: "ca", Turkey: "tr", "United Kingdom": "gb", "United States": "us" })[option.replace(/ \+\d+$/, "")] ?? "";
  const show = (container: HTMLElement, input: HTMLInputElement) => {
    const value = answers[input.id];
    container.querySelector(".values")!.innerHTML = (Array.isArray(value) ? value : value ? [value] : [])
      .map(() => `<div class="${Array.isArray(value) ? "select__multi-value__label" : "select__single-value"}"></div>`).join("");
    container.querySelectorAll(".values > div").forEach((node, index) => { node.textContent = Array.isArray(value) ? value[index]! : value as string; });
    // The real phone country menu lists "Turkey +90" and then shows only a flag and "+90".
    if (input.id === "country" && typeof value === "string") {
      container.querySelector(".values > div")!.innerHTML = `<div class="iti__flag iti__${flag(value)}"></div><span>${/\+\d+$/.exec(value)![0]}</span>`;
    }
    // The widget's hidden "required" marker goes away once something is chosen.
    container.querySelector("input[aria-hidden=true]")?.remove();
    if (input.id === "question_105") {
      const slot = document.getElementById("follow-up")!;
      if (value === "No" && !slot.firstChild) slot.innerHTML = "<div class=\"field-wrapper\"><label id=\"question_110-label\" for=\"question_110\">When could you start?<span aria-hidden=\"true\">*</span></label><input id=\"question_110\" type=\"text\" aria-required=\"true\"></div>";
      if (value !== "No") slot.innerHTML = "";
    }
  };
  const wire = (container: HTMLElement) => {
    const input = container.querySelector<HTMLInputElement>("input[role=combobox]")!;
    const fixed = JSON.parse(container.dataset.options!) as string[] | "remote";
    const many = container.dataset.many === "true";
    const close = () => { container.querySelector("[role=listbox]")?.remove(); input.setAttribute("aria-expanded", "false"); };
    const list = (options: string[]) => {
      close();
      input.setAttribute("aria-expanded", "true");
      const box = document.createElement("div");
      box.id = `react-select-${input.id}-listbox`;
      box.setAttribute("role", "listbox");
      const chosen = answers[input.id];
      for (const option of options.filter((item) => !Array.isArray(chosen) || !chosen.includes(item))) {
        const row = document.createElement("div");
        row.setAttribute("role", "option");
        row.textContent = option;
        if (input.id === "country") row.insertAdjacentHTML("afterbegin", `<div class="iti__flag iti__${flag(option)}"></div>`);
        row.addEventListener("click", (event) => {
          event.stopPropagation();
          answers[input.id] = many ? [...(answers[input.id] as string[] ?? []), option] : option;
          input.value = "";
          close();
          show(container, input);
        });
        box.append(row);
      }
      container.append(box);
    };
    container.querySelector(".select__control")!.addEventListener("click", () => {
      input.focus();
      if (container.querySelector("[role=listbox]")) return close();
      if (fixed !== "remote") list(fixed);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") close();
      if (event.key !== "Backspace" || input.value) return;
      const value = answers[input.id];
      if (Array.isArray(value)) value.pop();
      else delete answers[input.id];
      show(container, input);
    });
    let timer = 0;
    input.addEventListener("input", () => {
      if (fixed !== "remote" || !input.value) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void (async () => {
        const kind = input.id === "candidate-location" ? "https://api-geocode-earth-proxy.greenhouse.io/v1/autocomplete?text="
          : `${api}/v1/boards/${board}/education/${input.id.startsWith("school") ? "schools" : "degrees"}?term=`;
        list(await (await fetch(kind + encodeURIComponent(input.value))).json() as string[]);
      })(), 150);
    });
    if (preselected && input.id === "question_102") { answers[input.id] = "Platform"; show(container, input); }
    if (preselected && input.id === "question_103[]") { answers[input.id] = ["Python"]; show(container, input); }
  };
  document.querySelectorAll<HTMLElement>(".select__container").forEach(wire);

  // The real page asks for its upload address while loading and uploads as soon as a file is chosen.
  const presigned = fetch(`${api}/uncacheable_attributes/presigned_fields?fields[]=resume`).then((response) => response.json() as Promise<{ url: string; key: string }>);
  document.querySelectorAll<HTMLInputElement>("input[type=file]").forEach((input) => input.addEventListener("change", () => void (async () => {
    const group = input.closest(".file-upload")!;
    const chosen = input.files![0]!;
    const fields = await presigned;
    const body = new FormData();
    body.append("key", fields.key);
    body.append("file", chosen);
    // Like the real page: a bar until the upload reports 100%, and only then the file name.
    let progress = 0;
    group.querySelector(".file-upload__wrapper")!.innerHTML = "<div role=\"progressbar\" class=\"file-upload__progressbar\"></div>";
    const stored = await new Promise<boolean>((resolve) => {
      const upload = new XMLHttpRequest();
      upload.upload.onprogress = ({ loaded, total }) => { progress = loaded / total * 100; };
      upload.onloadend = () => resolve(upload.status >= 200 && upload.status < 300);
      upload.open("POST", fields.url);
      upload.send(body);
    });
    if (!stored) return;
    answers[input.id] = fields.url + "/" + fields.key;
    if (progress < 100) return;
    group.querySelector(".file-upload__wrapper")!.innerHTML = "<div class=\"file-upload__filename\"><p></p></div>";
    group.querySelector(".file-upload__filename p")!.textContent = chosen.name;
  })()));

  document.getElementById("application-form")!.addEventListener("submit", (event) => {
    event.preventDefault();
    void send();
  });
  async function send() {
    const error = document.getElementById("submit-error")!;
    document.querySelectorAll<HTMLInputElement>("#application-form input:not([type=file]):not([type=checkbox]):not([role=combobox]):not([aria-hidden]), #application-form textarea").forEach((input) => { if (input.id) answers[input.id] = input.value; });
    document.querySelectorAll<HTMLInputElement>("#application-form input[type=checkbox]:checked").forEach((input) => { answers[input.name] = [...(answers[input.name] as string[] ?? []), input.labels![0]!.textContent!]; });
    const missing = [...document.querySelectorAll("#application-form [aria-required=true]")].filter((node) => {
      const value = answers[node.id];
      return !value || value.length === 0;
    }).filter((node) => !node.classList.contains("file-upload"));
    if (missing.length || !answers.resume) { error.textContent = "Please complete the required fields."; return; }
    if (captcha) { error.textContent = "Please confirm you are not a robot."; return; }
    const response = await fetch(`${api}/${board}/jobs/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job_application: answers }) }).catch(() => null);
    if (response?.ok) window.location.assign(`/${board}/jobs/${id}/confirmation`);
    else {
      error.textContent = "Something went wrong. Please try again.";
      // The real page can also try again by itself.
      if (response) void fetch(`${api}/${board}/jobs/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => null);
    }
  }
}

export const greenhouseConfirmation = `<!doctype html><title>Thank you</title><div class="confirmation"><div class="confirmation__content"><h1>Thank you for applying.</h1><p>Your application has been received.</p></div></div>`;

const card = "0e0cf60a-07b7-43d8-a591-369dcbbf9154";
export const leverUniversities = ["OTHER", "BOĞAZİÇİ ÜNİVERSİTESİ", "KARERA ÜNİVERSİTESİ"];
const question = (label: string, control: string, required = false) => `<li class="application-question custom-question"><div>
<div class="application-label full-width"><div class="text">${label}${required ? "<span class=\"required\">✱</span>" : ""}</div></div>
<div class="application-field full-width${required ? " required-field" : ""}">${control}</div></div></li>`;
const standard = (label: string, control: string, required = false) => `<li class="application-question"><label><div class="application-label">${label}${required ? "<span class=\"required\">✱</span>" : ""}</div><div class="application-field">${control}</div></label></li>`;
const choices = (type: "radio" | "checkbox", name: string, options: string[], required: boolean) => `<ul>${options.map((option) =>
  `<li><label><input type="${type}" name="${name}" value="${option}"${required && type === "radio" ? " required" : ""}><span class="application-answer-alternative">${option}</span></label></li>`).join("")}</ul>`;
const select = (name: string, options: string[], attributes = "") => `<div class="application-dropdown"><select name="${name}" ${attributes}><option value="">Select...</option>${options.map((option) => `<option value="${option}">${option}</option>`).join("")}</select></div>`;

export function leverForm(board: string, id: string, variant: FormVariant): string {
  if (variant.login) return `<!doctype html><title>Sign in</title><form><input name="user"><input type="password" name="password"></form>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>Example Company - Data Engineer</title>
<style>.hidden{display:none}.invisible-resume-upload{position:absolute;opacity:0}.select2-hidden-accessible{position:absolute;width:1px;height:1px;clip:rect(0 0 0 0)}</style>
${variant.captcha ? "<script src=\"https://js.hcaptcha.com/1/api.js\"></script>" : ""}</head><body>
<form id="application-form" enctype="multipart/form-data" method="POST" action="/${board}/${id}/apply">
<ul>${variant.noResume ? "" : standard("Resume/CV ", "<a class=\"visible-resume-upload\"><input class=\"application-file-input invisible-resume-upload\" id=\"resume-upload-input\" name=\"resume\" tabindex=\"-1\" type=\"file\"></a>", true)}
${standard("Full name", "<input type=\"text\" name=\"name\" required>", true)}
${standard("Email", "<input name=\"email\" type=\"email\" required>", true)}
${standard("Phone ", "<input type=\"text\" name=\"phone\" required>", true)}
${standard("Current location ", "<input class=\"location-input\" id=\"location-input\" type=\"text\" maxlength=\"100\" name=\"location\" required><input id=\"selected-location\" type=\"hidden\" name=\"selectedLocation\"><div class=\"dropdown-container\" style=\"display:none\"><div class=\"dropdown-results\"></div></div>", true)}
${standard("Current company ", "<input type=\"text\" name=\"org\">")}</ul>
<h4>Links</h4><ul>${standard("LinkedIn URL", "<input type=\"text\" name=\"urls[LinkedIn]\" required>", true)}${standard("GitHub URL", "<input type=\"text\" name=\"urls[GitHub]\">")}</ul>
<div data-qa="additional-cards"><h4>Questions</h4><input type="hidden" value="{}" name="cards[${card}][baseTemplate]"><ul>
${question("University", select(`cards[${card}][field0]`, leverUniversities, "class=\"select2-hidden-accessible\" aria-hidden=\"true\" tabindex=\"-1\" required"), true)}
${question("Can you work from the Istanbul office three days a week?", choices("radio", `cards[${card}][field1]`, ["Yes", "No"], true), true)}
${question("Which tools have you used?", choices("checkbox", `cards[${card}][field2]`, ["Python", "PostgreSQL", "Excel"], true), true)}
${question("Tell us about a project", `<textarea class="card-field-input" name="cards[${card}][field3]" required></textarea>`, true)}
${variant.extraQuestion ? question("Notice period in weeks", `<input type="text" name="cards[${card}][field4]" required>`, true) : ""}
</ul></div>
<div class="eeo-section"><div class="application-question"><label><div class="application-label">Gender</div><div class="application-field">${select("eeo[gender]", ["Male", "Female", "Decline to self-identify"])}</div></label></div>
<div class="application-question hidden"><label><div class="application-label">Signature</div><input name="eeo[disabilitySignature]"></label></div></div>
<input type="hidden" name="accountId" value="synthetic"><input id="hcaptchaResponseInput" type="hidden" name="h-captcha-response" value=""><button id="hcaptchaSubmitBtn" type="submit" class="hidden"></button>
<ul><li class="application-question"><div class="application-field"><ul><li><label><input type="hidden" name="consent[marketing]" value="0"><input type="checkbox" name="consent[marketing]" value="1"${variant.preselected ? " checked" : ""}><p class="application-answer-alternative">Yes, Example Company can contact me about future job opportunities.</p></label></li></ul></div></li></ul>
${variant.captcha ? "<div id=\"h-captcha\" class=\"h-captcha\" data-sitekey=\"00000000-0000-0000-0000-000000000000\"></div>" : ""}
<button id="btn-submit" type="button">Submit application</button></form>
<script>(${leverScript.toString()})(${JSON.stringify({ captcha: variant.captcha === true })});</script></body></html>`;
}

function leverScript({ captcha }: { captcha: boolean }) {
  const input = document.querySelector<HTMLInputElement>("#location-input")!;
  const selected = document.querySelector<HTMLInputElement>("#selected-location")!;
  const container = document.querySelector<HTMLElement>(".dropdown-container")!;
  const results = document.querySelector<HTMLElement>(".dropdown-results")!;
  let timer = 0;
  input.addEventListener("input", () => {
    container.style.display = "block";
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void (async () => {
      results.innerHTML = "";
      const found = await (await fetch("/searchLocations?text=" + encodeURIComponent(input.value))).json() as { name: string }[];
      found.forEach((item, index) => {
        const row = document.createElement("div");
        row.className = "dropdown-location";
        row.id = "location-" + index;
        row.textContent = item.name;
        results.append(row);
      });
    })(), 300);
  });
  // The real form throws typed text away unless a result was chosen.
  input.addEventListener("blur", () => {
    if (container.style.display === "none") return;
    container.style.display = "none";
    results.innerHTML = "";
    input.value = "";
    selected.value = "";
  });
  document.addEventListener("mousedown", (event) => {
    const row = event.target as HTMLElement;
    if (!row.classList.contains("dropdown-location")) return;
    container.style.display = "none";
    input.value = row.textContent!;
    selected.value = JSON.stringify({ name: row.textContent });
    results.innerHTML = "";
  });
  // Reading the CV would overwrite fields nobody has touched yet.
  document.querySelector("#resume-upload-input")?.addEventListener("change", (event) => void (async () => {
    const body = new FormData();
    body.append("resume", (event.target as HTMLInputElement).files![0]!);
    const parsed = await fetch("/parseResume", { method: "POST", body }).then((response) => response.json() as Promise<{ name: string }>, () => null);
    const name = document.querySelector<HTMLInputElement>("input[name=name]")!;
    if (parsed && !name.value) name.value = parsed.name;
  })());
  document.querySelector("#btn-submit")!.addEventListener("click", () => {
    if (!captcha) document.querySelector<HTMLButtonElement>("#hcaptchaSubmitBtn")!.click();
  });
}

export const leverConfirmation = `<!doctype html><meta charset="utf-8"><title>Example Company</title><h1>Example Company</h1><h3 data-qa="msg-submit-success">Application submitted!</h3><p>We will be in touch.</p>`;
