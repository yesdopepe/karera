# Karera Dispatch
## Professional AI workspace · design rationale and motion direction

Karera should look like a place to do career work. The job, required answers, evidence and next decision should be more prominent than the conversation. Our visual reference is an editorial dossier crossed with a workbench: warm paper, midnight ink, one copper action color and straight, fine rules.

| Research | Decision in Karera |
| --- | --- |
| [Linear's design refresh](https://linear.app/now/behind-the-latest-design-refresh) separates navigation, page hierarchy and dense information without treating every item as a card. | Keep the workspace destinations stable; use an editorial title, compact stage numbers and ruled rows to make results and review scannable. |
| [Microsoft Research's human–AI guidelines](https://www.microsoft.com/en-us/research/blog/guidelines-for-human-ai-interaction-design/) emphasize relevant context, easy correction and helping users understand what the system can do. | Give every outcome a next action. Ask one specific question when required facts are missing. Change or skip it without restarting the workflow. |
| [Google PAIR's explainability guide](https://pair.withgoogle.com/guidebook-v2/chapter/explainability-trust/) puts explanations in the context where users evaluate an output. | Attach the source to the claim. Separate approved facts, session confirmations and unknowns. A citation is a linked source, not a guarantee. |
| [W3C C39](https://www.w3.org/WAI/WCAG22/Techniques/css/C39) and [Figma Smart Animate](https://help.figma.com/hc/en-us/articles/360039818874-Smart-animate-layers-between-frames) guide interaction motion. | Animate a selected job moving into review, not generic loading. Keep feedback brief, preserve focus and offer a movement-free version. Match persistent layer names between frames. |
| [GSAP matchMedia](https://gsap.com/docs/v3/GSAP/gsap.matchMedia%28%29/) supports responsive and reduced-motion branches for complex timelines. | For a short handoff or confirmation cue, browser-native motion is enough. Reserve a library for a later interaction that genuinely needs a coordinated timeline. |

## What to show

1. Start from the dashboard. Pick the exact synthetic job rather than letting the first result silently become the active one.
2. Open the application review, choose a real answer to the example question, and watch only that row change. No answer is inferred from silence.
3. Open the source-backed outreach draft. Review before approval.
4. End on the preview receipt: zero messages sent. No employers or email services are contacted in the design prototype.

## Visual and motion rules

- Use Georgia for editorial job titles and a clean sans for UI. Keep uppercase mono labels short, around navigation, timestamps and technical sources.
- Use a large type and spacing contrast before reaching for another card, border, or accent. Do not add decorative gradients, shimmer or perpetual ambient motion.
- Keep progressive actions purposeful: about 160 ms for a micro state change, 240 ms for a panel change, under 320 ms for the signature transition. Keep keyboard focus visible and predictable, even when motion is disabled.
- Use explicit labels for every status. A preview receipt is not delivery. An unverified fact is not a failed field or an excuse to guess.
- The offline design prototype uses synthetic data. The signed-in product surface retains the actual application and outreach behavior; this visual pass does not enable live sending or submissions.
