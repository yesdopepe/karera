# Karera contributor instructions

## UI changes

Use the checked-in [Karera UI review skill](.agents/skills/karera-ui-review/SKILL.md) for visual work. Before changing user-facing layout, styling, copy, or interaction, read [Karera's UI standard](docs/UI_STANDARD.md). Work from the current product flow, not an unrelated dashboard or landing template. Keep visual exploration separate from product implementation and do not treat a proposed design as an approved reference.

Every visual PR needs the desktop and mobile evidence in the standard, the main interaction tested through the browser, and a different reviewer to inspect the screenshots. A green build alone is not visual approval. Leave existing auth, data, and approval boundaries intact.
