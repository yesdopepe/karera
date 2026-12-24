"use client";

import { useActionState, useState } from "react";

import { Button, Checkbox, Notice, TextField } from "@/app/ui";

import { CvAiExtractionReview } from "./ai-extraction-review";
import { approveCvFacts, type CvActionState } from "./actions";
import { blankCvFacts, cvFactFields, cvFactKeys, type CvFactDraft } from "./facts";

const initial: CvActionState = { status: "idle", message: "" };

export function CvReview({ saved }: { saved: CvFactDraft | null }) {
  const [review, setReview] = useState<CvFactDraft>(saved ?? blankCvFacts);
  const [approved, setApproved] = useState(false);
  const [showSaveResult, setShowSaveResult] = useState(false);
  const [state, action, pending] = useActionState(approveCvFacts, initial);
  function stage(field: keyof CvFactDraft, value: string) {
    setReview(current => ({ ...current, [field]: value }));
    setApproved(false);
    setShowSaveResult(false);
  }

  return <>
    <CvAiExtractionReview disabled={pending} current={review} onSelect={stage} />
    <form className="grid gap-3" data-slot="work-facts-form" action={action} aria-labelledby="cv-review-heading" onSubmit={() => setShowSaveResult(true)}>
      <h3 className="m-0 text-base font-semibold" data-slot="work-facts-title" id="cv-review-heading">Facts to save</h3>
      <fieldset className="m-0 grid min-w-0 gap-4 border-0 p-0" data-slot="work-facts-fields" disabled={pending}>
        {cvFactKeys.map((key) => <TextField key={key} name={key} label={cvFactFields[key].label} autoComplete="off" maxLength={cvFactFields[key].limit}
          value={review[key]} onChange={(event) => stage(key, event.target.value)} aria-describedby="cv-review-help" />)}
        <p className="m-0 text-sm text-muted-foreground" data-slot="work-facts-help" id="cv-review-help">Leave out contact details, identity numbers and anything sensitive.</p>
        <Checkbox checked={approved} name="approval" value="reuse-reviewed-work-facts" onChange={(event) => setApproved(event.target.checked)}
          label="Karera may save these facts and use them in my applications and messages." />
        <div><Button type="submit" pending={pending} pendingLabel="Saving…">Save work facts</Button></div>
      </fieldset>
      {showSaveResult && !pending && state.message && <Notice tone={state.status === "saved" ? "success" : "danger"} live>{state.message}</Notice>}
    </form>
  </>;
}
