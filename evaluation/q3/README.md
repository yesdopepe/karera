# Q3: Which required answers can Karera give?

[Real product on 20 recorded employer forms](product/README.md), 2026-12-24: 193 of 215 required fields handled correctly (89.8%), counting a field left to the person as correct when the person has to decide it. 99 of 121 fields with a known answer were filled (81.8%). After two product defects found by this run were repaired, the same forms gave 209 of 215 and 115 of 121; that is a check of the repairs, not a new measurement. Nothing was submitted. The expected answers were made by a model and no person has reviewed them.

Earlier work: [form metadata replay](REAL_FORMS.md).

## Native browser dry run

Use Node 22+ with Playwright available to Node. From the repository root:

    npm install --prefix /tmp/karera-browser playwright@1.62.1
    /tmp/karera-browser/node_modules/.bin/playwright install chromium
    NODE_PATH=/tmp/karera-browser/node_modules node --test evaluation/q3/browser-fill.test.cjs

Set CHROMIUM_PATH to use an installed Chromium executable instead. The browser
worker in packages/ats-browser/fill.mjs accepts a trusted, escaped, local form
template and either archived observation rows or reviewRows(provider, review)
from buildReview / buildLeverFormReview. Only pass reviews based on approved
facts. It creates an offline context, fills unambiguous native controls and
checks the resulting browser values and native validity before returning
statuses. It has no navigation or submit API.

The regression reconstructs 15 forms from recorded metadata. Its country menu
is synthetic. Unsupported controls remain manual. This checks transfer of the
existing 55 required and 18 optional prepared answers into browser controls.
It does not increase the frozen score or verify employer HTML, conditional
questions, file upload, client-side scripts, or delivery. Review status only
covers required controls present in the template.
