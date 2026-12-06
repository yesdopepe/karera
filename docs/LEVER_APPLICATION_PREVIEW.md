# Lever application preparation (review-only)

1. Sign in and open **Find job leads**. Search for a role or browse.
2. On a supported Midas or Commencis result, choose **Prepare contact details**.
3. Karera checks the exact public posting and shows its official link. Review the
   contact checklist, and copy any approved details you choose. With no approved
   facts the checklist stays blank; it never substitutes account identity.
4. Open the official posting to verify required fields, questions, uploads,
   eligibility and consent before deciding whether to apply yourself.

Lever’s [official Postings API](https://github.com/lever/postings-api#introduction)
does not expose employer-specific questions. The checklist is not a reproduction
of an employer’s form and cannot establish application completeness or
required-field accuracy. The Greenhouse preview is separate and still reads
public question metadata for its supported board.

Karera uses fixed read-only HTTPS provider endpoints, validates the posting ID
and canonical hosted URL, and sends no profile data or credentials to Lever.
It does not visit an application URL, fill an employer form, submit an
application, or send email. Provider errors and closed/unsupported listings
are shown without exposing approved contact details.
