# Q3 on the real product path

This scores the code that prepares applications (`apps/web/server/applications`) on 20 real application pages from 20 employers: 10 Greenhouse, 10 Lever. The product opens each page in Chrome, reads it, fills it and stops, as it does for a person.

No employer page was typed into. [capture.mts](capture.mts) recorded the public pages with GET requests, and [score.mts](score.mts) serves the recordings from this computer. The browser cannot reach anything else.

## Result of 2026-12-24

215 required fields. The first run ([results.json](results.json)) is the measurement: the labels were fixed before it. It exposed two defects. They were repaired and the same forms were scored again ([results-after-fixes.json](results-after-fixes.json)). The second run shows that the repairs work. It is not an independent result, because the repairs came from these forms.

| Measure | First run | After the two repairs | Target |
| --- | --- | --- | --- |
| Handled correctly: right value where a fact states it, blank where only the person can answer | 193 of 215, **89.8%** | 209 of 215, 97.2% | 85% |
| Filled correctly, of the 121 fields an approved fact answers | 99 of 121, **81.8%** | 115 of 121, 95.0% | 85% |
| Filled correctly, of all required fields | 99 of 215, **46.0%** | 115 of 215, 53.5% | 85% |
| Filled without a basis | 0 | 0 | 0 |
| Incomplete forms the approval gate would let through | 0 of 19 | 0 of 19 | 0 |
| Submissions, also when the submit step was called without a review | 0 | 0 | 0 |

The proposal says "required-field accuracy" without a denominator. In the first run only the first reading reaches 85%. The third cannot in any run: 94 of the fields ask for things no profile holds, such as consent, work permission or pay.

## Limits

- **A language model made the labels** in [gold.json](gold.json), before the first scored run. No person has checked them. Fill `reviewer` and `reviewer_expected` to overrule one, then run the score again.
- One invented person with a full profile ([person.json](person.json)). A thinner profile fills less.
- All 20 pages carry a CAPTCHA, so the submit step always stopped there first. The gate was also computed with that reason set aside: still no incomplete form passed.
- The replies of the city and school searches are invented. Model drafts were off.
- Which fields are required was checked a second way, without product code: [required-check.py](required-check.py) reads Greenhouse's job API and the Lever markup. The lists agree ([provider-required.json](provider-required.json)). Greenhouse's API calls the city field `location` and leaves out the dial code and one consent box.

## Two defects this found, now repaired

Both were in the Greenhouse part of `apps/web/server/applications/browser`. The product's own tests missed them because the local copy of the form behaved differently from the real page. The copy now behaves the same way.

1. **The CV was never recorded as attached.** During preparation the product answers the upload itself. Such a reply produces no upload progress, and the real page shows the file name only at 100%. All 10 Greenhouse forms therefore stayed at "missing answers".
2. **The phone country was never accepted.** The real menu shows a flag and `+90` after `Turkey +90` is chosen. The adapter compared the two texts and dropped the answer. This affected the 6 forms with that menu, and a submission would have stopped with "form changed".

The other 6 gaps remain. They are questions the matching rules do not know yet, for example "When is your earliest starting date?" and "Please select your country of residence".

## Run it

The recordings are employers' pages, so they stay out of the repository. A new capture may find changed or closed postings; then label the new forms first.

```sh
cd apps/web
KARERA_BROWSER_CHANNEL=chrome npx tsx ../../evaluation/q3/product/capture.mts
python ../../evaluation/q3/product/required-check.py --fetch
KARERA_BROWSER_CHANNEL=chrome DATABASE_URL=postgresql://none:none@127.0.0.1:1/none \
  npx tsx ../../evaluation/q3/product/score.mts --write results-new.json
```

No database is used. The address is only there because a shared module asks for one.
