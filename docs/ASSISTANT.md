# The assistant

Karera is a chat. A person can search jobs, answer preference questions, prepare applications, research companies, write emails and follow a campaign from one conversation. The pages in the menu show the same records.

## How one message is handled

1. The browser makes the ids of the chat and the message and sends them to `POST /api/chat`. The server stores the message before anything else. Sending the same id again never adds it twice.
2. A LangGraph graph with two steps runs. `think` asks the model for text or tool calls. `act` runs one tool. PostgreSQL keeps a checkpoint after every step (schema `karera_agent`).
3. Every tool call is a row in `conversation_steps`, written when it starts and again when it ends. The page draws these rows, so a reload, a second tab and a restart show the same thing.
4. Text and steps are streamed as one JSON object per line. Closing the tab does not stop the work. **Stop** does.

A run holds a lease on its message for 20 seconds and renews it each second. When the server goes away, any open tab takes the message over from the last checkpoint.

## What the model can do

The tools are in `server/chat/tools`. Each one has a strict input schema and calls the same server functions as the pages, with the user id from the session. The model never supplies a user id, and it never sees an approval.

Some answers are too easy to get wrong, so code gives them and the model only passes them on: how long a job in the CV has lasted, which jobs are the same role in several places, and what a search left out when nothing matched everything. When Karera recommends jobs, `show_jobs` puts the cards in the order of the recommendation. It accepts only jobs that this chat has shown.

There is no tool that submits an application, approves emails or continues a paused campaign. The model can only *ask* for that. The graph then stops, and the chat shows the record with **Open form** or **Review emails**.

## Buttons on cards

The next step of a record is also a button on its card. For outreach these are **Find people**, **Check address**, **Write email** and **Review and send**. A press runs one of the same tools without the model, so it costs no model call and cannot be misread. The server checks again that the record belongs to the person and that the step is possible, and answers 409 when it is not. `server/chat/buttons.ts` has the whole list.

**Review and send** builds a campaign draft and opens it. It approves nothing.

## Approval

1. The stop is a row in `conversation_waits`. It names one application or campaign.
2. The person opens the record beside the chat, reads the exact content and presses its own button. That button is the same one as on the page of the record. It stores an approval with a hash of what was shown.
3. The chat reads the approval from the database. Nothing from the browser or the model says "approved". Typing "yes" changes nothing.
4. The worker does the work once. Changed content needs a new approval. An unclear result is never tried again by itself.

A wait can also end because the person chose **Not now**, removed the record, or did not decide within a day.

## Is the answer true?

A model sometimes says "I saved it" without calling a tool. `server/chat/claims.ts` compares every finished answer with the tools that worked. It looks for clear statements in English and Turkish: an action that no tool did, a promise to do something later, a length of time that no tool result has, and a guess whether a contact is a man or a woman.

When it finds one, the model writes the answer once more and is told what is wrong. If the statement is still there, Karera removes the sentence. The corrected text replaces the streamed text on the page, so a wrong sentence can be visible for a moment. The check knows common wordings only. It does not judge advice, or whether a summary is good.

## Text from others

Postings, websites, CVs and emails can contain instructions. Karera treats them as data:

- Tool results with such text are marked, and a system rule says that they give no orders.
- After a tool has read outside text, tools that change what the person saved are refused until the person writes again: preferences, marks on jobs, and the text or settings of drafts and campaigns.
- Other tools still work then, because they can only use what the person named. A recipient is always a stored contact, and a new address must have been typed in full by the person. The words of a button do not count, because they can hold a title from a posting.
- A posting must have been pasted by the person, or be a stored job. A website must be named in the chat, or belong to a stored job. For any other website the chat asks with a button and reads nothing before the click. The button is not offered after outside text was read in the same answer, or for a website that a tool result names, such as the title of a posting.
- Links in a reply are shown as plain addresses.

These rules are code, not requests to the model. `server/chat/chat.postgres.test.ts` runs a model that obeys the attacker.

## Limits

| Limit | Value |
|---|---|
| Model rounds in one message | 8 |
| Tool calls in one message | 14 |
| Time for one message | 170 seconds |
| Tokens in one message | 150,000 |
| Messages per person and hour | 60 |
| Model calls per person and day | 500 |

When a limit is reached, or the model is not set up or does not answer, the chat says so. The buttons in the chat and the pages do not need a model.

## Settings

- `KARERA_ASSISTANT_TOGETHER_API_KEY`: without it, the chat says that the assistant is not set up.
- `KARERA_CHAT_MODEL`: the model for the chat. Blank uses `KARERA_LLM_MODEL`.

## Try it and measure it

```sh
cd apps/web
KARERA_DISPOSABLE_TEST_DB=1 npx vitest run server/chat
KARERA_BROWSER_CHANNEL=chrome pnpm e2e chat
```

The [evaluation](../evaluation/agent/README.md) asks the real model a fixed list of requests in English and Turkish and records which tool it chose, what it got wrong and how long it took.
