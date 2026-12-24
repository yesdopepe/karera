#!/usr/bin/env python3
"""Second opinion on which fields are required, without the product's code.

Greenhouse: the required flags of the public job API (--fetch, one GET per form).
Lever: the required attributes and markers in the recorded page.
Only names, labels and flags are kept. Needs the local recordings in .capture/.
"""
import gzip
from base64 import b64decode
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import sys
import time
from urllib.request import Request, urlopen

HERE = Path(__file__).parent


def greenhouse(board, job):
    url = f"https://boards-api.greenhouse.io/v1/boards/{board}/jobs/{job}?questions=true"
    with urlopen(Request(url, headers={"User-Agent": "form-structure-check/1 (read-only)"}), timeout=30) as response:
        data = json.load(response)
    questions = data.get("questions", []) + (data.get("location_questions") or [])
    # A question can offer a file or a text box. The form shows the first one.
    return sorted({q["fields"][0]["name"] for q in questions if q["required"] and q["fields"] and q["fields"][0]["type"] != "input_hidden"})


class LeverForm(HTMLParser):
    """Marks a question as required when its box has the marker or a control has the attribute."""
    def __init__(self):
        super().__init__()
        self.stack, self.box, self.found = [], None, set()

    def close_box(self):
        if self.box and self.box["required"]:
            self.found.update(self.box["names"][:1] if self.box["same"] else self.box["names"])
        self.box = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        classes = (a.get("class") or "").split()
        if tag == "li" and "application-question" in classes or tag == "div" and "application-question" in classes:
            self.close_box()
            self.box = {"required": False, "names": [], "same": True}
        if self.box is None:
            return
        if "required" in classes or "required-field" in classes:
            self.box["required"] = True
        if tag in ("input", "textarea", "select") and a.get("name") and a.get("type") not in ("hidden", "submit", "button"):
            if a["name"] not in self.box["names"]:
                self.box["names"].append(a["name"])
            if "required" in a:
                self.box["required"] = True


def lever(form_id, url):
    path = HERE / ".capture" / (re.sub(r"[^A-Za-z0-9-]", "_", form_id) + ".json.gz")
    recording = json.loads(gzip.decompress(path.read_bytes()))
    page = b64decode(recording[url.removeprefix("https://") + "/apply"]["body"]).decode()
    parser = LeverForm()
    parser.feed(page)
    parser.close_box()
    return sorted(parser.found)


def main():
    if sys.argv[1:] != ["--fetch"]:
        raise SystemExit("Usage: python required-check.py --fetch")
    forms = json.loads((HERE / "forms.json").read_text(encoding="utf-8"))["forms"]
    result = {}
    for form in forms:
        provider, board, job = form["id"].split(":")
        result[form["id"]] = greenhouse(board, job) if provider == "greenhouse" else lever(form["id"], form["url"])
        if provider == "greenhouse":
            time.sleep(1)
    text = json.dumps(result, ensure_ascii=False, indent=1) + "\n"
    (HERE / "provider-required.json").write_text(text, encoding="utf-8", newline="\n")
    for form in forms:
        read = {f["key"] for f in form["fields"] if f["required"]}
        other = set(result[form["id"]])
        print(form["id"][:40], len(read), len(other), "only provider:", sorted(other - read), "only product:", sorted(read - other))


if __name__ == "__main__":
    main()
