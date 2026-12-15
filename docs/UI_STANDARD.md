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

## Pull request evidence

For changes users can see or operate, include:

- A sentence naming what improved and the exact screen and state.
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
