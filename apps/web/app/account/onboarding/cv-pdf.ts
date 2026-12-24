import { getDocument, PDFWorker, VerbosityLevel } from "pdfjs-dist/legacy/build/pdf.mjs";

import { pdfPageText, type PdfRun } from "./pdf-lines";

const maxPages = 12;
const maxCharacters = 65_536;
const maxItems = 20_000;
const maxMilliseconds = 8_000;

export async function readPdfCv(bytes: Uint8Array): Promise<string> {
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") throw new Error("Not a PDF");
  const thread = new Worker(new URL("./cv-pdf.worker.ts", import.meta.url), { type: "module" });
  const worker = PDFWorker.create({ port: thread, verbosity: VerbosityLevel.ERRORS });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const task = getDocument({
    data: bytes,
    worker,
    verbosity: VerbosityLevel.ERRORS,
    useWorkerFetch: false,
    useWasm: false,
    useSystemFonts: false,
    disableFontFace: true,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
    enableXfa: false,
    disableWorkerRendering: true,
    stopAtErrors: true,
    disableAutoFetch: true,
    disableRange: true,
    disableStream: true,
  });
  try {
    const rejectSlowFiles = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("PDF processing time limit")), maxMilliseconds);
      thread.addEventListener("error", () => reject(new Error("PDF worker failed")), { once: true });
    });
    return await Promise.race([extract(), rejectSlowFiles]);

    async function extract() {
      const pdf = await task.promise;
      if (pdf.numPages < 1 || pdf.numPages > maxPages) throw new Error("PDF page limit");
      const pages: string[] = [];
      let itemCount = 0;
      let characters = 0;
      for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number);
        const reader = page.streamTextContent().getReader();
        const runs: PdfRun[] = [];
        let previous: { y: number; endX: number } | undefined;
        try {
          while (true) {
            const next = await reader.read();
            if (next.done) break;
            for (const item of next.value.items) {
              if (++itemCount > maxItems) throw new Error("PDF item limit");
              if (!("str" in item)) continue;
              const x = item.transform[4];
              const y = item.transform[5];
              characters += item.str.length + 1;
              if (characters > maxCharacters) throw new Error("PDF text limit");
              const newLine = !previous || Math.abs(previous.y - y) > 3 || x + 4 < previous.endX || x > previous.endX + 64;
              if (newLine) runs.push({ text: item.str, x, y });
              else runs.at(-1)!.text += item.str;
              previous = item.hasEOL ? undefined : { y, endX: x + item.width };
            }
          }
        } finally {
          reader.releaseLock();
        }
        page.cleanup();
        pages.push(pdfPageText(runs));
      }
      return pages.join("\n");
    }
  } finally {
    clearTimeout(timer);
    void task.destroy().catch(() => {});
    worker.destroy();
    thread.terminate();
  }
}
