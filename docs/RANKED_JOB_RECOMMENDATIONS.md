# Consent-gated job ranking for a protected Preview

The original CV is read locally. Only a chosen excerpt goes through the existing
separate CV extraction consent. If rank is enabled and extraction was requested
by chat, the server returns an encrypted, owner-bound 15-minute proposal and
the eligible record IDs/fields. It is not permission to rank.

Review the precise fields and confirm role, location and/or work mode. The
authenticated approval action issues a one-use capability for at most five
minutes; an explicit same-origin request spends it. Neither selected facts
nor preferences are added to saved chat or the application profile. The only
durable ranking marker is a purpose-scoped receipt hash and expiry in the
existing rate limit table. A failed attempt may consume the approval and quota;
do not auto-retry. Resetting the composer drops the local capability, not the
data already transferred to Together. An issued unused capability expires;
this is in-tab approval, not long-term CV memory.

The fixed public feed requests contain no candidate data. Karera filters
matches locally and validates them against fresh descriptions from the same
posting. The model sees selected approved fact values, confirmed preferences,
bounded job excerpts and temporary reference labels. It does not see the
original CV, file or account identifiers, proof, board URLs, or chat history.
The server checks exact identities and listing quotations, and checks owner,
expiry and source versions again before returning. Exact citations demonstrate
provenance, not the truth of a matching model interpretation. Do not claim
eligibility, certainty, or market-wide coverage. Missing metadata stays unknown.

Requires `KARERA_JOB_RANKING=1`, `KARERA_APPLICATION_AGENT=together` and the
server-only `KARERA_ASSISTANT_TOGETHER_API_KEY` in local development or an
intentionally protected Preview. Enable `KARERA_CHAT_CV_EXCERPT=1` for the entry
point in chat. A Together key used for ranking does not approve any transfer;
the individual controls above still apply. Hosted Production is disabled in code.
Tests use synthetic inputs, mocked transport and disposable PostgreSQL only;
no provider, employer, or user CV is accessed. This API cannot upload or submit.
