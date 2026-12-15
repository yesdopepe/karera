function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(name + " is required");
  }
  return value;
}

function parseOrigin(value: string): string {
  const url = new URL(value);
  return url.origin;
}

export function getAuthRuntimeConfig() {
  const hostedOnVercel = process.env.VERCEL === "1"
    && (process.env.VERCEL_ENV === "preview" || process.env.VERCEL_ENV === "production");
  const deploymentHost = process.env.VERCEL_URL?.trim();
  const deploymentOrigin = hostedOnVercel && deploymentHost ? "https://" + deploymentHost : undefined;
  const baseURL = parseOrigin(
    process.env.BETTER_AUTH_URL || process.env.NEXT_PUBLIC_APP_URL || deploymentOrigin || "http://localhost:3000",
  );
  // Vercel provides the Git branch alias at runtime. Never derive this trust
  // from request headers, and accept only a literal generated Vercel hostname.
  const branchHost = process.env.VERCEL_BRANCH_URL?.trim();
  const branchOrigin = hostedOnVercel && process.env.VERCEL_ENV === "preview"
    && branchHost && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$/.test(branchHost)
    && branchHost.includes("-git-")
    ? "https://" + branchHost
    : undefined;
  const secret = required("BETTER_AUTH_SECRET");

  if (secret.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must be at least 32 characters");
  }

  const additionalOrigins = (process.env.AUTH_TRUSTED_ORIGINS ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map(parseOrigin);

  const trustedOrigins = Array.from(new Set([baseURL, ...additionalOrigins, ...(branchOrigin ? [branchOrigin] : [])]));
  // Vercel overwrites this header on hosted deployments to prevent IP spoofing.
  // Other hosts must set an explicit header that their own proxy overwrites.
  const trustedIpHeader = process.env.AUTH_TRUSTED_IP_HEADER?.trim()
    || (hostedOnVercel ? "x-forwarded-for" : null);

  const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const googleEnabled = Boolean(googleClientId && googleClientSecret);

  return {
    baseURL,
    secret,
    trustedOrigins,
    trustedIpHeader,
    google: googleEnabled
      ? { clientId: googleClientId as string, clientSecret: googleClientSecret as string }
      : null,
  };
}
