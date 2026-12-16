// Only test code may call this. Match the original text before it can be
// normalized by a URL parser, then pass structured options rather than a DSN
// to pg. Neither parser precedence nor implicit PG_* defaults choose a target.
const fixtureDsn = /^postgres(?:ql)?:\/\/([A-Za-z0-9._~-]+):([A-Za-z0-9._~-]+)@(127\.0\.0\.1|\[::1\]):([1-9][0-9]{0,4})\/(karera_test|karera)$/;
const canonicalPort = /^[1-9][0-9]{0,4}$/;

export function gmailFixturePoolOptions(env: Readonly<Record<string, string | undefined>>) {
  const dsn = env.DATABASE_URL;
  const match = dsn?.match(fixtureDsn);
  const ci = env.CI === "true";
  const expectedDatabase = ci ? "karera" : "karera_test";
  const expectedPort = ci ? "5432" : env.KARERA_GMAIL_DISPATCH_FIXTURE_DB_PORT;
  if (env.KARERA_DISPOSABLE_TEST_DB !== "1" || env.KARERA_RUN_GMAIL_DISPATCH_FIXTURE_TEST !== "1" ||
      !match || match[0] !== dsn || !expectedPort || !canonicalPort.test(expectedPort) ||
      Number(expectedPort) > 65_535 || match[4] !== expectedPort || match[5] !== expectedDatabase) {
    throw new Error("The Gmail claim fixture requires an explicitly selected disposable loopback PostgreSQL database.");
  }
  const [, user, password, hostname] = match;
  return Object.freeze({ host: hostname === "[::1]" ? "::1" : hostname,
    port: Number(expectedPort), database: expectedDatabase, user, password, ssl: false as const,
  });
}
