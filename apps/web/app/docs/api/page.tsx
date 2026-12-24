import type { Metadata } from "next";

import { AuthScreenHeader } from "@/app/auth-screen-header";
import { LinkButton, PageHeader } from "@/app/ui";
import { apiReference, type Endpoint, type Field } from "@/server/api/reference";
import { getAuthRuntimeConfig } from "@/server/auth/config";

import styles from "./api.module.css";

export const metadata: Metadata = { title: "API | Karera", description: "Read your Karera data from your own programs." };

export default function ApiPage() {
  const reference = apiReference(getAuthRuntimeConfig().baseURL);
  return <>
    <AuthScreenHeader />
    <main className={styles.page}>
      <PageHeader title={reference.title} description={reference.description} actions={<LinkButton href="/api/openapi.json" external>OpenAPI file</LinkButton>} />
      <dl className={styles.facts}>
        <div><dt>Address</dt><dd><code>{reference.base}</code></dd></div>
        <div><dt>Version</dt><dd>{reference.version}</dd></div>
        <div><dt>Signing in</dt><dd>Requests use the cookie you get when you sign in to Karera. A request without it gets status 401.</dd></div>
        <div><dt>Changes</dt><dd>A request that changes something must also carry Karera’s address in its <code>Origin</code> header.</dd></div>
        <div><dt>Problems</dt><dd>An error has a <code>message</code> written for people and a <code>code</code> for programs. Status 429 means too many requests in one minute.</dd></div>
      </dl>
      <div className={styles.columns}>
        <nav aria-label="API contents" className={styles.contents}>
          {reference.groups.map((group) => <div key={group.name}>
            <h2>{group.name}</h2>
            <ul>{group.endpoints.map((item) => <li key={item.id}><a href={"#" + item.id}>{item.summary}</a></li>)}</ul>
          </div>)}
        </nav>
        <div className={styles.endpoints}>
          {reference.groups.flatMap((group) => group.endpoints).map((item) => <EndpointDetails key={item.id} endpoint={item} />)}
        </div>
      </div>
    </main>
  </>;
}

function EndpointDetails({ endpoint }: { endpoint: Endpoint }) {
  return <section aria-labelledby={endpoint.id} className={styles.endpoint}>
    <h2 id={endpoint.id}>{endpoint.summary}</h2>
    <p className={styles.address}><strong>{endpoint.method}</strong> <code>{endpoint.path}</code></p>
    <p>{endpoint.description}{!endpoint.needsSession && " You do not need to be signed in."}</p>
    {endpoint.inputs.length > 0 && <Fields title="You can send" fields={endpoint.inputs} inputs />}
    <Fields title="You get back" fields={endpoint.outputs} />
  </section>;
}

function Fields({ title, fields, inputs = false }: { title: string; fields: Field[]; inputs?: boolean }) {
  return <>
    <h3>{title}</h3>
    <dl className={styles.fields}>{fields.map((field) => <div key={field.name}>
      <dt><code>{field.name}</code>{inputs && field.required && <span> Required</span>}</dt>
      <dd>{field.kind}{field.note && <>. {field.note}</>}</dd>
    </div>)}</dl>
  </>;
}
