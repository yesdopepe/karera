import assert from "node:assert/strict";
import { test } from "node:test";

import { brokenLinks, headingIds } from "./check-links.mjs";

const check = (pages) => brokenLinks(Object.keys(pages), (name) => pages[name]);

test("links to files, folders and headings that exist are fine", () => {
  assert.deepEqual(check({
    "README.md": "[a](docs/A.md) [b](./docs/) [c](docs/A.md#two-words) [d](#top) ![e](docs/p%20q.png \"title\")\n\n# Top\n\n[ref]: docs/A.md",
    "docs/A.md": "[up](../README.md#top) [root](/README.md)\n\n## Two words\n",
    "docs/p q.png": "",
  }), []);
});

test("a missing file, a wrong capital and a missing heading are reported with their line", () => {
  assert.deepEqual(check({ "docs/A.md": "# A\n\n[x](B.md)\n[y](a.md) [z](#nope)\n[r]: ../gone.md\n<img src=\"p.png\">" }), [
    "docs/A.md:3 B.md (no such file)",
    "docs/A.md:4 a.md (no such file)",
    "docs/A.md:4 #nope (no such heading)",
    "docs/A.md:5 ../gone.md (no such file)",
    "docs/A.md:6 p.png (no such file)",
  ]);
});

test("a link that leaves the repository is reported", () => {
  assert.equal(check({ "A.md": "[x](../other/B.md)" }).length, 1);
});

test("web addresses and code are not checked", () => {
  assert.deepEqual(check({ "A.md": "[w](https://example.com/x) [m](mailto:a@example.com) `[c](gone.md)`\n\n```md\n[c](gone.md)\n```\n" }), []);
});

test("code does not hide a broken link after it", () => {
  assert.equal(check({ "A.md": "```sh\nls\n```\n\n`x` [x](gone.md)" }).length, 1);
});

test("heading ids follow GitHub, with Turkish letters, punctuation and repeats", () => {
  assert.deepEqual([...headingIds("# Ne istiyorsun?\n## Q1: `eig` ölçümü\n## Same\n## Same\n```sh\n# not a heading\n```")],
    ["ne-istiyorsun", "q1-eig-ölçümü", "same", "same-1"]);
});
