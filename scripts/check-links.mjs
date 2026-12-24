// Fails when a relative link in a Markdown file leads to a missing file or heading.
//   node scripts/check-links.mjs
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { posix, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Text without code, where brackets are not links. Line numbers stay the same. */
function withoutCode(text) {
  let fence = null;
  const lines = text.split(/\r?\n/).map((line) => {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (mark?.startsWith(fence)) fence = null;
      return "";
    }
    if (mark) fence = mark;
    return mark ? "" : line;
  });
  return lines.join("\n").replace(/(`+)[^`]+\1/g, (code) => code.replace(/[^\n]/g, " "));
}

/** The ids GitHub gives to headings. A repeated heading gets -1, -2 and so on. */
export function headingIds(text) {
  const seen = new Map();
  const ids = new Set([...text.matchAll(/<a\s+(?:id|name)="([^"]+)"/g)].map(([, id]) => id));
  let fence = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const heading = fence ? null : /^#{1,6}\s+(.+?)\s*#*$/.exec(line)?.[1];
    if (!heading) continue;
    const id = heading.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "").replace(/ /g, "-");
    const count = seen.get(id) ?? 0;
    seen.set(id, count + 1);
    ids.add(count ? `${id}-${count}` : id);
  }
  return ids;
}

function linksIn(text) {
  const clean = withoutCode(text);
  const patterns = [
    /\]\(\s*(?:<([^>\n]+)>|([^\s()]*(?:\([^\s()]*\)[^\s()]*)*))(?:\s+["'][^"'\n]*["'])?\s*\)/g,
    /^\s{0,3}\[[^\]\n]+\]:\s*(?:<([^>\n]+)>|(\S+))/gm,
    /<(?:a|img)\s[^>]*?(?:href|src)="([^"]+)"/g,
  ];
  return patterns.flatMap((pattern) => [...clean.matchAll(pattern)].map((match) => ({
    target: match[1] ?? match[2] ?? "", line: clean.slice(0, match.index).split("\n").length,
  })));
}

/** `files` are repository paths with forward slashes. They are compared exactly, as on Linux. */
export function brokenLinks(files, read) {
  const known = new Set(files);
  for (const file of files) for (let at = posix.dirname(file); at !== "."; at = posix.dirname(at)) known.add(at);
  known.add(".");
  const problems = [];
  for (const file of files.filter((name) => name.endsWith(".md"))) {
    for (const { target, line } of linksIn(read(file))) {
      if (!target || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(target)) continue;
      const [, address, , anchor] = /^([^?#]*)(\?[^#]*)?(?:#(.*))?$/.exec(target) ?? [];
      const report = (reason) => problems.push(`${file}:${line} ${target} (${reason})`);
      let path = file;
      let id = "";
      try {
        if (address) path = posix.normalize(address.startsWith("/") ? "." + address : posix.join(posix.dirname(file), decodeURIComponent(address))).replace(/\/$/, "");
        id = decodeURIComponent(anchor ?? "");
      } catch {
        report("not a valid address");
        continue;
      }
      if (!known.has(path)) report("no such file");
      else if (id && path.endsWith(".md") && !headingIds(read(path)).has(id)) report("no such heading");
    }
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  // Ignored files are left out: a link to one works here and nowhere else.
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 })
    .split("\0").filter((name) => name && existsSync(resolve(root, name)));
  const problems = brokenLinks(files, (name) => readFileSync(resolve(root, name), "utf8"));
  for (const problem of problems) console.error(problem);
  if (problems.length) process.exit(1);
  console.log(`Every relative link resolves in ${files.filter((name) => name.endsWith(".md")).length} Markdown files.`);
}
