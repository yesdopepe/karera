# CV onboarding and work preferences

**Task:** A signed-in job seeker turns a CV into search preferences they can understand, correct, and reuse, without being forced to upload anything.

## The flow

1. **Set up your job search.** Offer one primary action, **Choose a CV**, with supported formats and the size limit beside it. **Enter preferences manually** and **Skip for now** remain available. The Assistant stays usable without onboarding.
2. **Check these suggestions.** Show only role, preferred location and work arrangement to start. Include a short reason beside each suggestion; show blank or **No preference** for anything missing or conflicting. Label a historical title **From your experience**, not **Your preferred role**. Changing a value removes its suggestion marker. A damaged, protected or unreadable CV leads to a useful manual path, not invented values or an empty failure screen.
3. **Save work preferences.** Explain that the account remembers the reviewed preferences, not the CV. After save, make **Use saved preferences** an explicit step into editable Find jobs inputs; no search runs until the user submits. Offer **Edit work preferences** and **Forget saved preferences** from a stable app entry point.

## What Karera remembers

- **CV:** Read a user-selected local file in the browser using bounded parsing. Until the person asks for more, do not send, save, log or retain the filename, raw bytes, extracted text or suggestion evidence. Test file choice, replacement and failure with synthetic files. Only advertise the file formats actually verified.
- **Work preferences:** Explicitly confirmed fields belong to the signed-in account. Do not share this record across accounts or let generic profile edits silently replace it. An occasional search does not silently become a preference. Clear only these fields when the person forgets them.
- **Application facts:** Keep separate. The last step may offer to suggest facts from the CV: that sends its text without contact details to the AI model, only after the person presses the button that says so, and saves only the facts the person keeps. An old role, employer location or preference does not become a verified fact for an ATS form. Never infer visa eligibility, salary, preferred location or work arrangement from employment history alone. This flow does not submit applications or send outreach.
- **Search:** For the first version, reuse confirmed role/location as editable input defaults. If a saved preference cannot yet be enforced by the feed, label it as saved but not applied. Do not include preferences in an external model prompt for onboarding.

## Before release

- Verify the actual signed-in journey from the Assistant: choose a synthetic CV → edit a suggestion → save → reload → use saved defaults → change or forget. Verify manual and skip paths, unsupported and unreadable files, and that another account cannot see the saved values.
- Observe browser requests: no file, filename, raw text or suggestion evidence leaves the browser; only the reviewed, saved fields are submitted. Do not count same-origin static parsing assets as a CV data transfer. Confirm intake does not send a model or provider request.
- Check 390 × 844 and 1440 × 900 in both existing themes, keyboard and reduced motion. Expose loading, errors and save status to assistive technology. Keep the initial CV action visible at mobile width.
- Run the exact candidate against disposable fixtures. Distinguish local acceptance from hosted Preview.

Design references: [Support efficient correction](https://www.microsoft.com/en-us/haxtoolkit/guideline/support-efficient-correction/) and [Remember recent interactions](https://www.microsoft.com/en-us/haxtoolkit/guideline/remember-recent-interactions/), Microsoft HAX Toolkit; [Karera UI standard](UI_STANDARD.md).
