#!/usr/bin/env python3
"""Capture candidate postings from public Greenhouse and Lever job APIs.

Read-only GET requests, one at a time with a pause. The full text stays in
.capture/ (ignored by git). The committed manifest holds ids, links and hashes.
"""
from argparse import ArgumentParser
from collections import Counter
from datetime import datetime, timezone
from hashlib import sha256
from html import unescape
import json
from pathlib import Path
import re
import time
from urllib.request import Request, urlopen

HERE = Path(__file__).parent
CAPTURE = HERE / ".capture" / "postings.json"
MANIFEST = HERE / "capture-manifest.json"
PER_STRATUM = 16
SELECTION_KEY = "karera-q1-pool-v2"

# Fixed before any question policy was run. Chosen to cover Turkish, European and
# worldwide-remote employers of different sizes, plus public and research bodies.
BOARDS = {
    "greenhouse": (
        "gitlab canonical grafanalabs mozilla wikimedia elastic mongodb cloudflare datadog n26 hellofresh "
        "contentful trivago sumup wolt adyen monzo celonis raisin commercetools helsing dataiku algolia "
        "isomorphiclabs graphcore tide gocardless veriff typeform stripe airbnb figma anthropic dreamgames "
        "aisi nesta givewell givedirectly lovable vercel fivetran dremio databricks planetscale oura "
        "optiverus imc flowtraders quberesearchandtechnologies mangroup bloomreach autoscout24 scout24 proton scandit "
        "ledgy scopely cresta dunnhumby ocadogroup deliveroo catawiki trustpilot truecaller mentimeter cognite relex "
        "isaraerospace affirm asana hubspotjobs pagerduty cockroachlabs singlestore tailscale jetbrains intercom "
        "pinterest konux cleo"
    ).split(),
    "lever": (
        "getmidas commencis trendyol insiderone peakgames dreamgames picus swile contentsquare palantir malt "
        "veepee doctrine metabase toptal finn zopa octoenergy sysdig aleph alice-bob pigment theodo ekimetrics brevo "
        "winamax vestiairecollective moonpay offchainlabs omnisend"
    ).split(),
}
ROLE = re.compile(
    r"\b(data|machine learning|ml|mlops|ai|artificial intelligence|research(er)?|scientist|analyst|analytics|"
    r"back[- ]?end|software|server|platform engineer|sre|site reliability|developer|algorithm|bi|deep learning|"
    r"computer vision|nlp|python|java|go(lang)?|quant\w*)\b", re.I)
NOT_ROLE = re.compile(r"\b(sales|account|recruit\w*|marketing|legal|counsel|attorney|data cent(er|re)|partner\w*|"
                      r"customer success|front[- ]?end|ios|android|designer|ux|user research\w*|procurement)\b", re.I)
AMERICAS_ONLY = re.compile(
    r"\b(united states|usa?|canada|india|brazil|mexico|singapore|japan|australia|korea|china|hong kong|"
    r"new york|san francisco|california|washington|seattle|boston|chicago|toronto|tokyo|bangalore|bengaluru|"
    r"texas|austin|denver|palo alto|sydney|gurugram|hyderabad|dubai|colombia|argentina|manila|philippines)\b|, [A-Z]{2}\b", re.I)
EUROPE_OR_WORLD = re.compile(
    r"\b(t[uü]rk\w*|i?stanbul|ankara|izmir|europe\w*|emea|eu|worldwide|global|anywhere|international|"
    r"uk|united kingdom|london|germany|berlin|munich|france|paris|spain|madrid|barcelona|netherlands|amsterdam|"
    r"ireland|dublin|poland|warsaw|portugal|lisbon|italy|sweden|finland|helsinki|estonia|tallinn|denmark|austria|switzerland)\b", re.I)


JUNIOR = re.compile(r"\b(intern\w*|junior|jr|graduate|new grad|entry|working student|werkstudent\w*|stage|stagiaire|"
                    r"apprentice\w*|alternan\w*|student|trainee|early career)\b", re.I)
SCARCE_PLACE = re.compile(r"\b(t[u\u00fc]rk\w*|i?\u0307?stanbul|ankara|izmir|worldwide|global|anywhere|international)\b", re.I)


def stratum(job):
    """Junior roles, and roles in T\u00fcrkiye or open worldwide, are rare, so they get their own quota."""
    if JUNIOR.search(job["title"]):
        return "junior"
    return "scarce_place" if SCARCE_PLACE.search(job["location"]) else "other"


