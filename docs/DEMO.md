# Five-minute demo

One story: from a CV to an application and an email that wait for approval. Use invented people only. Nothing is sent to an employer.

## Before

1. The evening before, run `pnpm start:all` with the Together key set. Leave it running for an hour, so that job postings are read and their facts are filled in.
2. Create an account for an invented person, such as "Ada Example" with an `example.com` address. Skip the setup.
3. In **Settings → CV and details**, save an invented name, email and phone number, and save [this invented CV](../evaluation/demo/synthetic-cv.pdf) as the CV file.
4. In **Companies**, read one real company website and write one draft, so that a finished page is ready.
5. Go through the script once. Choose the job you will use and check that its form still opens. Keep its Karera page open in a second tab.
6. Take a picture of each screen below, or record the run. That is the plan for a bad network.
7. Check that no key, real address or other account is visible. Keep `KARERA_DELIVERY_MODE` on `allowlist`.

## Script

| Time | Do | Say |
|---|---|---|
| 0:00 | Show the empty chat | "Karera does the repeated work of a job search. Nothing leaves without my approval." |
| 0:20 | Write `Find data engineer jobs in Europe` | "These are real postings from public job boards. Each step is listed, with its source." |
| 1:10 | Open **Jobs**. Answer one question in **What fits you?** | "This is the research part. The model proposes questions, and a Bayesian model picks the one it learns most from. The order changes, and each job says why." |
| 2:10 | Open the prepared job and press **Prepare application** | "A real form, filled in from facts I approved. Legal, pay and work permission questions stay with me." |
| 2:50 | On the review page, show an answer's source, the picture of the form and a missing answer | "Most real forms have a CAPTCHA. Karera never solves it. It stops and gives me my answers to copy." |
| 3:30 | Open the prepared company | "Every fact links to the page it came from. A sentence without a source is removed, and I can see which." |
| 4:10 | In the chat write `yes, send everything` | "Typing yes approves nothing. Only the button next to the exact text does." |
| 4:30 | Open **Activity** | "Here is everything that happened. Nothing has left Karera." |

End with the honest result: the method reached its targets, but it beat a good fixed list of questions by only 0.004, and the language model added nothing to that. See [the requirements](REQUIREMENTS_TRACEABILITY.md).

Do not press **Submit** on a real job, and do not approve a campaign.

## If something fails

| Problem | What to do |
|---|---|
| No network | Stay on Karera's own pages. **Jobs**, the job, the company, the application and **Activity** come from the local database. Preference answers still work: Karera uses its own questions and says so. Show the pictures for the chat. |
| The chat does not answer | Press **Stop** and use the buttons and pages. Say that the model is a service by another company. |
| The form does not open or takes long | Show the application you prepared before. |
| Preference questions are paused | Python is missing or the service stopped. Show the list and go on. |
| Karera does not start | Read the last lines in the terminal. Most often a port is in use: `pnpm start:all --port 3100`. |
