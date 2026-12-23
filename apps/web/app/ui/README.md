# UI kit

Shared controls for every Karera screen. Import from `@/app/ui`. Colours come only from the `--kc-*` tokens in `app/chat-theme.css`, so light and dark both work.

```tsx
import { Button, LinkButton, Notice, PageHeader, RecordItem, RecordList, StatusTag, TextField } from "@/app/ui";

<PageHeader title="Applications" description="Forms Karera has prepared for you."
  actions={<LinkButton href="/account/jobs" variant="primary">Find a job</LinkButton>} />
<RecordList label="Applications">
  <RecordItem title="Data engineer" href="/account/applications/123" meta="Example Company · Istanbul"
    status={<StatusTag tone="warning">Needs your answer</StatusTag>}
    actions={<Button onClick={open}>Review</Button>} />
</RecordList>
```

## Page contract

- `app/account/layout.tsx` supplies the navigation, the `<main id="main">` element, page padding, the skip link, theme button, sign out and `ToastProvider`. An account page returns a fragment or `div`: no `<main>`, no page padding, no navigation of its own.
- Start with `PageHeader`. It holds the only `h1`. Use `Section` (an `h2`) for the parts below it.
- Each page still checks the session itself. The layout is not an authorization boundary.
- Settings sections live under `/account/settings`: account details at the root, then `preferences`, `profile` (saved facts and CV), `connections` (Gmail) and `privacy`. The settings layout supplies their navigation; each section starts with `Section`, not `PageHeader`.
- `<body>` has no margin. Do not add `margin: -8px`.

## Components

| Component | Notes |
| --- | --- |
| `Button` | `variant`: `primary` (one per view), `secondary` (default), `quiet`, `danger`. Pass `pending` and `pendingLabel` during a request: repeat clicks are blocked and focus stays put. Default `type` is `button`. |
| `LinkButton` | Navigation that looks like a button. `external` opens a new tab and says so. |
| `TextField`, `TextArea`, `Select` | `label` is required. `hint`, `error` and `optional` are wired to the control for screen readers. Other props go to the native element. `Select` takes `options` or `<option>` children. |
| `Checkbox` | For a form that is saved, and for explicit consent. |
| `Switch` | A setting that applies at once: `checked`, `onCheckedChange`, `pending`. |
| `StatusTag` | `tone`: `neutral`, `info`, `success`, `warning`, `danger`. The words must make sense without the colour. |
| `Notice` | A message in the page. Add `live` when it appears because of an action. |
| `EmptyState` | Why it is empty, and one action. |
| `Dialog`, `ConfirmDialog` | Native modal. The parent owns `open`. `ConfirmDialog` shows `pending` and `error`, so close it only after the action succeeds. Name the effect in `confirmLabel` ("Send to Ayşe Demir", not "OK"). |
| `Tabs` | Views of one record. Use links for separate pages. |
| `PageHeader`, `Section`, `Actions` | Page structure. |
| `RecordList`, `RecordItem` | Lists of saved things. |
| `DescriptionList` | Facts about one record: `items={[{ term, detail }]}`. |
| `Skeleton` | Loading lines with a spoken label. Use it in `loading.tsx`. |
| `useToast` | `toast({ message, tone })` for something that already happened. Anything the person must act on goes in a `Notice`. |
| `VisuallyHidden` | Text for screen readers only. |

## Words

Sentence case, plain words. Say what happened, whether anything left Karera, and what to do next.