def fetch(url):
    request = Request(url, headers={"User-Agent": "job-board-research/1.0", "Accept": "application/json"})
    with urlopen(request, timeout=40) as response:
        return json.load(response)


def plain(markup):
    text = unescape(unescape(markup or ""))
    text = re.sub(r"(?i)<(br|/p|/li|/h\d|/div)[^>]*>", "\n", text)
    text = re.sub(r"<[^>]+>", " ", text).replace("\u00a0", " ")
    text = re.sub(r"[ \t]+", " ", text)
    return re.sub(r"\s*\n\s*", "\n", text).strip()


def greenhouse(board):
    for job in fetch(f"https://boards-api.greenhouse.io/v1/boards/{board}/jobs?content=true")["jobs"]:
        yield {
            "id": f"greenhouse:{board}:{job['id']}", "employer": board, "url": job["absolute_url"].split("?")[0],
            "company": job.get("company_name") or board,
            "title": job["title"].strip(), "location": (job.get("location") or {}).get("name", "").strip(),
            "workplace_type": None, "body": plain(job.get("content")),
        }


def lever(board):
    for job in fetch(f"https://api.lever.co/v0/postings/{board}?mode=json&limit=500"):
        categories = job.get("categories") or {}
        places = categories.get("allLocations") or [categories.get("location") or ""]
        lists = "\n".join(f"{part.get('text', '')}\n{plain(part.get('content'))}" for part in job.get("lists") or [])
        kind = job.get("workplaceType")
        yield {
            "id": f"lever:{board}:{job['id']}", "employer": board, "url": job["hostedUrl"], "company": board,
            "title": job["text"].strip(), "location": "; ".join(filter(None, places)),
            "workplace_type": None if kind in (None, "unspecified") else kind,
            "body": "\n".join(filter(None, (job.get("descriptionPlain", "").strip(), lists,
                                            job.get("additionalPlain", "").strip()))),
        }


def document(job):
    """The exact text a labeller sees, and the only text a quote may come from."""
    head = [f"Title: {job['title']}", f"Location: {job['location'] or 'not stated'}"]
    if job["workplace_type"]:
        head.append(f"Workplace type: {job['workplace_type']}")
    return "\n".join(head) + "\n\n" + job["body"]


def in_scope(job):
    if not ROLE.search(job["title"]) or NOT_ROLE.search(job["title"]) or len(job["body"]) < 400:
        return False
    return not AMERICAS_ONLY.search(job["location"]) or bool(EUROPE_OR_WORLD.search(job["location"]))


def collect():
    kept, sources, seen = [], [], set()
    for provider, boards in BOARDS.items():
        for board in boards:
            rows = list((greenhouse if provider == "greenhouse" else lever)(board))
            scoped = []
            for job in rows:
                duplicate = (board, job["title"].lower(), sha256(job["body"].encode()).hexdigest())
                if in_scope(job) and duplicate not in seen:
                    seen.add(duplicate)
                    scoped.append(job)
            scoped.sort(key=lambda job: sha256(f"{SELECTION_KEY}:{job['id']}".encode()).hexdigest())
            taken = Counter()
            before = len(kept)
            for job in scoped:
                taken[stratum(job)] += 1
                if taken[stratum(job)] <= PER_STRATUM:
                    kept.append(job)
            sources.append({"provider": provider, "board": board, "published": len(rows), "in_scope": len(scoped),
                            "captured": len(kept) - before})
            print(sources[-1], flush=True)
            time.sleep(0.6)
    return kept, sources


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--fetch", action="store_true", required=True, help="make the public GET requests")
    parser.parse_args()
    jobs, sources = collect()
    jobs.sort(key=lambda job: job["id"])
    CAPTURE.parent.mkdir(exist_ok=True)
    CAPTURE.write_text(json.dumps(jobs, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")
    manifest = {
        "schema": "karera-q1-capture/v2", "captured_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "selection": f"per employer and stratum (junior, scarce place, other), the {PER_STRATUM} lowest SHA-256 of '{SELECTION_KEY}:' + id among in-scope titles and places",
        "sources": sources,
        "postings": [{"id": job["id"], "url": job["url"], "title": job["title"], "location": job["location"],
                      "text_sha256": sha256(document(job).encode()).hexdigest()} for job in jobs],
    }
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(len(jobs), "postings from", len({job["employer"] for job in jobs}), "employers")


if __name__ == "__main__":
    main()
