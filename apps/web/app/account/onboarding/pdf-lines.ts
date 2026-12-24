import { monthBefore } from "@/server/cv/dates";

/** A run of text on one baseline, in the order the PDF stores it. */
export type PdfRun = { text: string; x: number; y: number };

const year = monthBefore + "(?:19|20)\\d{2}";
const onlyDates = new RegExp(`^\\(?${year}(?:\\s*[-–—]\\s*(?:${year}|\\p{L}[\\p{L} ]{2,14})?)?\\)?$`, "iu");
export const isDateLine = (line: string) => onlyDates.test(line.trim());

/**
 * Many CVs put the dates of a job at the right edge, and some PDFs store all of those first. Each goes back behind the
 * text to its left on the same line. Nothing else moves, so columns stay in the order the file has.
 */
export function pdfPageText(runs: readonly PdfRun[]): string {
  const lines = runs.map((run) => ({ ...run, text: run.text.trim() }));
  const moved = new Set<number>();
  lines.forEach((date, index) => {
    if (!isDateLine(date.text)) return;
    const beside = lines.filter((run, other) => other !== index && !moved.has(other) && run.text && !isDateLine(run.text) && Math.abs(run.y - date.y) <= 3 && run.x < date.x)
      .sort((a, b) => b.x - a.x)[0];
    if (!beside) return;
    beside.text += "  " + date.text;
    moved.add(index);
  });
  return lines.filter((_, index) => !moved.has(index)).map(({ text }) => text).join("\n");
}
