export type FixtureField = {
  readonly id: string;
  readonly label: string;
  readonly required: boolean;
  readonly kind: "text" | "email" | "url" | "textarea" | "file" | "single_select";
};

export type PreviewProfile = {
  readonly firstName?: string;
  readonly lastName?: string;
  readonly email?: string;
  readonly phone?: string;
  readonly portfolio?: string;
  readonly projectSummary?: string;
};

export const sampleProfile = {
  firstName: "Ada",
  lastName: "Sample",
  email: "ada.sample@example.com",
  portfolio: "https://example.com/ada-portfolio",
  projectSummary: "Built a small dashboard to summarize job listings and show where each result came from.",
} satisfies PreviewProfile;

export const greenhouseFixture = {
  title: "Junior Data Engineer",
  employer: "Example Analytics",
  fields: [
    { id: "first_name", label: "First name", required: true, kind: "text" },
    { id: "last_name", label: "Last name", required: true, kind: "text" },
    { id: "email", label: "Email", required: true, kind: "email" },
    { id: "phone", label: "Phone", required: true, kind: "text" },
    { id: "portfolio_url", label: "Portfolio URL", required: false, kind: "url" },
    { id: "project_summary", label: "Briefly describe a relevant project", required: false, kind: "textarea" },
    { id: "resume", label: "Resume", required: true, kind: "file" },
    { id: "work_authorization", label: "Are you authorized to work in this country?", required: true, kind: "single_select" },
  ],
} as const satisfies { title: string; employer: string; fields: readonly FixtureField[] };
