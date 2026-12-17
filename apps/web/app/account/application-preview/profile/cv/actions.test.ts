import { beforeEach, expect, it, vi } from "vitest";
import { approveCvFacts, withdrawCvFacts } from "./actions";

const mock = vi.hoisted(() => ({
  session: vi.fn(), write: vi.fn(), remove: vi.fn(), revalidate: vi.fn(),
}));
vi.mock("@/server/auth/session", () => ({ getServerSession: mock.session }));
vi.mock("./persistence", () => ({ writeApprovedCvFacts: mock.write, removeApprovedCvFacts: mock.remove }));
vi.mock("next/cache", () => ({ revalidatePath: mock.revalidate }));
vi.mock("next/navigation", () => ({ redirect: (href: string) => { throw new Error(href); } }));

const initial = { status: "idle" as const, message: "" };
function details() {
  const form = new FormData();
  form.set("role", "Data engineer");
  form.set("skills", "SQL");
  form.set("project", "");
  form.set("approval", "reuse-reviewed-work-facts");
  form.set("owner", "someone-else");
  form.set("raw", "Private CV text");
  return form;
}

beforeEach(() => {
  vi.resetAllMocks();
  mock.session.mockResolvedValue({ user: { id: "fixture" } });
});

it("approves only reviewed fields and withdraws in place for the signed-in owner", async () => {
  expect(await approveCvFacts(true, initial, details())).toMatchObject({ status: "saved" });
  expect(mock.write).toHaveBeenCalledWith("fixture", {
    v: 1, approvedAt: expect.any(String), facts: { role: "Data engineer", skills: "SQL", project: "" },
  });
  await withdrawCvFacts(true);
  expect(mock.remove).toHaveBeenCalledWith("fixture");
  expect(mock.revalidate.mock.calls.filter(([path]) => path === "/account/assistant")).toHaveLength(2);
});

it("does not trust a previous approval or accept duplicate work facts", async () => {
  const form = details();
  form.delete("approval");
  expect(await approveCvFacts(true, { status: "saved", message: "" }, form)).toMatchObject({ status: "error" });
  form.set("approval", "reuse-reviewed-work-facts");
  form.append("skills", "PHP");
  expect(await approveCvFacts(true, initial, form)).toMatchObject({ status: "error" });
  expect(mock.write).not.toHaveBeenCalled();
});

it("still requires a session for both actions", async () => {
  mock.session.mockResolvedValue(null);
  await expect(approveCvFacts(true, initial, details())).rejects.toThrow("/sign-in");
  await expect(withdrawCvFacts(true)).rejects.toThrow("/sign-in");
  expect(mock.write).not.toHaveBeenCalled();
  expect(mock.remove).not.toHaveBeenCalled();
});

it("retains standalone CV redirects", async () => {
  await expect(approveCvFacts(false, initial, details())).rejects.toThrow("/account/application-preview/profile/cv");
  await expect(withdrawCvFacts(false)).rejects.toThrow("/account/application-preview/profile/cv");
});
