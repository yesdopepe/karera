"use client";

import { memo } from "react";

import { Button, LinkButton, Notice } from "@/app/ui";
import { ActivityStep, AssistantMessage, CopyAnswer, EditMessage, SourceLink, StepGroup, UserMessage } from "@/app/ui/chat";
import type { ChatRecords, ChatStep, ChatTurn } from "@/server/chat/view";

import { CardView, type CardActions } from "./cards";
import { cardsOf } from "./turns";
import { problems } from "./words";

type TurnProps = {
  turn: ChatTurn;
  records: ChatRecords;
  /** Keys of the cards that are drawn in full here. */
  full: string;
  busy: boolean;
  last: boolean;
  /** Going on by itself did not work. */
  stuck: boolean;
  actions: CardActions & { edit: (message: string) => void; resume: (turnId: string) => void };
};

/** One message and what Karera did with it. Memoised, so a long chat stays quick while an answer is written. */
export const TurnView = memo(function TurnView({ turn, records, full, busy, last, stuck, actions }: TurnProps) {
  const shownInFull = full.split(" ");
  const running = turn.status === "running" && !stuck;
  // A button writes the message itself, and no words come back.
  const pressed = turn.status === "done" && !turn.reply;
  const steps = turn.steps.map((step) => <Step key={step.id} step={step} ended={!running} />);
  // One step says what was done as well as a summary would, and a failed one must stay in sight.
  const fold = turn.status === "done" && Boolean(turn.reply) && steps.length > 2 && turn.steps.every(({ status }) => status === "done");
  return <>
    <UserMessage text={turn.message} actions={last && !busy && !pressed && <EditMessage onEdit={() => actions.edit(turn.message)} />} />
    <AssistantMessage text={turn.reply || undefined} streaming={running} actions={!running && <CopyAnswer text={turn.reply} />} steps={fold ? <StepGroup count={steps.length}>{steps}</StepGroup> : steps.length > 0 ? steps : undefined}>
      {cardsOf(turn).map(({ key, stepId, card }) => <CardView key={key} card={card} stepId={stepId} records={records} full={shownInFull.includes(key)} busy={busy} last={last} asked={turn.message} actions={actions}
        waitingTurn={turn.wait?.status === "waiting" && key === `${turn.wait.kind}:${turn.wait.recordId}` ? turn.id : null} />)}
      {turn.status === "stopped" && <div data-slot="stopped" className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
        <p>You stopped this answer.</p>
        {last && <Button variant="quiet" disabled={busy} onClick={() => actions.again(turn.message)}>Try again</Button>}
      </div>}
      {stuck && <Notice tone="warning" action={<Button onClick={() => actions.resume(turn.id)}>Go on</Button>}>Karera was interrupted and could not go on by itself.</Notice>}
      {turn.problem && <Notice tone="warning" action={last && <>
        {problems[turn.problem].again && <Button disabled={busy} onClick={() => actions.again(turn.message)}>Try again</Button>}
        <Button disabled={busy} onClick={() => actions.press({ type: "show_status" }, "What needs me?")}>What needs me?</Button>
        <LinkButton href="/account/jobs">Open jobs</LinkButton>
      </>}>{problems[turn.problem].text}</Notice>}
    </AssistantMessage>
  </>;
});

function Step({ step, ended }: { step: ChatStep; ended: boolean }) {
  const state = step.status === "running" && ended ? "failed" : step.status;
  const detail = step.detail.length > 0 || step.sources.length > 0;
  return <ActivityStep state={state} label={step.label}>
    {detail && <div data-slot="step-more" className="grid gap-2">
      {step.detail.length > 0 && <ul data-slot="step-lines" className="grid gap-1">{step.detail.map((line, index) => <li key={index} data-slot="step-line" className="whitespace-pre-line">{line}</li>)}</ul>}
      {step.sources.length > 0 && <p data-slot="step-sources" className="flex flex-wrap gap-1.5">{step.sources.map((source) => <SourceLink key={source.url} href={source.url}>{source.label}</SourceLink>)}</p>}
    </div>}
  </ActivityStep>;
}
