# Official source check for the outreach demo

From a local migrated Karera app, sign in and open **Outreach pilot** → **Check official company evidence**.
The signed-in `outreach.research` mutation takes an enumerated ikas topic and tone. It does not
accept a company-supplied URL, free-form instructions, profile data or recipient.

1. Check the Admin API topic. The preview provides the approved company claim, the
   [developer documentation](https://ikas.dev/docs/api/getting-started/authentication), the
   captured date and the short fragments supporting the claim.
2. Check the storefront theme topic. It cites the separate
   [theme introduction](https://ikas.dev/docs/theme/getting-started/introduction) with the beta
   qualification intact.
3. Check the unsupported hiring claim. No draft can be prepared.
4. If confirmed by the exact Careers entry on the [official company site](https://ikas.com/tr/hakkimizda),
   the result recommends the [ikas Careers page](https://ikas.hrpanda.co/tr) for a person to browse.
   This is not a contact email, verified vacancy, or send authorization. When the official link
   cannot be confirmed, the app does not invent or guess a substitute.

The GET reader uses only fixed source URLs, never follows redirects, bounds time and bytes,
does not run page scripts and saves only the reviewed support fragments. Reads do not send
authorization headers, cookies, any user data, or any draft. Each saved snapshot records
source URL and capture time, the SHA-256 of the exact selected content, and the SHA-256 of
the original HTTP bytes. Evidence chunks store ordered text and their SHA-256 values.
An unchanged fragment set reuses its earliest snapshot and IDs. A confirmed careers
channel stores its source, verification basis and confidence against its snapshot; the
linked page itself is not called by the app. Company claims link by exact persisted chunk IDs.

The live source check is separate from the authorizing sample dry run; its preview has no
recipient and cannot be sent. No third-party contact provider is connected, no mailbox is
verified, and no campaign send is enabled. Future contact discovery providers can return
candidates through the read-only interface, but provider confidence must not authorize sends.
The [Q2 gold checklist schema](../evaluation/outreach/q2-gold.schema.json) defines the final
12-case format, not the completed evaluation.
