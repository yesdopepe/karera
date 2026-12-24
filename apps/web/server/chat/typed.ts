/**
 * What the person really named. Comparing whole addresses matters: "ann@a.example"
 * is also a part of "joann@a.example", and "a.co" a part of "a.com".
 */
const trimmed = (value: string) => value.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}/]+$/gu, "");

export function typedEmail(texts: readonly string[], email: string): boolean {
  const wanted = email.trim().toLowerCase();
  // An apostrophe ends an address: "ann@a.example'a yaz".
  return texts.some((text) => (text.toLowerCase().match(/[^\s<>()[\]"“”‘’',;:|]+@[^\s<>()[\]"“”‘’',;:|]+/gu) ?? []).some((found) => trimmed(found) === wanted));
}

/** Naming a page or a mailbox of a site also names the site. */
export function namedHost(texts: readonly string[], host: string): boolean {
  const pattern = new RegExp(String.raw`(?<![\p{L}\p{N}_-])${host.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\p{L}\p{N}_-]|\.[\p{L}\p{N}])`, "u");
  return texts.some((text) => pattern.test(text.toLowerCase()));
}

export function pastedLink(texts: readonly string[], link: string): boolean {
  const wanted = link.trim();
  return texts.some((text) => (text.match(/https?:\/\/[^\s<>"“”]+/gi) ?? [])
    .some((found) => [found, found.replace(/[^\p{L}\p{N}/]+$/u, ""), found.split(/[?#'’]/)[0]].includes(wanted)));
}
