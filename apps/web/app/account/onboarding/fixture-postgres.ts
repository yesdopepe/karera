// Used only by disposable integration tests. Validate the original DSN and
// project explicit pg fields so configuration cannot override the target.
const dsnPattern = /^postgres(?:ql)?:\/\/([A-Za-z0-9._~-]+):([A-Za-z0-9._~-]+)@127\.0\.0\.1:([1-9][0-9]{0,4})\/(karera_test|karera)$/;
const portPattern = /^[1-9][0-9]{0,4}$/;

export function onboardingFixturePoolOptions(env: Readonly<Record<string, string | undefined>>) {
  const ci = env.CI === "true";
  const actions = env.GITHUB_ACTIONS === "true";
  const expectedDatabase = ci && actions ? "karera" : "karera_test";
  const expectedPort = ci && actions ? "5432" : env.KARERA_ONBOARDING_TEST_DB_PORT;
  const dsn = env.DATABASE_URL;
  const match = dsn?.match(dsnPattern);
  if (ci !== actions || env.KARERA_DISPOSABLE_TEST_DB !== "1" || env.KARERA_RUN_ONBOARDING_STORE_TEST !== "1" ||
      !match || match[0] !== dsn || !expectedPort || !portPattern.test(expectedPort) || Number(expectedPort) > 65_535 ||
      match[3] !== expectedPort || match[4] !== expectedDatabase) {
    throw new Error("Use an explicitly selected disposable loopback database for onboarding tests.");
  }
  const [, user, password] = match;
  return { host: "127.0.0.1", port: Number(expectedPort), database: expectedDatabase, user, password, ssl: false as const };
}
