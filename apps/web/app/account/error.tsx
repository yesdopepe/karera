"use client";

import { Button, LinkButton, Notice, PageHeader } from "@/app/ui";

/** Keeps the navigation usable when one page fails. The error itself may hold private data, so it is not shown. */
export default function AccountError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return <>
    <PageHeader title="This page did not load" />
    <Notice tone="danger" live title="Something went wrong on our side" action={<>
      <Button variant="primary" onClick={retry}>Try again</Button>
      <LinkButton href="/account/activity">Open activity</LinkButton>
    </>}>
      If you were sending or submitting something, check Activity before you repeat it.
      {error.digest && <> Error code: {error.digest}.</>}
    </Notice>
  </>;
}
