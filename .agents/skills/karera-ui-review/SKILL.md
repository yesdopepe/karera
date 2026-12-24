---
name: karera-ui-review
description: Review Karera UI and concept changes for the chat-first design, honest status, useful first view, keyboard operation and motion. Use before proposing or merging visual changes.
---

1. Read the [Karera UI standard](../../../docs/UI_STANDARD.md) and the [kit README](../../../apps/web/app/ui/README.md) from the checkout.
2. Run the changed task in a real browser with synthetic data. Capture 1440 × 900 and 390 × 844, in light and dark, before and after the main action. Look at every picture.
3. Check that the change uses `app/ui` and `app/ui/chat`. Report hard-coded colours, fonts, radii or shadows, element selectors in feature CSS that restyle the kit, and new elements with Tailwind classes but no `data-slot`.
4. Read every sentence about sending, submitting or approving, and compare it with what the code did. An approval must show and count everything it covers. A wrong or vague one blocks the release.
5. Use the pinned [Unslop guidance](https://github.com/heydamir/unslop/blob/896748a3220f50b16070b065941d9abba9e9b4f3/skills/unslop/SKILL.md) by Damir Sokolovsky for visual critique. Say what to remove and what should lead. Do not run its helper scripts.
6. Use the pinned [Vercel Web Interface Guidelines](https://github.com/vercel-labs/agent-skills/blob/18e8440f8e9eebe072fe1617bf19af957e942a97/skills/web-design-guidelines/references/command.md) for behaviour. Work with the keyboard only. Check focus into and out of dialogs, the drawer and the side panel, Escape, 44px targets, reduced motion, 200% zoom, 320px width, long Turkish text, unbroken words, and axe. If an external guide is unavailable, apply the standard and record that.
7. In the chat, also check that streaming does not move someone who scrolled up, that a failed send keeps the draft, and that opening a panel keeps the draft and scroll position.
8. Compare with the version before the change. List anything a person can no longer do.
9. Review independently of the author. For each finding, name the screen, the evidence and whether it blocks the release. Keep unapproved explorations out of the signed-in app, even if they work locally.
