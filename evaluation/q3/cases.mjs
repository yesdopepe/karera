// Authored synthetic fixtures. This is not a dump of employer form requirements.
const ids = {
  first: "first_name", last: "last_name", email: "email", phone: "phone",
};
const labels = { first: "First name", last: "Last name", email: "Email", phone: "Phone" };
const contact = {
  firstName: "Deniz", lastName: "Örnek", email: "deniz@example.invalid", phone: "+90 (555) 555-0100",
};
const field = (name, type = "input_text") => ({ name, type });
const named = (label, fields, required = true) => ({ label, required, fields });
const canonical = (key, required = true) => named(labels[key], [field(ids[key])], required);
const ready = value => ({ state: "ready", value });
const hold = (state = "manual") => ({ state });
const first = ready("Deniz"), last = ready("Örnek");
const email = ready("deniz@example.invalid"), phone = ready("+90 (555) 555-0100");
const manual = hold(), missing = hold("missing"), invalid = hold("invalid"), optional = hold("optional");
const form = (id, summary, questions, gold, overrides = {}) => ({
  id: "gh-" + String(id).padStart(2, "0"), provider: "greenhouse", summary, expectedStatus: "ready",
  jobId: String(7000000 + id), questions, gold, contact, evidence: "synthetic-form-fixture", ...overrides,
});
const blocked = (id, expectedStatus, summary, overrides = {}) =>
  form(id, summary, [], [], { expectedStatus, ...overrides });

export const forms = [
  form(1, "Canonical required contact fields", ["first", "last", "email", "phone"].map(k => canonical(k)), [first, last, email, phone]),
  form(2, "Whitespace and non-ASCII names survive; optional phone stays blank",
    [canonical("first"), canonical("last"), canonical("email"), canonical("phone", false)], [first, last, email, optional],
    { contact: { ...contact, firstName: " Deniz ", lastName: " Örnek ", phone: " " }, optionalIndexes: [3] }),
  form(3, "No approved profile: all required contact values stay blank",
    ["first", "last", "email", "phone"].map(k => canonical(k)), [missing, missing, missing, missing],
    { contact: { firstName: "", lastName: "", email: "", phone: "" } }),
  form(4, "Invalid email and phone are not considered ready",
    [canonical("email"), canonical("phone"), canonical("first")], [invalid, invalid, first],
    { contact: { ...contact, email: "no-domain", phone: "not a phone number" } }),
  form(5, "Required résumé upload and open response remain manual",
    [canonical("email"), named("Resume", [field("resume", "input_file")]), named("Describe your work", [field("question_1")])],
    [email, manual, manual]),
  form(6, "Contact-looking custom question and wrong label are not mapped",
    [named("Email", [field("question_2")]), named("References' email address", [field("email")]), canonical("last")],
    [manual, manual, last]),
  form(7, "Multi-field question and select control are not mapped",
    [named("Email", [field("email"), field("question_3")]), named("Phone", [field("phone", "multi_value_single_select")]), canonical("first")],
    [manual, manual, first]),
  form(8, "Unsupported work authorization and sponsorship remain manual",
    [named("Work authorization", [field("work_auth")]), canonical("email"), named("Sponsorship", [field("visa_status")])],
    [manual, email, manual]),
  form(9, "Classified supplemental location and consent need user review",
    [canonical("first"), canonical("last")], [first, last, manual, manual], {
      supplemental: {
        location_questions: [named("Office", [field("office")])],
        data_compliance: [{ requires_processing_consent: true }],
      },
    }),
  form(10, "Voluntary demographic section is optional and never inferred",
    [canonical("email"), named("Portfolio", [field("portfolio")], false)], [email, manual, manual], {
      supplemental: { demographic_questions: { questions: [{ required: false }] } },
      optionalIndexes: [1, 2],
    }),
  form(11, "Non-user-facing hidden question is not a review field",
    [named("Tracking token", [field("source", "input_hidden")]), canonical("first"), canonical("email")], [first, email],
    { expectedIds: ["question-2", "question-3"] }),
  form(12, "Required and optional empty contacts are distinguished",
    [canonical("first"), canonical("last", false), canonical("email"), canonical("phone", false)],
    [missing, optional, email, optional], {
      contact: { ...contact, firstName: "", lastName: "", phone: "" }, optionalIndexes: [1, 3],
    }),
  form(13, "Canonical alternate labels and escaped markup",
    [named("&lt;b&gt;E-mail address&lt;/b&gt;", [field("email")]), named("Telephone number", [field("phone")])],
    [email, phone]),
  form(14, "Overlength approved name does not count as valid",
    [canonical("first"), canonical("last"), canonical("email")], [invalid, last, email],
    { contact: { ...contact, firstName: "D".repeat(121) } }),
  form(15, "Required profile URL and start date stay manual",
    [canonical("last"), named("Portfolio URL", [field("website")]), named("Earliest start date", [field("start_date")])],
    [last, manual, manual]),
  blocked(16, "not_found", "Removed public posting", { responseCode: 404 }),
  blocked(17, "no_questions", "Public posting omits question metadata", { questions: undefined }),
  blocked(18, "unavailable", "Malformed question record is not treated as an empty form", {
    questions: [named("Bad record", [field("email")], "yes")],
  }),
  blocked(19, "unavailable", "Upstream service unavailable", { responseCode: 503 }),
];

// Generic public Lever postings metadata must not be counted as form fields.
export const unscoredLever = [
  { id: "lever-source-only", provider: "lever", evidence: "not-run", reason: "Public posting metadata does not establish the employer's required application questions." },
  { id: "lever-unknown-field", provider: "lever", evidence: "not-run", reason: "No reviewed Lever form fixture; unknown fields cannot be populated or scored." },
];
