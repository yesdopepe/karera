# UI kit

Shared controls for every Karera screen. Import from `@/app/ui`. Chat parts come from `@/app/ui/chat`.

The kit is built on [shadcn/ui](https://ui.shadcn.com) source components (style `radix-nova`), [Radix](https://www.radix-ui.com) behaviour, [Lucide](https://lucide.dev) icons and Tailwind CSS 4. The adapted shadcn sources are in `components/ui`. Feature code uses `app/ui`, not `components/ui`. Licences are in `THIRD_PARTY_NOTICES.md`.

```tsx
import { Button, LinkButton, PageHeader, RecordItem, RecordList, StatusTag } from "@/app/ui";

<PageHeader title="Applications" description="Forms Karera has prepared for you."
  actions={<LinkButton href="/account/jobs" variant="primary">Find a job</LinkButton>} />
<RecordList label="Applications">
  <RecordItem title="Data engineer" href="/account/applications/123" meta="Example Company · Istanbul"
    status={<StatusTag tone="warning">Needs your answer</StatusTag>}
    actions={<Button onClick={open}>Review</Button>} />
</RecordList>
```

## Colours, type and CSS

- `app/chat-theme.css` holds the only palette, as `--kc-*` tokens. `app/base.css` maps the Tailwind and shadcn names to them. Tailwind's own colours are removed, so `bg-red-500` does nothing.
- shadcn calls the hover fill `accent`. The green is `primary`. Extra names: `soft`, `signal`, `dot`, `warning`, `warning-soft`, `destructive-soft`, `sidebar`.
- `dot` (orange) means "needs you" and nothing else. Always say it in words too.
- `<html data-karera-theme="light|dark">` holds an explicit choice. Without it the page follows the device. The dark values are therefore written twice, and `app/chat-theme.test.ts` checks that they match and that text contrast is at least 4.5:1.
- Geist is loaded in `app/layout.tsx` with `next/font`, which downloads it at build time and serves it from Karera. `latin-ext` covers Turkish. Use `var(--kc-font)`, never a font name.
- **Tailwind's reset is not page-wide.** Existing CSS modules rely on browser defaults. The reset applies only to elements with a `data-slot` attribute. If you write a new element with Tailwind classes, give it a `data-slot`, or it keeps the browser's margins and borders.
- CSS modules are not in a layer, so they win over every Tailwind class. A selector such as `.page button` in a feature stylesheet also restyles kit buttons. Keep feature CSS to layout, with class selectors.
- Files here must not be called `page.tsx`, `layout.tsx`, `loading.tsx` or `route.ts`. Next.js would turn them into routes.

## Page contract

- The account layout supplies the navigation, `<main id="main">`, page padding, the skip link, sign out and `ToastProvider`. An account page returns a fragment or `div`: no `<main>`, no page padding, no navigation of its own.
- Start with `PageHeader`. It holds the only `h1`. Use `Section` (an `h2`) for the parts below it. A `RecordItem` directly under `PageHeader` needs `headingLevel={2}`.
- Each page still checks the session itself. The layout is not an authorization boundary.
- Settings sections live under `/account/settings`: account details at the root, then `preferences`, `profile` (saved facts and CV), `connections` (Gmail) and `privacy`. The settings layout supplies their navigation; each section starts with `Section`, not `PageHeader`.
- Build the main view of a record so it also works about 420px wide. It can then open in the chat side panel.

## Components

| Component | Notes |
| --- | --- |
| `Button` | `variant`: `primary` (one per view), `secondary` (default), `quiet`, `danger`. Pass `pending` and `pendingLabel` during a request: repeat clicks are blocked and focus stays put. Default `type` is `button`. |
| `LinkButton` | Navigation that looks like a button. `external` opens a new tab and says so. |
| `TextField`, `TextArea`, `Select` | `label` is required. `hint`, `error` and `optional` are wired to the control for screen readers. Other props go to the native element. `Select` takes `options` or `<option>` children. |
| `Checkbox` | A native checkbox, for a form that is saved and for explicit consent. |
| `Switch` | A setting that applies at once: `checked`, `onCheckedChange`, `pending`. |
| `StatusTag` | `tone`: `neutral`, `info`, `success`, `warning`, `danger`. The words must make sense without the colour. |
| `Notice` | A message in the page. Add `live` when it appears because of an action. |
| `EmptyState` | Why it is empty, and one action. |
| `Dialog`, `ConfirmDialog` | Modal. The parent owns `open`. Focus starts on the title and returns to the opener. `placement="bottom"` is a sheet for small-screen menus. It is rendered at the end of `<body>`, so a submit button inside it does not submit a form around it. `ConfirmDialog` shows `pending` and `error`, so close it only after the action succeeds. Name the effect in `confirmLabel` ("Send to Ayşe Demir", not "OK"). |
| `Tabs` | Views of one record. Every panel stays mounted, so typed text survives. Use links for separate pages. |
| `PageHeader`, `Section`, `Actions` | Page structure. |
| `RecordList`, `RecordItem` | Lists of saved things. |
| `DescriptionList` | Facts about one record: `items={[{ term, detail, note, action }]}`. `note` says where the value came from. `action` is one quiet button. |
| `Skeleton` | Loading lines with a spoken label. Use it in `loading.tsx`. |
| `useToast` | `toast({ message, tone })` for something that already happened. Anything the person must act on goes in a `Notice`. |
| `VisuallyHidden` | Text for screen readers only. `as` makes it a heading. |

## Chat components

They only draw. The parent fetches, streams and saves.

```tsx
<ChatLayout sidebar={<ChatSidebar … />} title={chat.title} needsYou={waiting > 0}
  panel={open && <SidePanel key={open.id} title={open.title} onClose={close} footer={…}>…</SidePanel>}>
  <ChatThread first={turns[0]?.id} last={turns.at(-1)?.id} announcement={busy ? "Karera is writing" : "Reply ready"}>
    <UserMessage text="Apply to the first one" />
    <AssistantMessage text={markdown} streaming={busy} steps={<ActivityStep state="done" label="Filled 11 of 12 fields" />}>
      <ApprovalCard status="Needs one answer" title={jobTitle} actions={<Button variant="primary" onClick={open}>Open form</Button>}>
        Not submitted. You approve the final form.
      </ApprovalCard>
    </AssistantMessage>
  </ChatThread>
  <Composer value={draft} onChange={setDraft} onSend={send} busy={busy} onStop={stop} onAttach={pickFile} />
</ChatLayout>
```

| Component | Notes |
| --- | --- |
| `ChatLayout` | Frame for every signed-in view. `mode="chat"` fills the window. `mode="page"` is for Jobs, Settings and the rest, and scrolls the document. Below 768px the sidebar is a drawer. Below 1024px the panel covers the screen. It contains the skip link and `<main>`. Save `onCollapsedChange` and pass it back as `defaultCollapsed`. |
| `ChatSidebar` | New chat, links, chat history and the account menu with the theme choice. `chats={null}` means loading. `chatActions` adds a menu to each chat. `chatsNote` is for "Show older chats" or an error. |
| `ChatThread` | Follows new text only while the person is at the end. A new `last` id scrolls to the end. A new `first` id means older messages were added above, and the page stays where it is. |
| `UserMessage` | Shows the text exactly as typed. |
| `CopyAnswer`, `EditMessage` | Small buttons for the `actions` of a message. Edit puts the text back into the message box; it does not change the chat. |
| `AssistantMessage` | `text` is Markdown. Raw HTML is shown as text, only web and mail links work, and pictures become links. |
| `ActivityStep` | One thing that was done: `running`, `done` or `failed`. Use real numbers. Children open below it. |
| `StepGroup` | The steps of a finished answer in one closed line. Not when a step failed. |
| `EmailPreview` | A written email, whole, with its next step. Say whether it was sent. |
| `ResultList`, `ResultItem` | Found jobs or companies. `reason` must come from the person's answers or CV. |
| `ApprovalCard` | `state`: `needs-you`, `working`, `done`, `failed`. The body is required and says what has and has not left Karera. |
| `QuestionChoices` | One question with ready answers. Pass `chosen` once it is saved. |
| `SourceLink` | Right after the fact it supports. `href` or `onOpen`. |
| `Composer` | Enter sends, Shift+Enter makes a new line. While `busy`, the send button stops the reply and Enter keeps the draft. On `error`, keep the text in `value`. |
| `EmptyChat` | First screen of a chat: heading, message box, suggestions. |
| `SidePanel` | A record beside the chat. Escape closes it and focus returns. It does not take focus from someone who is typing. |

## Adding a shadcn component

Copy the source from `https://ui.shadcn.com/r/styles/radix-nova/<name>.json` into `components/ui` and keep the licence comment. Import `cn` from `@/lib/utils`; do not install the package named `cn` that the registry lists. Replace `IconPlaceholder` with the Lucide icon, keep targets at least 44px high, remove `outline-none`, and drop `dark:` classes because the tokens already change.

## Words

Sentence case, plain words. Say what happened, whether anything left Karera, and what to do next.
