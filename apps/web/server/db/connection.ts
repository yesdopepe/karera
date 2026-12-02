import { X509Certificate } from "node:crypto";

const loopbackHosts = new Set(["localhost", "127.0.0.1", "::1"]);

export type PostgresConnection = {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  ssl: false | { rejectUnauthorized: true; ca?: string };
};

export type DatabaseUrlVariable = "DATABASE_URL" | "DATABASE_MIGRATION_URL";

function databaseRootCA(value: string | undefined): string | undefined {
  const encoded = value?.replace(/\s/g, "");
  if (!encoded) return undefined;

  const badCA = () => new Error("DATABASE_SSL_CA_BASE64 must contain a base64-encoded PEM certificate or bundle");

  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw badCA();
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.toString("base64").replace(/=+$/, "") !== encoded.replace(/=+$/, "")) {
    throw badCA();
  }
  const pem = bytes.toString("utf8");
  const certPattern = /-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g;
  const certs = pem.match(certPattern);
  if (!certs || pem.replace(certPattern, "").trim()) throw badCA();

  try {
    for (const cert of certs) new X509Certificate(cert);
  } catch {
    throw badCA();
  }

  return pem;
}

export function parseDatabaseConnection(
  value: string | undefined,
  certificate: string | undefined,
  variable: DatabaseUrlVariable = "DATABASE_URL",
): PostgresConnection {
  if (!value) throw new Error(variable + " is required");

  const badUrl = () => new Error(variable + " must be a PostgreSQL URI with user, host, and database");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    // URL parse errors may contain the full input, including its password.
    throw badUrl();
  }

  if (
    (url.protocol !== "postgres:" && url.protocol !== "postgresql:") ||
    !url.hostname || !url.username || url.pathname.length <= 1 || url.hash
  ) {
    throw badUrl();
  }

  if (url.search) {
    // The pg connection-string parser lets SSL query options replace ssl
    // settings. Take connection fields explicitly and never accept overrides.
    throw new Error(variable + " must not contain query parameters; configure TLS using DATABASE_SSL_CA_BASE64");
  }

  const host = url.hostname.replace(/^\[(.*)\]$/, "$1").toLowerCase();
  const port = url.port ? Number(url.port) : 5432;
  if (port < 1) throw badUrl();
  let user: string;
  let password: string;
  let database: string;
  try {
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
    database = decodeURIComponent(url.pathname.slice(1));
  } catch {
    throw badUrl();
  }
  if (loopbackHosts.has(host)) return { host, port, user, password, database, ssl: false };

  const ca = databaseRootCA(certificate);
  return {
    host, port, user, password, database,
    ssl: ca ? { rejectUnauthorized: true, ca } : { rejectUnauthorized: true },
  };
}
