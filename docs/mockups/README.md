# Mockups

## Private prototype: what was verified

The owner-only Figma prototype was reviewed with synthetic data. It has at least eight clickable screens. This checklist describes prototype behavior, not app release status.

| Flow | Verified prototype behavior |
| --- | --- |
| Onboarding / profile | Choose a sample CV, review and save proposed preferences, or skip. Approved profile facts are separate from unapproved claims. |
| Preference chat | The agent asks which of two roles to check and keeps the remote filter. The sample walks through the data engineer choice; it does not save preferences. |
| Job shortlist | Sample postings show why they match and open the corresponding review. The sample jobs are not live vacancies. |
| Company / contact evidence | Posting and approved-profile evidence are distinct. No verified recipient is implied. |
| Email draft / approval | Open and close the sample draft’s inline evidence, return to the same draft, and approve a preview-only receipt. No email is sent. |
| Campaign / follow-up | Open, save, and edit a sample campaign draft. Follow-ups are off in the sample; nothing is queued or scheduled. |
| Application review | Confirm a known Greenhouse answer or skip and leave it open. Lever has a separate review and manual handoff. No employer application is submitted. |
| Workflow recovery | Unknown answers, employer sign-in, CAPTCHA, and unknown response status are distinct. Employer checks are manual; the sample points back to the review or saved receipt, not automatic retry. |

The review did not verify live job search, real credentials or CV uploads, contact verification, campaign delivery, or application submission. Use app test evidence for runtime claims.

## Archived references

- [Eight-screen design handoff](./PRODUCT_FIGMA_HANDOFF.md) and [offline gallery](./product/index.html): older static references, not exports of the current private prototype.
- [Classroom interaction study](./prototype.html) and [screen overview](./prototype-overview.png): local simulation with fictional data. No server, sign-in, or network required.
- [Three-screen SVG starter](./FIGMA_STARTER.md): earlier import starter.

## Issue #5: remaining handoff

Keep [#5](https://github.com/yesdopepe/karera/issues/5) open. The two remaining handoff items are a share-safe viewer pointer in `docs/mockups/figma-link.md`, only if the intended audience is explicitly approved, and approved, sanitized exports of the current prototype in `docs/mockups/`. The archived assets do not count as current exports.
