---
name: karera-ui-review
description: Review Karera UI and concept changes for coherent product design, useful first-fold hierarchy, keyboard operation and motion. Use before proposing or merging visual changes.
---

1. Read [Karera UI Standard](../../../docs/UI_STANDARD.md) from the checkout.
2. Render the actual changed primary task with synthetic data. Capture desktop 1440 × 900 and mobile 390 × 844, including the state before and after the main action.
3. Use the pinned [Unslop guidance](https://github.com/heydamir/unslop/blob/896748a3220f50b16070b065941d9abba9e9b4f3/skills/unslop/SKILL.md) by Damir Sokolovsky for visual critique. Identify what to remove and what product-specific information should lead. Do not run its helper scripts.
4. Use the pinned [Vercel Web Interface Guidelines](https://github.com/vercel-labs/agent-skills/blob/18e8440f8e9eebe072fe1617bf19af957e942a97/skills/web-design-guidelines/references/command.md) for the behavior review. Verify keyboard, focus visibility and restoration, actionable errors or empty states, touch targets and reduced motion. If the external guides are unavailable, apply the repo standard and record the limitation.
5. Inspect the result independently from the implementation. Name the screen, evidence, and release blocker for each finding. Hold unapproved visual explorations outside the signed-in app even if locally tested.
