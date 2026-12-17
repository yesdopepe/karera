import { unzipSync } from "fflate";
import { docxMime, maxSavedResumeBytes, pdfMime, type ResumeMime } from "./contract";

function documentType(filename: string, bytes: Uint8Array): ResumeMime | null {
  if (/\.pdf$/i.test(filename) &&
      /^%PDF-[12]\.[0-9]/.test(new TextDecoder().decode(bytes.subarray(0, 8))) &&
      /%%EOF[\t\r\n ]*$/.test(new TextDecoder().decode(bytes.subarray(-1024)))) return pdfMime;

  if (!/\.docx$/i.test(filename) || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 3 || bytes[3] !== 4) return null;
  // This is a container/format check, not malware scanning. Inspect bounded ZIP
  // metadata only; never expand, interpret, or render uploaded file contents.
  let entries = 0;
  const mandatory = new Set(["[Content_Types].xml", "word/document.xml"]);
  try {
    unzipSync(bytes, { filter(entry) {
      if (++entries > 512 || /(?:^|\/)vbaProject\.bin$/i.test(entry.name)) throw new Error("Unsupported archive");
      if (entry.name === "[Content_Types].xml" || entry.name === "word/document.xml") {
        if (!mandatory.delete(entry.name) || !entry.originalSize || ![0, 8].includes(entry.compression)) throw new Error("Invalid archive");
      }
      return false;
    } });
    return mandatory.size === 0 ? docxMime : null;
  } catch {
    return null;
  }
}

export function checkSavedResume(encodedName: string, bytes: Uint8Array) {
  if (!bytes.length || bytes.length > maxSavedResumeBytes || encodedName.length > 1800) return null;
  let supplied: string;
  try {
    supplied = decodeURIComponent(encodedName).normalize("NFC").replace(/[\p{Cc}\p{Cf}]/gu, "").trim();
  } catch {
    return null;
  }
  if (/[/\\]/.test(supplied)) return null;
  const ext = /\.(pdf|docx)$/i.exec(supplied)?.[0].toLowerCase();
  if (!ext) return null;
  const stem = Array.from(supplied.slice(0, -ext.length).replace(/[<>:"|?*]/g, "_").replace(/^[.\s]+|[.\s]+$/g, "")).slice(0, 120 - ext.length).join("");
  if (!stem) return null;
  const filename = stem + ext;
  const mimeType = documentType(filename, bytes);
  return mimeType ? { filename, mimeType, bytes } : null;
}
