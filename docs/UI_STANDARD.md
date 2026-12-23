# Karera UI standard

Karera helps a job seeker find roles, prepare applications and write to companies. It works like a modern chat product: people ask, see what was done, and approve what leaves the app. This standard applies to the product and to mockups. An experiment never becomes an approved reference by itself.

## The design

1. **Chat first.** After sign-in people land in the chat. Navigation and chat history are in a soft neutral sidebar, the conversation is in one centred column, and the message box is at the bottom. Jobs, Applications, Companies, Campaigns, Activity and Settings are full views reached from the sidebar and from cards in the chat. They look like the same quiet product, not a dashboard.
2. **Results stay with the conversation.** Jobs, questions and approvals appear in the reply. A form, a set of emails or research evidence opens in a panel beside the chat, or over it on a phone. The draft in the message box and the scroll position survive.
3. **One system.** Use the components in `apps/web/app/ui` and `apps/web/app/ui/chat`. They are built on shadcn/ui, Radix, Lucide, Geist and Tailwind CSS. The [kit README](../apps/web/app/ui/README.md) explains the components, tokens and CSS rules. Never hard-code a colour, font, radius or shadow in a feature stylesheet, and do not add a second component system.
4. **Quiet colour.** The page is white or near black. Green marks the one main action, sources and success. The orange dot means "needs you" and nothing else. Red is for errors and deletion. Colour never carries meaning alone.
5. **Hierarchy before decoration.** One type family, few weights, thin lines, and space. One clear primary action per view. Sentence case and direct labels. No marketing heroes, decorative charts, card grids, fake activity, confidence badges or filler text.

## Honesty

- Say what happened, what has left Karera, and what to do next. Keep draft, approved, sending, sent, not sent and unconfirmed apart. Never imply a submission or send that did not happen.
- An approval must show everything it covers, including the full text and time of every follow-up. The button, or the line next to it, counts them: "Approve 3 emails and 6 follow-ups".
- Name the effect on the button: "Send to Ayşe Demir", not "OK".
- Show the source next to the fact. Say where a filled value came from: the profile, the CV or an answer.
- Show a count only when it is known. Steps in the chat describe work that really ran.
- Ask one specific question instead of guessing. Let people change or skip it, and answer in their own words.
- Do not show internal words such as workflow, payload, hash, fixture, dry run or prototype. Never invent data on screen.

## Accessibility and behaviour

- Everything works with the keyboard alone, with visible focus. Focus moves into an opened dialog, drawer or panel, and returns to where it came from. Escape closes them.
- Text contrast is at least 4.5:1, and controls and focus at least 3:1, in light and dark.
- Frequent controls are at least 44 by 44px. A link inside a sentence is the exception.
- No horizontal page scroll at 320px wide or at 200% zoom. Long Turkish text and unbroken words wrap. Wide tables and code scroll in their own box.
- New text never moves someone who has scrolled up. Karera never takes the cursor out of a message being typed.
- Never lose typed text because of an error, a panel, a tab or a finished reply.
- Announce results and errors to screen readers once, in words.
- Motion explains a change, takes 160 to 260ms, never blocks a click, and stops with `prefers-reduced-motion`. Do not show artificial progress. Prefer CSS; justify a library.
- Design the other states: loading, empty, partial, source unavailable, unanswered, failed with a retry, and done.

## Before you build

1. Write one sentence that names the person, the job they are doing and the evidence they need.
2. For a new flow, look at two or more relevant examples from product or design-system authors. Note what you borrow, what you leave out and why. A reference is not permission to change the visual language.
3. Update the matching Figma screens for desktop and mobile, with the main task and the loading, empty, error or approval states. Use synthetic data. If you cannot open the file, record the missing step and do not claim that Figma was updated. Do not put the Figma link in a public pull request unless its readers may see the file.
4. Put a new dependency in the pull request with its exact version, licence, size in the client bundle, and why the current code is not enough. Add it to [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).

Useful comparisons: [GOV.UK file upload](https://design-system.service.gov.uk/components/file-upload/) for CV intake, [GOV.UK check answers](https://design-system.service.gov.uk/patterns/check-answers/) for form and email review, and Microsoft HAX on [correcting the assistant](https://www.microsoft.com/en-us/haxtoolkit/guideline/support-efficient-correction/) and [explaining what it did](https://www.microsoft.com/en-us/haxtoolkit/guideline/make-clear-why-the-system-did-what-it-did/).

## Pull request evidence

For every change people can see or operate, include:

- One sentence on what improved, with the exact screen and state.
- Before and after screenshots at **1440 × 900** and **390 × 844**, in light and dark. Add state screenshots where one picture hides the interaction. Synthetic data only.
- A real browser run: enter from the route people use, do the main action, use the keyboard, go back or close, check reduced motion, 200% zoom and axe, and try at least one empty, error or missing-answer case.
- New dependencies and tokens with a reason, or "none".
- A review of the rendered screens by someone other than the author. Can a person tell which record is open, what to do next, what Karera did, and what has or has not left the app? Did the change remove noise or only restyle it? Can people still do everything they could do before?
- Anything that was not checked.

Do not merge if the main task is hidden on the first screen, a control does nothing, screenshots are missing, or the direction is still an unapproved exploration. A green build is not visual approval. Keep prototypes out of runtime routes.

## Reading

- [Vercel Web Interface Guidelines](https://vercel.com/design/guidelines): focus, labels, movement and layout.
- [Microsoft Research, human and AI interaction](https://www.microsoft.com/en-us/research/blog/guidelines-for-human-ai-interaction-design/): helping people understand, correct and trust an assistant.
- [Damir Sokolovsky, Unslop](https://github.com/heydamir/unslop/): finding clutter before choosing a treatment.
