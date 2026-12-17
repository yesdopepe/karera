# Public work contact lookup

In Outreach, check the Docker company source. Karera only shows **Find public work contacts** when that check fetched the exact company page and recorded its response hash. A careers link or vacancy does not have to be confirmed for this separate lookup. The disclosure identifies the exact domain (`docker.com`), Hunter, the possible credit, and what does not happen. Opening the disclosure sends nothing. **Find contacts with Hunter** starts one lookup.

Returned addresses and source links are supplied by Hunter and remain unverified. The results do not select a recipient, alter a draft, enter chat history, or give permission to send email. They disappear when changing company, rechecking evidence, or leaving this view. An empty result means no qualifying matches, not that the company has no contacts.

With an unavailable lookup the person can opt into a manual retry. No action retries itself. At a daily or provider rate limit, the UI tells them to wait instead. Missing config and expired sessions are shown separately without showing provider errors or tokens.

Design references: [GOV.UK Details](https://design-system.service.gov.uk/components/details/) for optional follow-on actions, and [Microsoft HAX: Convey the consequences of user actions](https://www.microsoft.com/en-us/haxtoolkit/guideline/convey-the-consequences-of-user-actions/) for the explicit provider/domain/credit disclosure. No table, confidence badge, or extra page.
