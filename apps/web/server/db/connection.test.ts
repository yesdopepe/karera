import { rootCertificates } from "node:tls";

import { describe, expect, it } from "vitest";

import { parseDatabaseConnection } from "./connection";

const remote = "postgresql://tester:synthetic%40pass@db.example.com:6543/test%2Ddb";

describe("parseDatabaseConnection", () => {
  it("uses verified TLS by default for a remote transaction-pooler connection", () => {
    expect(parseDatabaseConnection(remote, undefined)).toEqual({
      host: "db.example.com",
      port: 6543,
      user: "tester",
      password: "synthetic@pass",
      database: "test-db",
      ssl: { rejectUnauthorized: true },
    });
  });

  it.each(["localhost", "127.0.0.1", "[::1]"])("permits a plain local connection to %s", (host) => {
    const config = parseDatabaseConnection("postgres://tester:fixture@" + host + "/test", undefined);
    expect(config.host).toBe(host.replace(/[\[\]]/g, ""));
    expect(config.port).toBe(5432);
    expect(config.ssl).toBe(false);
  });

  it("keeps verification enabled with an explicit root CA", () => {
    const pem = rootCertificates[0];
    const encoded = Buffer.from(pem).toString("base64");
    expect(parseDatabaseConnection(remote, encoded).ssl).toEqual({ rejectUnauthorized: true, ca: pem });
  });

  it.each(["sslmode=disable", "SSL%4dODE=no-verify", "sslrootcert=a", "host=other.example"])(
    "rejects connection string option %s on runtime and migration URLs",
    (query) => {
      expect(() => parseDatabaseConnection(remote + "?" + query, undefined)).toThrow(/DATABASE_URL must not contain query parameters/);
      expect(() => parseDatabaseConnection(remote + "?" + query, undefined, "DATABASE_MIGRATION_URL"))
        .toThrow(/DATABASE_MIGRATION_URL must not contain query parameters/);
    },
  );

  it("rejects unreadable or invalid certificates without printing the certificate", () => {
    expect(() => parseDatabaseConnection(remote, "invalid-CA")).toThrow(/DATABASE_SSL_CA_BASE64 must contain/);
    const invalidPem = Buffer.from("-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----").toString("base64");
    expect(() => parseDatabaseConnection(remote, invalidPem)).toThrow(/DATABASE_SSL_CA_BASE64 must contain/);
  });

  it("does not expose the password on parse failure", () => {
    const broken = "postgresql://tester:do-not-print-me@[bad-host]/test";
    expect(() => parseDatabaseConnection(broken, undefined)).toThrow(
      /^DATABASE_URL must be a PostgreSQL URI with user, host, and database$/,
    );
  });
});
