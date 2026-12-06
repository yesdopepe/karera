# Application profile and live Greenhouse review

The application lane uses an explicit, signed-in opt-in. It never assumes the user’s account name or email is right for a job application. It does not submit applications, write into the employer’s browser form, or upload files.

1. Open **Manage my approved application details** from the sample application preview, or **Approve contact details** from a live Greenhouse review.
2. Enter only the details you want reused (first name, last name, email, or phone), check the approval box, and select **Approve and save details**. Blanks stay blank.
3. Open a supported GitLab Greenhouse lead from **Find Job Leads**, then **Review application**. Karera maps only the approved contact facts to the recognized public fields. Required missing fields are flagged. Custom questions, employment/work authorization, privacy and consent, demographics, cover letters and uploads remain for human review on the official posting.
4. On your application profile, select **Remove approved details** to stop reuse and delete this approved contact record. This leaves the rest of your profile and Karera account unchanged. It cannot clear a clipboard or employer form you already explicitly pasted into.

The saved record is versioned and scoped to the signed-in candidate profile. Saving and removal change only its reserved JSONB key; generic profile operations cannot grant approval through that key and do not serialize it. No schema migration or external credential is required. Incoming public questions use the existing read-only Greenhouse adapter, and nothing from the private profile is included in those provider requests.

This slice does not parse a CV, generate narrative answers, or support every ATS. It is deterministic and uses only the fields you explicitly approve.
