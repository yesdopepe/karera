# Q3 real-form inventory and read-only replay

This is **not** the final 85% Q3 result. It separates static field detection from exact approved-value preparation, and it keeps unreplayed employers and unclear requirements visible. It does not test browser validation, actual browser fills, runtime application approval, live submission, or campaign cancellation.

## Reproduce the frozen score offline

From the repository root:

    node --test evaluation/q3/real-score.test.mjs
    node evaluation/q3/real-score.mjs \
      evaluation/q3/real-corpus-greenhouse.json evaluation/q3/real-corpus-lever.json -- \
      evaluation/q3/real-baseline-greenhouse.json

The scorer performs no network I/O. To run only the inventory summary, omit the observation filename after the separator. The baseline was produced by feeding eight read-only public Greenhouse metadata responses into the actual question reader and answer preparation at commit 5e7647a1cb2df8e249dbd78d998cafaf4d092bb4. Each response matched the byte digest of the independent inventory capture. The recordings retain only the resulting group IDs, question labels, requiredness flags, and synthetic proposed values. The repository does not retain the remote response bodies, cookies, tracking details, credentials, or real applicant data.

## What was observed on December 9, 2026

| Provider | Accessible initial forms | Confirmed required groups in inventory | Adapter replay | Correct required answers |
| --- | ---: | ---: | ---: | ---: |
| Greenhouse GitLab | 8 | 76 | 8 | 30/76 (39.47%) |
| Lever Midas and Commencis | 7 | 54 | None in this baseline | Not measured |

The Greenhouse adapter detected all 76 observed required groups and prepared 30 exact values from the fixed synthetic profile: 24 name/email and six residence selections. Forty-six required groups remained manual, with zero unsafe suggestions in these recorded observations and zero writes. The adapter also emitted 16 generic compliance-wrapper rows not individually identified by the review (two wrappers per form); that is a separate coverage discrepancy in optional/unknown sections. No score merges Lever into this Greenhouse-only replay.

## Both adapters replayed on digest-checked responses

Product revision `1947a401333f1bd43b9f31e122ab4cc155d00a20`: **15/15 forms replayed; 130/130 confirmed required groups detected; 55/130 (42.31%) approved answers prepared correctly**. Greenhouse: 30/76. Lever: 25/54. The other 75 required groups stayed manual, with zero unsafe suggestions and zero writes. Six conditional Lever groups remained outside the initially confirmed required denominator. Optional/generic groups can differ, including deliberately redacted Greenhouse compliance labels; do not read 130/130 as perfect coverage of every form control.

**Why the score is capped:** the frozen profile has approved targets for just 55 required groups (30 Greenhouse, 25 Lever), all 55 matched. Meeting 85% on 130 groups would take at least 111 correct answers, 56 more than this profile can support. Keep the denominator intact. Evaluate a richer independently labelled profile as a separate arm; never infer sensitive declarations, count review drafts or relabel manual decisions to meet the target.

The same approved synthetic facts were used for both providers. Seven Lever responses changed byte digests on repeat capture; the independent extractor confirmed the exact same normalized group metadata before the new digests were frozen and the actual adapter ran against those bytes. All eight Greenhouse byte digests were unchanged.

    node evaluation/q3/real-score.mjs \
      evaluation/q3/real-corpus-greenhouse.json evaluation/q3/real-corpus-lever.json -- \
      evaluation/q3/real-replay-both.json

For an adapter rerun, start from a clean Git checkout. Keep matching raw
responses outside Git, named `greenhouse-ID.json` and `lever-ID.html`, and
choose a new output path outside the checkout:

    KARERA_Q3_REPLAY_DIR=/path/to/raw \
      KARERA_Q3_ADAPTER_REVISION="$(git rev-parse HEAD)" \
      KARERA_Q3_REPLAY_OUTPUT=/path/to/new-output.json \
      pnpm --dir apps/web exec vitest run --root ../.. evaluation/q3/real-adapter-replay.test.ts

The harness checks the claimed revision and clean Git tree before and after the
replay, and refuses to overwrite an existing output. This records checkout
provenance only, not dependency provenance or a new capture. The guard tests
run with `node --test evaluation/q3/replay-provenance.test.mjs`. It supplies the bytes to the real readers without a network call. Missing and drifted files remain unscored. The independent capture utility accepts raw files named `ID.json` or `ID.html` in its input folder, needs Python with lxml, and emits group metadata only. Keep positive-fill and detection results separate; this is not an employer-browser autofill test.

## Why the required groups stayed manual

Run `node evaluation/q3/manual-gap-audit.mjs > q3-manual-gap-audit.json`.
This reproduces topic counts from the frozen identified groups; the JSON includes
input SHA-256 digests, the recorded adapter revision, provider denominators, and
the provider/posting/group IDs behind each row. The separately maintained exact
label map describes what the question asks, not what the candidate should
answer. Unmapped labels remain unclassified.

