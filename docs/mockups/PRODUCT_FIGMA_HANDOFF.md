# Karera product design handoff

Download the files in [product](./product/) and open `index.html` locally. The screen links are a clickable, keyboard-accessible design walkthrough; they do not open app routes or call an API. The examples use illustrative content, not live output, metrics, or profile data.

## Screens

| Frame | Product entry point | Behavior to review |
| --- | --- | --- |
| [01 Profile & consent](./product/01-profile.svg) | `/account/assistant?review=profile` | Save only consented details. Removing approval prevents future reuse. Work facts and contact details have separate scopes. |
| [02 Career assistant](./product/02-conversation.svg) | `/account/assistant` | Ask one clarifying question for ambiguous roles. Preserve prior preferences, unsent text, and review navigation. If the model is unavailable, surface the limitation without claiming a model result. |
| [03 Job shortlist](./product/03-jobs.svg) | `/account/assistant?review=leads` | Tie explanations to visible title and posted location, not a personalized score. Distinguish no matches from unavailable sources. Open the chosen posting, not the first result. |
| [04 Company evidence](./product/04-research.svg) | `/account/assistant?review=outreach#official-research` | Show the official page and exact supporting fragment. A careers link is useful to browse but not a deliverable contact. Unsupported or unavailable sources cannot produce a grounded draft. |
| [05 Outreach draft](./product/05-draft.svg) | `/account/assistant?review=outreach&draft=<owned-draft-id>` | Review evidence and exact draft version. Editing requires approval of the new version; a stale approval fails. The current receipt records a dry run, not delivery. |
| [06 Campaign planning](./product/06-campaign.svg) | **Proposed**; no live route in this design. | Future single workspace for approved campaigns. Keep delivery unavailable while recipient verification or provider setup is missing. Follow-ups are off by default in this design and never start without a separate approved plan. Do not restore the former sample campaign route. |
| [07 Application review](./product/07-application.svg) | `/account/assistant?review=application&job=<id>`; Lever also requires `board=<board>`. | Separate approved facts, user confirmations, unanswered required groups, and unverified provider metadata. Recheck discards local confirmations. Skip leaves a requirement open. Official-site handoff only; do not add a Submit button. |
| [08 Activity & recovery](./product/08-recovery.svg) | `/account/assistant` → Review activity / saved task | Keep the last successful state visible. Check saved task status before attempting a replay. Closed postings, provider outage, sign-in and CAPTCHA need distinct user-facing states; CAPTCHA is a proposed official-site handoff, not a currently implemented detector. |

The app already has sign-in, workspace navigation, supported-board reads, and private review flows. The mockups use visual simplifications and propose product refinements. In particular, they do not imply personalized ranking, live email, automatic scheduling, employer form interaction, or submission. Record current behavior separately from design intent.

## Import into Figma

1. Create a private Figma Design file, **Karera · Product flow**. Import the eight SVGs onto a **Reference** page. Each sheet is 392 × 720 px; move the named sheet into a same-size frame and recreate text if the import outlines it. These assets are not pre-linked native Figma frames.
2. Create a **Prototype** page and use vertical Auto Layout with a 20–24 px margin. On desktop keep chat open next to the selected review; on mobile place review below chat, and return focus to the control that opened it. Use the current workspace palette and keep status messages independent of color.
3. Wire the core paths in Figma Prototype: **Profile → Assistant → Jobs → Application → Activity** and **Assistant → Evidence → Draft → Campaign concept**. Link each return action. Make separate component variants for no results / partial sources, required unconfirmed / applicant confirmed, stale approval / approved receipt, and lost response / saved task recovered. Gray disabled buttons should explain what blocks them.
4. Before sharing, rehearse at 390 px and desktop. Check keyboard focus order and clear return targets, one receipt after a repeated approval, no path from the campaign concept to delivery, and no path from the application preview to automatic submission. In the prototype, those outcomes are modeled; runtime checks belong in the actual app.
5. Once the design owner has saved the real file and verified its intended viewing access, record that native prototype URL in `figma-link.md`. No native Figma URL is available in this handoff.

For the older classroom-only interaction experiment, see the separately labeled references in [Mockups](./README.md).
