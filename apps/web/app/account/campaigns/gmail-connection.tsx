"use client";

import { useEffect, useRef, useState } from "react";

import { Button, ConfirmDialog, LinkButton, Notice, RecordItem, RecordList, StatusTag } from "@/app/ui";
import { authClient } from "@/lib/auth-client";
import { gmailScopes } from "@/server/mail/rules";

import { messageOf, mutate, query, type Gmail } from "./api";

const permissionsPage = "https://myaccount.google.com/permissions";

/** What Google or the sign-in library sent back when connecting did not finish. */
function connectError(code: string): string {
  switch (code) {
    case "access_denied": return "You did not give Karera permission at Google, so nothing changed.";
    case "account_already_linked_to_different_user": return "That Google account already belongs to another Karera account. Choose a different one.";
    default: return "Google did not finish connecting. Nothing was sent. Try again.";
  }
}

const describe = {
  connected: "Karera sends the emails you approve from this address. To notice replies it reads who wrote and the subject, never the text of an email.",
  not_connected: "Connect the Gmail account you want to send from. It can be different from the address you sign in with. Karera asks to send email and to read who wrote and the subject. It cannot read the text of your emails.",
  missing_permission: "Karera needs both permissions: one to send the emails you approve, one to notice replies. Connect again and leave both boxes ticked.",
  reconnect: "Google no longer lets Karera use this account. Running campaigns are paused until you reconnect it.",
  unavailable: "Google did not answer, so Karera could not check your account. Nothing was sent.",
  not_configured: "Gmail cannot be connected yet because this copy of Karera has no Google client. Whoever runs it needs to set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, then restart Karera.",
} as const satisfies Record<Gmail["state"], string>;

const tags = {
  connected: { label: "Connected", tone: "success" }, not_connected: { label: "Not connected", tone: "neutral" },
  missing_permission: { label: "Permission missing", tone: "warning" }, reconnect: { label: "Reconnect needed", tone: "warning" },
  unavailable: { label: "Could not check", tone: "warning" }, not_configured: { label: "Not set up", tone: "warning" },
} as const satisfies Record<Gmail["state"], { label: string; tone: "success" | "neutral" | "warning" }>;

/** The sending account. Used by Campaigns and by Settings, so `returnTo` says where Google brings the person back. */
export function GmailConnection({ initial, returnTo, errorReturnTo = returnTo, returnedError, recheck, onChange, headingLevel = 3 }: {
  initial: Gmail; returnTo: string; /** A page that can show what went wrong at Google. */ errorReturnTo?: string; returnedError?: string; onChange?: (gmail: Gmail) => void; headingLevel?: 3 | 4;
  /** A new value asks the server again: a running campaign can find out that the permission ended. */
  recheck?: string;
}) {
  const [gmail, setGmail] = useState(initial);
  const [pending, setPending] = useState<"connect" | "check" | "disconnect" | null>(null);
  const [error, setError] = useState(returnedError ? connectError(returnedError) : "");
  const [asking, setAsking] = useState(false);
  const [ended, setEnded] = useState<"revoked" | "kept" | null>(null);
  const address = "email" in gmail ? gmail.email : null;

  function show(next: Gmail) {
    setGmail(next);
    onChange?.(next);
  }

  const changed = useRef(onChange);
  useEffect(() => { changed.current = onChange; }, [onChange]);
  useEffect(() => {
    if (!recheck) return;
    const controller = new AbortController();
    query("mail.status", undefined, controller.signal).then((next) => {
      setGmail(next);
      changed.current?.(next);
    }, () => undefined);
    return () => controller.abort();
  }, [recheck]);

  async function connect() {
    setPending("connect");
    setError("");
    try {
      // "consent" makes Google return a lasting permission, not one that ends in an hour.
      const result = await authClient.linkSocial({
        provider: "google", scopes: Object.values(gmailScopes), callbackURL: returnTo, errorCallbackURL: errorReturnTo,
        additionalParams: { access_type: "offline", prompt: "consent select_account" }, ...(address ? { loginHint: address } : {}),
      });
      if (!result.error) return; // The browser is on its way to Google.
      setError("Karera could not open Google. Nothing changed. Try again.");
    } catch {
      setError("Karera could not be reached. Check your connection and try again.");
    }
    setPending(null);
  }

  async function check() {
    setPending("check");
    setError("");
    try {
      show(await query("mail.status", undefined));
    } catch (problem) {
      setError(messageOf(problem));
    }
    setPending(null);
  }

  async function disconnect() {
    setPending("disconnect");
    setError("");
    try {
      const { revoked } = await mutate("mail.disconnect", undefined);
      setEnded(revoked ? "revoked" : "kept");
      setAsking(false);
      show({ state: "not_connected", delivery: gmail.delivery });
    } catch (problem) {
      setError(messageOf(problem));
    }
    setPending(null);
  }

  const canConnect = gmail.state === "not_connected" || gmail.state === "missing_permission" || gmail.state === "reconnect";
  const connectLabel = gmail.state === "not_connected" ? "Connect Gmail" : "Reconnect Gmail";
  return <>
    <RecordList label="Sending account">
      <RecordItem headingLevel={headingLevel} title={address ?? "Gmail"} status={<StatusTag tone={tags[gmail.state].tone}>{tags[gmail.state].label}</StatusTag>}
        actions={<>
          {canConnect && <Button variant={gmail.state === "not_connected" ? "secondary" : "primary"} pending={pending === "connect"} pendingLabel="Opening Google…" onClick={() => void connect()}>{connectLabel}</Button>}
          {gmail.state === "unavailable" && <Button pending={pending === "check"} pendingLabel="Checking…" onClick={() => void check()}>Check again</Button>}
          {address && <Button variant="quiet" onClick={() => { setError(""); setEnded(null); setAsking(true); }}>Disconnect</Button>}
        </>}>
        <p>{describe[gmail.state]}</p>
        {gmail.state === "connected" && gmail.delivery === "allowlist" && <p>This copy of Karera may only send to its test addresses.</p>}
        {error && !asking && <Notice tone="danger" live>{error}</Notice>}
        {ended === "revoked" && <Notice tone="success" live>Gmail is disconnected. Google removed Karera’s permission and Karera deleted its access. Running campaigns are paused.</Notice>}
        {ended === "kept" && <Notice tone="warning" live action={<LinkButton href={permissionsPage} external>Open Google permissions</LinkButton>}>
          Karera deleted its access and paused running campaigns, but Google did not confirm that the permission is gone. Remove Karera on Google’s permissions page.
        </Notice>}
      </RecordItem>
    </RecordList>
    <ConfirmDialog open={asking} title="Disconnect Gmail?" confirmLabel="Disconnect Gmail" pendingLabel="Disconnecting…" tone="danger"
      description={`Karera will no longer send from ${address ?? "this account"} or notice replies. Running campaigns pause. Emails that were already sent stay sent.`}
      pending={pending === "disconnect"} error={error || undefined} onCancel={() => { setAsking(false); setError(""); }} onConfirm={() => void disconnect()} />
  </>;
}