| Question topic | Greenhouse | Lever | Total |
| --- | ---: | ---: | ---: |
| Résumé or CV artifact | 7 | 4 | 11 |
| Employment agreements or visa sponsorship declaration | 15 | 0 | 15 |
| Prior employer affiliation | 6 | 0 | 6 |
| Location or location-based eligibility | 9 | 4 | 13 |
| Current employer | 0 | 4 | 4 |
| Education | 0 | 16 | 16 |
| Skills, projects or applicant choice | 9 | 1 | 10 |
| **Required groups left blank** | **46** | **29** | **75** |

Of 130 initially confirmed required groups on 15 replayed forms, 55 had
approved Gold values for the original synthetic profile; 75 did not and stayed
blank in the read-only replay. The six conditional or unknown Lever groups are
outside these totals. Missing observations, source drift, an unrecognized
required group and non-Gold suggestions are never counted as a handoff. This
is a descriptive explanation of the existing denominator, not a new accuracy
estimate, a ranking of safety, or a recommendation to automate every category.
Four education groups ask for a graduation year; only two are the Midas-style
selects, not two scored additional answers.

## Capture and scoring protocol

- The candidate list was selected before the replay and includes the original eight GitLab roles, four Midas roles and three Commencis postings. **Commencis Cloud Camp is training**, not a guaranteed role; it is retained for this initial ATS schema convenience sample. Decide any narrower inclusion criteria and replacements before scoring a later corpus. This convenience sample is not representative of all employers.
- Read-only HTTPS GETs to fixed official public URLs, no auth, form input, redirect handling, or application submission. Record URL, time, HTTP state and digest. Greenhouse labels were drawn from the published question/group metadata; résumé upload and paste alternatives share a group and hidden coordinates are not independent answers. Nested compliance field metadata is tracked separately without treating it as suitable for answer preparation.
- Lever labels and requiredness were reviewed from initial hosted apply HTML: native or ARIA required flags, rendered marker markup, and required wrapper classes; controls with the same radio name count as one group. Residence/location text with hidden location coordinates is one widget. Never interpret the postings listing API as the application form. Six unmarked visible “If other” companions are coded conditional, not optional. For remaining unmarked controls, optional means only “not marked required on the captured initial page,” not that subsequent runtime validation was verified.
- The synthetic profile intentionally contains only approved name, contact, LinkedIn and residence facts. Exams, degree status, current employer, GPA, file uploads, location/eligibility widgets, consent and unsupported prose stay manual. Exact answers are recorded only on matching confirmed fields. Neither real personal data nor model credentials are needed.
- Each observation must identify a matching form and the same capture digest, following an explicit bridge from provider adapter IDs to independent source group IDs. Group labels use NFC + whitespace normalization; answer values use exact string equality. A stale digest, duplicate ID, unmapped/unknown field, or missing replay is never treated as a passed score. A missing required group or manual handoff cannot count as filled; non-null values outside the approved target set are counted as unsafe suggestions.
- For a Lever adapter replay, collect and freeze a new reviewed snapshot and its predictions from the **same** captured HTML instance, or use reviewed frozen sanitized replay inputs. Do not claim an old digest if a new page capture changed, even if only tracking content changed. Keep the older baseline available for comparison. Record separately whether the chooser verified exact option values and whether a local simulated browser can fill without submitting.

## Project drafts are review-only (separate offline regression)

Run from the repository root with the workspace dependencies installed:

    pnpm --dir apps/web exec vitest run --root ../.. evaluation/q3/draft-replay.test.ts

On revision `0b9a369`, the test reconstructed 123 Greenhouse core question groups from the frozen labels, control types, field names and required flags. An in-memory response feeds the production question reader. The test specifies the expected posting/question IDs separately, without taking them from the reader. It checks verbatim approved project text, evidence quotes, missing details, review counts and the absence of a ready answer for each draft.

| Posting split | Core groups | Group × profile trials | Review drafts | Drafts counted ready |
| --- | ---: | ---: | ---: | ---: |
| Two postings with supported prompts | 32 | 256 | 3 | 0 |
| Six disjoint control postings | 91 | 728 | 0 | 0 |

Eight synthetic profiles were each tried against every group. The Ruby deployment example matched `8916232002:q14`; the Rust review/testing workflow matched `8935315002:q15`. A separate Go CLI example matched the same release question and explicitly lacked an outcome. No approval, skills without a project, unrelated work, ambiguous ownership and sensitive content produced no drafts. The other 981 pairs stayed manual **in the project-draft path**, not necessarily in contact preparation.

These are two known exact prompts and three expected drafts across different profiles, not three additional filled fields. The control split tests unwanted drafting, not generalization to unseen positive prompts. Repeated questions and synthetic profiles are not independent applicants. The reconstruction lacks original bytes, choice lists, hidden fields and supplemental sections. It does not rerun the full adapter score, access employers, use a model, fill a browser or submit anything. The archived **55/130** is unchanged; neither measurement demonstrates the 85% no-manual-intervention target.

**Raw-label caveat:** the frozen inventory normalizes whitespace. It did not expose a trailing ASCII space on the live `8935315002:q15` label that prevented recognition on `0b9a369`. The separate reader regression in `apps/web/server/leads/greenhouse-questions.test.ts` reproduces this raw spelling. Matching now permits outer ASCII spaces only; the display label, HTML stripping and internal whitespace normalization are not used to grant draft eligibility.
