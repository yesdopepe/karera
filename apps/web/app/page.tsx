import Link from "next/link";

const goals = [
  "Learn preferences with expected information gain",
  "Research companies and contacts with traceable evidence",
  "Draft outreach that never invents unsupported company claims",
  "Require approval before email sends or application submissions"
];

export default function HomePage() {
  return (
    <main style={{ maxWidth: 760, margin: "64px auto", fontFamily: "system-ui", padding: 24 }}>
      <p style={{ textTransform: "uppercase", letterSpacing: 1.2 }}>Karera</p>
      <h1>Conversational career agent</h1>
      <p>Explore the classroom prototype for evidence-grounded career outreach.</p>
      <p>
        <Link href="/demo">Open the classroom demo</Link>
        {" "}· Review a sourced draft and simulate delivery. No emails are sent.
      </p>
      <p><Link href="/sign-in">Sign in to your Karera account</Link></p>
      <ul>{goals.map((goal) => <li key={goal}>{goal}</li>)}</ul>
    </main>
  );
}
