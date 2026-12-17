import { strToU8, zipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";
import { createResumeHandlers } from "./http";
import { checkSavedResume } from "./validation";
import { docxMime, maxSavedResumeBytes, pdfMime, resumeConsent, resumeRoute, type SavedResumeMetadata } from "./contract";
import { fixtureDocx, fixturePdf, fixtureSite } from "./fixtures";

const revision = "5934d4a2-14d7-4056-a336-b470b60df581";
const route = fixtureSite + resumeRoute;
const origin = { origin: fixtureSite };
const file: SavedResumeMetadata & { bytes: Uint8Array } = { id: revision, filename: "Özgeçmiş.pdf", mimeType: pdfMime, size: fixturePdf.byteLength, updatedAt: new Date(), bytes: fixturePdf };
const uploadHeaders = {
  ...origin, "content-type": "application/octet-stream", "x-karera-resume-name": "sample.pdf",
  "x-karera-resume-revision": "none", "x-karera-resume-consent": resumeConsent,
};

function deps() {
  const mock = {
    enabled: vi.fn(() => true), getUserId: vi.fn(async (): Promise<string | null> => "owner"),
    trustedOrigins: vi.fn(() => [fixtureSite]), read: vi.fn(async () => file),
    save: vi.fn(async (): Promise<SavedResumeMetadata> => ({ id: revision, filename: file.filename, mimeType: pdfMime, size: file.size, updatedAt: file.updatedAt })),
    remove: vi.fn(async () => false),
  };
  return { ...createResumeHandlers(mock), mock };
}
function upload(headers: Record<string, string> = {}) {
  return new Request(route, { method: "POST", headers: { ...uploadHeaders, ...headers }, body: new Uint8Array(fixturePdf) });
}

describe("private CV vault", () => {
  it("authenticates before touching file storage", async () => {
    const { mock, GET, POST, DELETE } = deps();
    mock.enabled.mockReturnValueOnce(false);
    expect((await GET(new Request(route))).status).toBe(404);
    expect(mock.getUserId).not.toHaveBeenCalled();
    mock.getUserId.mockResolvedValue(null);
    expect((await GET(new Request(route))).status).toBe(401);
    expect((await POST(upload())).status).toBe(401);
    expect((await DELETE(new Request(route, { method: "DELETE" }))).status).toBe(401);
    expect(mock.read).not.toHaveBeenCalled();
    expect(mock.save).not.toHaveBeenCalled();
    expect(mock.remove).not.toHaveBeenCalled();
  });

  it("requires trusted origin, exact fresh consent and a supported upload", async () => {
    const { mock, POST, DELETE } = deps();
    expect((await POST(upload({ origin: "https://outside.example.invalid" }))).status).toBe(403);
    expect((await DELETE(new Request(route, { method: "DELETE" }))).status).toBe(403);
    expect((await POST(upload({ "x-karera-resume-consent": "no" }))).status).toBe(400);
    expect((await POST(upload({ "x-karera-resume-revision": "someone-else" }))).status).toBe(400);
    expect((await POST(upload({ "x-karera-resume-name": "malformed%xx.pdf" }))).status).toBe(415);
    expect((await POST(upload({ "x-karera-resume-name": "report.exe" }))).status).toBe(415);
    expect(mock.save).not.toHaveBeenCalled();
    const saved = await POST(upload());
    expect(saved.status).toBe(201);
    expect(mock.save).toHaveBeenCalledWith("owner", null, { bytes: fixturePdf, filename: "sample.pdf", mimeType: pdfMime });
    expect((await saved.json()).resume).not.toHaveProperty("bytes");
  });

  it("rejects advertised and streamed oversize bodies before persistence", async () => {
    const { mock, POST } = deps();
    expect((await POST(upload({ "content-length": String(maxSavedResumeBytes + 1) }))).status).toBe(413);
    const oversized = new Uint8Array(maxSavedResumeBytes + 1);
    expect((await POST(new Request(route, { method: "POST", headers: uploadHeaders, body: oversized }))).status).toBe(413);
    expect(mock.save).not.toHaveBeenCalled();
  });

  it("serves only a single exact revision as a private attachment with safe name", async () => {
    const { mock, GET, DELETE } = deps();
    expect((await GET(new Request(route + "?revision=" + revision + "&revision=" + revision))).status).toBe(404);
    expect((await GET(new Request(route + "?revision=" + revision, { headers: { "sec-fetch-site": "cross-site" } }))).status).toBe(403);
    expect(mock.read).not.toHaveBeenCalled();
    const response = await GET(new Request(route + "?revision=" + revision));
    expect(mock.read).toHaveBeenCalledWith("owner", revision);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Content-Disposition")).toBe("attachment; filename=\"CV.pdf\"; filename*=UTF-8''%C3%96zge%C3%A7mi%C5%9F.pdf");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(Buffer.from(await response.arrayBuffer())).toEqual(fixturePdf);
    expect((await DELETE(new Request(route, { method: "DELETE", headers: { ...origin, "x-karera-resume-revision": revision } }))).status).toBe(409);
  });

  it("rejects mismatched extension, path names, generic ZIPs and macro archive instead of interpreting bytes", () => {
    expect(checkSavedResume("cv.docx", fixturePdf)).toBeNull();
    expect(checkSavedResume("folder%2FCV.pdf", fixturePdf)).toBeNull();
    expect(checkSavedResume("cv.pdf", fixturePdf.subarray(0, 9))).toBeNull();
    expect(checkSavedResume("cv.docx", zipSync({ "readme.txt": strToU8("fixture") }))).toBeNull();
    expect(checkSavedResume("cv.docx", zipSync({
      "[Content_Types].xml": strToU8("fixture"), "word/document.xml": strToU8("fixture"), "word/vbaProject.bin": strToU8("fixture"),
    }))).toBeNull();
    expect(checkSavedResume("cv.docx", fixtureDocx)?.mimeType).toBe(docxMime);
  });
});
