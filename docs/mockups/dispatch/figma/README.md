# Karera Dispatch · editable Figma generator
This local Figma Desktop development plugin creates a page of native editable frames, live text layers, thin rules, real interaction hosts, and structured buttons. Nothing is uploaded or shared by the plugin. All names and content are synthetic.

## Install and run
1. Unzip this package. Open a new private Figma Design file in **Figma Desktop**. Web Figma can view/edit the result after creation but does not import local development plugins.
2. In Figma Desktop choose **Plugins → Development → New Plugin**, choose **Figma Design** and a blank/no-UI template, then save to a new folder. Figma assigns the manifest ID.
3. From the downloaded package, copy `code.js` over the generated `code.js` (if the generated manifest has another entrypoint, change its `main` to `code.js`). Copy in the rest of the fields from `manifest.template.json` while retaining **the real ID Figma assigned** in the generated manifest. Do not open the template as a manifest.
4. In the private Design file, choose **Plugins → Development → Karera Dispatch — Native Mockups**. If it is not listed, choose **Import plugin from manifest** and select your completed `manifest.json`.
5. The plugin adds a new page named **Karera Dispatch / Prototype**. Press **Present** and select Desktop / Mobile and Motion / Instant. Unmodified shared navigation, job layers, and ledger rows maintain matching names and hierarchy for Smart Animate.

## Present the workbench
Open the sample workspace → select **Data Engineer, Product Analytics** at **Northline Systems** → review application → answer an explicitly missing required question → review a source-backed sample outreach draft → approve the Preview receipt. Choose either Yes or No and use Change Answer to revisit it. The two alternate paths stay in this prototype; neither one writes a real profile or sends anything. The prototype ends with **00 emails sent**.

- Figma native Smart Animate: 160 ms confirmation, 220 ms navigation, 280 ms dossier opening. Matching named layers prevent ordinary navigation chrome from visually resetting.
- Instant flows reproduce the same states and links with all motion disabled.
- Includes eight stages at each size (1440 × 890 desktop, 390 × 900 mobile), duplicated as an instant flow: 32 editable frames total. Georgia falls back to Inter if unavailable.
- Confirmers, credentials, draft text and browser authentication in the real app remain entirely separate from this file. This kit is not published and creates no share link.

## Verification
`node --check code.js` validates syntax; `node verify.mjs` runs the full generator against a mock of the Figma scene API to verify stage count, layer shape, motion modes, connections, rollback and viewport bounds. Additionally type-checked against Figma's official Plugin API typings. This package was not run in a live Figma editor.

References: [Figma Plugin quickstart](https://developers.figma.com/docs/plugins/plugin-quickstart-guide/) · [Plugin manifest](https://developers.figma.com/docs/plugins/manifest/) · [Reaction API](https://developers.figma.com/docs/plugins/api/properties/nodes-reactions/) · [Smart Animate](https://help.figma.com/hc/en-us/articles/360039818874-Smart-animate-layers-between-frames)
