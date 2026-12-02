# Karera Figma starter

This wireframe is a design handoff for the YVM401 classroom flow, not a live Figma file. It uses a fictional candidate and the reserved demo inbox. The career brief is **proposed**; source viewing, editable copy, reapproval and a browser-only simulated receipt reflect the classroom `/demo` pattern. It does not represent live research, Gmail, ATS or implemented chat.

## Import and make it usable

1. Open [`karera-figma-starter.svg`](./karera-figma-starter.svg) and download the **raw SVG** from GitHub. Create a **Figma Design** file called **Karera · Classroom flow**. Drag the file from your computer **onto the design canvas**, not onto Figma's project browser. [Figma's SVG import instructions](https://help.figma.com/hc/en-us/articles/360040028034-Add-images-and-videos-to-designs) explain how imported SVG becomes editable vector content.
2. Keep the imported copy on a page named **Reference**. Make three 392-pixel-wide frames on **Prototype**, one per screen. Use the vector artwork for alignment; recreate any imported text converted to outlines as text layers. The SVG supplies the wireframe, not native Figma Auto Layout, components or links.
3. Build just four recurring components: **Button** (enabled/disabled), **Status badge** (needs review/approved/rejected/simulated), **Source card** (title/claim/source link), **Draft field** (subject/body). Use vertical Auto Layout with 16–20 px spacing and fill-container widths. For desktop, place evidence and the draft editor side by side, with review actions below; on mobile, stack in reading order and keep controls full width.

## Prototype the parts that matter

| Screen | Key interaction | Acceptance check |
| --- | --- | --- |
| **01 Career brief** | Answer one preference question, view/edit the summary, then open the sample company. | The visible summary mirrors the chosen answer; label this as a concept, not live inference. |
| **02 Source-backed draft** | Inspect the official [product](https://ndt.vidco.com.tr/) and [careers](https://vidco.com.tr/kariyer) sources, edit the subject/body, then review the current version. | The claim has a source, the test recipient is separate from the company channel, and no active vacancy is implied. |
| **03 Approve and dry-run** | Connect **Approve this version** to the enabled simulation state. A subsequent edit returns to **Needs review**; reject leaves simulation disabled. Show the final receipt as an in-frame variant. | One visible simulated receipt; no delivery claim, and no second simulation button after the first. |

Build the review-to-receipt path first. Link **Continue → Review exact version → Approve this version → Simulate** in Figma Prototype mode, with **edit/reject** as alternate paths. Use named variants inside the three frames rather than adding a separate screen for every state.

Before styling, have someone open the prototype at narrow width, locate the evidence, change the draft, and explain why approval is needed again. Then publish only the intended viewers' Figma prototype link in `docs/mockups`; do not put real candidate data or mailbox credentials in either location.
