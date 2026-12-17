import { z } from "zod";
import { maxSavedResumeBytes, pdfMime, resumeConsent, type ResumeMime, type SavedResumeMetadata } from "./contract";
import { checkSavedResume } from "./validation";

type Upload = NonNullable<ReturnType<typeof checkSavedResume>>;
type Dependencies = {
  enabled: () => boolean;
  getUserId: (request: Request) => Promise<string | null>;
  trustedOrigins: () => readonly string[];
  read: (owner: string, id: string) => Promise<(SavedResumeMetadata & { bytes: Uint8Array; mimeType: ResumeMime }) | null>;
  save: (owner: string, id: string | null, file: Upload) => Promise<SavedResumeMetadata | null>;
  remove: (owner: string, id: string) => Promise<boolean>;
};

const privateHeaders = {
  "Cache-Control": "private, no-store",
  "Content-Security-Policy": "sandbox; default-src 'none'",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, nofollow",
  "Vary": "Cookie",
};
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: privateHeaders });
const err = (error: string, status: number) => json({ error }, status);
const missing = () => err("Saved CV not found. Open Application facts to check the current file.", 404);
const conflict = () => err("Your saved CV changed in another tab. Reload Application facts before trying again.", 409);
const unavailable = () => err("Saved CV storage is temporarily unavailable.", 503);
const tooLarge = () => err("Choose a PDF or DOCX no larger than 3 MiB.", 413);
const uuid = z.uuid();

async function boundedUpload(req: Request) {
  const length = Number(req.headers.get("content-length"));
  if (length > maxSavedResumeBytes) return "too-large";
  const reader = req.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxSavedResumeBytes) {
        void reader.cancel().catch(() => undefined);
        return "too-large";
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks, size);
  } finally {
    reader.releaseLock();
  }
}

export function createResumeHandlers(deps: Dependencies) {
  async function handle(request: Request, operation: "read" | "save" | "remove") {
    try {
      if (!deps.enabled()) return missing();
      const owner = await deps.getUserId(request);
      if (!owner) return err("Sign in to manage your saved CV.", 401);
      const origin = request.headers.get("origin");
      const allowedSite = request.headers.get("sec-fetch-site") !== "cross-site";
      if (!allowedSite || (origin ? !deps.trustedOrigins().includes(origin) : operation !== "read")) {
        return err("This request did not come from an allowed workspace origin.", 403);
      }

      if (operation === "read") {
        const [id, ...duplicates] = new URL(request.url).searchParams.getAll("revision");
        if (duplicates.length || !uuid.safeParse(id).success) return missing();
        const resume = await deps.read(owner, id);
        if (!resume) return missing();
        const name = encodeURIComponent(resume.filename).replace(/['()*]/g, s => "%" + s.charCodeAt(0).toString(16).toUpperCase());
        const extension = resume.mimeType === pdfMime ? "pdf" : "docx";
        return new Response(new Uint8Array(resume.bytes), { headers: {
          ...privateHeaders,
          "Content-Type": resume.mimeType,
          "Content-Length": String(resume.size),
          "Content-Disposition": `attachment; filename="CV.${extension}"; filename*=UTF-8''${name}`,
        } });
      }

      const revision = request.headers.get("x-karera-resume-revision");
      if (!revision || (revision !== "none" && !uuid.safeParse(revision).success)) return err("Reload Application facts before trying again.", 400);
      if (operation === "remove") {
        if (revision === "none") return err("No saved CV was selected.", 400);
        return await deps.remove(owner, revision) ? json({ removed: true }) : conflict();
      }
      if (request.headers.get("x-karera-resume-consent") !== resumeConsent) return err("Confirm private storage before saving your CV.", 400);
      if (request.headers.get("content-type") !== "application/octet-stream") return err("Choose a PDF or DOCX file.", 415);

      const bytes = await boundedUpload(request);
      if (bytes === "too-large") return tooLarge();
      const file = bytes && checkSavedResume(request.headers.get("x-karera-resume-name") ?? "", bytes);
      if (!file) return err("This file is not a supported PDF or DOCX. Choose the original document and try again.", 415);
      const saved = await deps.save(owner, revision === "none" ? null : revision, file);
      return saved ? json({ resume: saved }, 201) : conflict();
    } catch {
      return unavailable();
    }
  }
  return {
    GET: (request: Request) => handle(request, "read"),
    POST: (request: Request) => handle(request, "save"),
    DELETE: (request: Request) => handle(request, "remove"),
  };
}
