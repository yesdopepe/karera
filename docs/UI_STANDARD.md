# Karera UI standard

Karera helps a job seeker find roles, prepare an application, and review an outreach draft. A user should see the work and the next real decision before seeing explanatory copy about the assistant. This standard applies to mockups and the product; experiments never become approved references automatically.

## Design and implementation

1. **Start with a task.** Write one sentence naming the user, the job they're doing and the evidence they need. A workspace opens on a single useful view, such as a shortlist, an unanswered question, or a draft to review. Avoid generic marketing heroes, decorative charts, card grids, fake activity, confidence badges, filler labels and forced AI copy.
2. **Reuse a coherent system.** Start with the existing Karera controls, typography, spacing, border and color tokens. Consult a mature reference for a missing pattern; for example, [Carbon's DataTable](https://www.carbondesignsystem.com/building-blocks/core/components/data-table/guidelines) for tabular density, or [React Aria](https://react-aria.adobe.com/Table) for accessible selection and sorting. Use semantic HTML unless the interaction needs a primitive. To add one, submit an isolated spike with an exact dependency, lockfile, build/accessibility check and why our current code is insufficient. No wholesale theme swap or parallel component systems.
3. **Make hierarchy do the work.** Prefer one sans system and one action accent; use layout, readable text and whitespace before decoration. Give each view one clear primary action. Use sentence case and direct labels. Alignment, spacing, type and control sizes should remain consistent. Color must not carry meaning alone.
4. **Make Karera's behavior recognizable.** Keep the exact job and its source visible when changing views. Distinguish prepared information, values the user confirmed here, and missing requirements. Show a count only when the denominator is known. Ask one specific question rather than guessing, and allow the user to change or skip it. Show source evidence near the fact. Clearly distinguish draft, review receipt and delivery status. Never imply a submission or send that did not happen.
5. **Respect the viewport.** Check real mobile task completion, not a scaled desktop screenshot. When a selected job needs an answer, show its identity, question and next action in the first mobile viewport where feasible. Use ≥44px touch controls or equivalent spacing for frequent actions. Avoid horizontal page scroll, clipped long labels and visual/focus-order mismatches.
6. **Use motion to explain a change.** Animate only the selected job opening or the affected answer changing. Typical duration is 160–260ms. Do not block clicks, animate layout unnecessarily, hide focus, or show artificial progress. Honor `prefers-reduced-motion`. CSS or the Web Animations API is the default; justify a library for a real coordinated sequence.
7. **Design the other states.** Loose matches, empty results, source unavailable, processing, unresolved answers, error/retry and saved approval must read honestly. Verify keyboard, semantic labels, visible focus, and useful status announcements. Check WCAG AA text contrast and reflow in the tested views.

## Research and Figma for every feature

1. **Compare patterns, not screenshots.** Before designing a new flow or substantially changing one, find at least two relevant online examples from product or design-system authors. Note the user's actual decision, the pattern you would borrow, one thing you would leave out, and why. Reference the sources in the PR or the existing feature design note. Keep Karera's chat-first shell, approved ivory/sage and slate/mint palettes, and shared component tokens; a reference is not permission to change the whole visual language or install a library.
2. **Update the matching Figma flow.** Use shared components and color modes. Cover desktop and mobile, the primary task, and meaningful loading/empty/error or approval handoffs. Link real next/back/skip/retry states where the product supports them. Keep synthetic data in every frame, and distinguish a concept or fixture from a live behavior.
3. **Record parity.** Link the Figma file and affected pages/frames only where the audience is authorized. For a public PR or an audience that differs from the file's, record the frame names and parity status without the URL; share the link privately with authorized reviewers. Verify transitions in Present mode before calling the prototype verified. If the file is inaccessible, update the editable offline kit, record the exact missing Figma step and put it in the follow-up queue; do not say the shared canvas was updated. A critical fix need not wait for file access, but the design handoff still isn't complete.

Starting points to compare with a feature-specific reference:

- **CV intake:** [GOV.UK File upload](https://design-system.service.gov.uk/components/file-upload/) and [Carbon File Uploader](https://www.carbondesignsystem.com/building-blocks/core/components/file-uploader/guidelines) for clear accepted formats, visible selection, and recoverable file errors. Choosing a CV is optional; a failed file doesn't erase editable preferences.
- **Assistant suggestions and saved preferences:** [Microsoft HAX: Efficient correction](https://www.microsoft.com/en-us/haxtoolkit/guideline/support-efficient-correction/) and [Consequences of user actions](https://www.microsoft.com/en-us/haxtoolkit/guideline/convey-the-consequences-of-user-actions/) for editing suggestions and explaining what Save will reuse. Distinguish past experience from desired work and never blur a confirmed account preference into an application fact.
- **Application and outreach review:** [GOV.UK Check answers](https://design-system.service.gov.uk/patterns/check-answers/) and [Microsoft HAX: Explain what the system did](https://www.microsoft.com/en-us/haxtoolkit/guideline/make-clear-why-the-system-did-what-it-did/) for reviewing the actual evidence, editing without restarting, and labeling the final action accurately. Show review-only or no-send receipts as such.
- **Find jobs and navigation:** [Carbon Search](https://v10.carbondesignsystem.com/components/search/usage/) and [Vercel Web Interface Guidelines](https://vercel.com/design/guidelines) for search hierarchy, retained controls, and useful focus. Keep source, job identity, and partial-check status visible; a large table is not a default.

## Pull request evidence

For changes users can see or operate, include:

- A sentence naming what improved and the exact screen and state, with the relevant reference decisions and Figma parity status.
- Before/after screenshots at **1440 × 900** and **390 × 844** for the changed task. Add state screenshots where a single shot would conceal the interaction. Use synthetic data only.
- An actual browser run: enter from the route users open, perform the primary action, exercise keyboard/focus and back/close where relevant, check reduced motion and test at least one empty/error/missing-answer case.
- Proposed dependencies or new visual tokens, with justification. Write “none” if unchanged.
- A second review of the rendered design: can a user identify the active record, next action, what the assistant did, and what has or has not left the app? Did the design remove noise or just restyle it? Note any unverified behavior.

Pause merge if the first fold obscures the main task, a control is decorative, screenshots are missing, or the visual direction is still an unapproved exploration. Keep prototype assets outside runtime routes. Product changes go through normal CI and protected Preview, not directly to Production.

## Reference reading

- [Damir Sokolovsky, Unslop](https://github.com/heydamir/unslop/): audit visual clutter before choosing a treatment.
- [Anthropic, Frontend Design](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md): ground visual choices in the product; avoid fashionable defaults.
- [Vercel Web Interface Guidelines](https://vercel.com/design/guidelines): review actual focus, labels, movement and layout behavior.
- [Microsoft Research Human–AI interaction guidelines](https://www.microsoft.com/en-us/research/blog/guidelines-for-human-ai-interaction-design/): help people understand capabilities, correct errors and avoid false assumptions.

### Account pages

- `app/account/layout.tsx` supplies the navigation, the `main` landmark and the page padding. A page adds only its own content and one `h1`.
- Build pages from [`app/ui`](../apps/web/app/ui/README.md) before adding a new component.

### In-chat reviews and campaign planning

- Keep the two shortcuts below the conversation. Opening them must not discard
  a composer draft or silently invoke a model, research, submission, or send.
- Put a plain-language status next to each exact review link. Use pending only
  when the record says so; do not imply a saved application was filed.
- Use the [GOV.UK task list](https://design-system.service.gov.uk/components/task-list/)
  for adjacent status text and [GOV.UK Details](https://design-system.service.gov.uk/components/details/)
  for revealing optional work on demand. Do not adopt a secondary dashboard or
  color-only status badges.
- Saving a campaign plan is separate from reviewing a message and from launching
  delivery. Make the no-send/no-schedule boundary visible at the save action and receipt.
