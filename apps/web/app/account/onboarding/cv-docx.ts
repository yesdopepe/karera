import { unzipSync } from "fflate";

const wordNamespace = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const strictWordNamespace = "http://purl.oclc.org/ooxml/wordprocessingml/main";
const xmlLimit = 1024 * 1024;
const textLimit = 65_536;
const filename = "word/document.xml";

export function readDocxCv(bytes: Uint8Array): string {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error("Not a DOCX archive");
  let entries = 0;
  let documentEntries = 0;
  const files = unzipSync(bytes, {
    filter(file) {
      if (++entries > 512) throw new Error("DOCX archive entry limit");
      if (file.name !== filename) return false;
      if (++documentEntries !== 1 || file.originalSize > xmlLimit || file.size > xmlLimit || file.originalSize < 1 ||
          ![0, 8].includes(file.compression)) throw new Error("DOCX document size or format limit");
      return true;
    },
  });
  const body = files[filename];
  if (!body?.length || body.length > xmlLimit) throw new Error("Missing Word document body");
  const xml = new TextDecoder("utf-8", { fatal: true }).decode(body);
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) throw new Error("Unsupported document declarations");
  const document = new DOMParser().parseFromString(xml, "text/xml");
  const root = document.documentElement;
  const ns = root.namespaceURI;
  if ((ns !== wordNamespace && ns !== strictWordNamespace) || root.localName !== "document") throw new Error("Invalid Word document XML");
  const sections = Array.from(root.children).filter(section => section.namespaceURI === ns && section.localName === "body");
  if (sections.length !== 1) throw new Error("Missing Word document body");
  const lines: string[] = [];
  let length = 0;
  for (const p of sections[0].getElementsByTagNameNS(ns, "p")) {
    if (excluded(p, sections[0], ns)) continue;
    const texts = Array.from(p.getElementsByTagNameNS(ns, "*"))
      .filter(t => ["t", "tab", "br", "cr"].includes(t.localName) && !excluded(t, p, ns))
      .map(t => t.localName === "t" ? t.textContent ?? "" : t.localName === "tab" ? "\t" : "\n");
    const line = texts.join("");
    if (!line.trim()) continue;
    length += line.length + 1;
    if (length > textLimit) throw new Error("DOCX text limit");
    lines.push(line);
  }
  return lines.join("\n");
}

function excluded(el: Element, stop: Element, ns: string) {
  for (let node = el.parentElement; node && node !== stop; node = node.parentElement) {
    if (node.namespaceURI !== ns) continue;
    if (["del", "moveFrom", "txbxContent", "pict", "object", "altChunk"].includes(node.localName)) return true;
    if (node.localName === "r" && Array.from(node.children).some(properties =>
      properties.namespaceURI === ns && properties.localName === "rPr" &&
      Array.from(properties.children).some(prop => prop.namespaceURI === ns && ["vanish","webHidden"].includes(prop.localName)))) return true;
  }
  return false;
}

