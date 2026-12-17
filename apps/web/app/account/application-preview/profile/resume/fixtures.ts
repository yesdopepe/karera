import { strToU8, zipSync } from "fflate";

export const fixturePdf = Buffer.from("%PDF-1.7\n% synthetic CV fixture only\nxref\n0 0\nstartxref\n37\n%%EOF\n");
export const fixtureDocx = zipSync({
  "[Content_Types].xml": strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
  "word/document.xml": strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Synthetic fixture only</w:t></w:r></w:p></w:body></w:document>'),
});

export const fixtureSite = "https://career.example.invalid";
