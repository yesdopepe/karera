import { beforeEach, expect, it, vi } from "vitest";
import { prepareCvAiReview } from "./ai-extraction-action";

const f = vi.hoisted(() => ({ db: { fixture: true }, session: vi.fn(), disclosure: vi.fn(), extract: vi.fn() }));
vi.mock("@/server/auth/session", () => ({ getServerSession: f.session }));
vi.mock("@/server/db/client", () => ({ db: f.db }));
vi.mock("@/server/assistant/candidate-memory-together", () => ({
  candidateMemoryExtractionDisclosure: f.disclosure, extractCandidateMemoryWithTogether: f.extract,
}));

const prior = { status: "idle" as const, message: "", records: [] };
const owner = "owner-fixture";
const excerpt = "Volunteer Scheduler. Built a dashboard for volunteer shifts.";
function data(value: string, decision?: string) {
  const form = new FormData();
  form.set("excerpt", value);
  form.set("ownerId", "forged-owner");
  if (decision) form.set("decision", decision);
  return form;
}
const consent = "share-selected-text-once";

beforeEach(() => {
  vi.resetAllMocks();
  f.session.mockResolvedValue({ user: { id: owner } });
  f.disclosure.mockImplementation(({ documentRevision }) => ({ documentRevision, sourceDigest: "digest" }));
  f.extract.mockImplementation(async ({ ownerId, consent }, { isConsentCurrent }) => {
    expect(await isConsentCurrent("forged-owner", consent)).toBe(false);
    expect(await isConsentCurrent(ownerId, { ...consent, sourceDigest: "forged" })).toBe(false);
    return await isConsentCurrent(ownerId, consent)
      ? { status: "ready", verified: { records: [] } }
      : { status: "consent_stale" };
  });
});

it("requires one explicit consent and one bounded non-contact excerpt", async () => {
  const duplicate = data(excerpt, consent);
  duplicate.append("excerpt", "Unapproved second excerpt");
  for (const form of [data(excerpt), data(excerpt, "always"), duplicate, data("x".repeat(4001), consent), data("Contact private@example.invalid", consent)]) {
    expect((await prepareCvAiReview(prior, form)).status).toBe("error");
  }
  expect(f.session).not.toHaveBeenCalled();
  expect(f.extract).not.toHaveBeenCalled();
});

it("uses the authenticated owner and passes the exact selected text without saving", async () => {
  const result = await prepareCvAiReview(prior, data(excerpt, consent));
  expect(result).toMatchObject({ status: "ready", records: [] });
  expect(result.message).toContain("Nothing was saved");
  const [{ source, consent: receipt, ownerId }] = f.extract.mock.calls[0];
  expect(ownerId).toBe(owner);
  expect(source.blocks).toEqual([{ id: "selected-excerpt", text: excerpt }]);
  expect(source.documentRevision).toBe(receipt.documentRevision);
});

it("does not return results for anonymous, changed ownership or provider errors", async () => {
  f.session.mockResolvedValueOnce(null);
  expect(await prepareCvAiReview(prior, data(excerpt, consent))).toMatchObject({ status: "error", records: [] });
  expect(f.extract).not.toHaveBeenCalled();
  f.session.mockResolvedValueOnce({ user: { id: owner } }).mockResolvedValueOnce(null);
  expect(await prepareCvAiReview(prior, data(excerpt, consent))).toMatchObject({ status: "error", records: [] });
  f.extract.mockRejectedValueOnce(new Error("private transport detail"));
  const failed = await prepareCvAiReview(prior, data(excerpt, consent));
  expect(failed).toMatchObject({ status: "error", records: [] });
  expect(failed.message).not.toContain("private transport detail");
});
