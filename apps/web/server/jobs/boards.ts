export type BoardProvider = "greenhouse" | "lever";
export type BoardRegion = "global" | "eu";
export type BoardRef = { provider: BoardProvider; region: BoardRegion; slug: string };
export type SeedBoard = BoardRef & { company: string; domain: string };

const greenhouse = (slug: string, company: string, domain: string): SeedBoard =>
  ({ provider: "greenhouse", region: "global", slug, company, domain });
const lever = (slug: string, company: string, domain: string): SeedBoard =>
  ({ provider: "lever", region: "global", slug, company, domain });

/**
 * Boards everyone gets. Each public feed answered with open roles on
 * 24 December 2026. People can add more by pasting a board link.
 */
export const seedBoards: readonly SeedBoard[] = [
  // Türkiye
  lever("getmidas", "Midas", "getmidas.com"),
  lever("commencis", "Commencis", "commencis.com"),
  lever("dreamgames", "Dream Games", "dreamgames.com"),
  lever("peakgames", "Peak", "peak.com"),
  lever("trendyol", "Trendyol", "trendyol.com"),
  lever("iyzico", "iyzico", "iyzico.com"),
  greenhouse("rollic", "Rollic", "rollicgames.com"),
  // Europe
  greenhouse("adyen", "Adyen", "adyen.com"),
  greenhouse("algolia", "Algolia", "algolia.com"),
  greenhouse("canonical", "Canonical", "canonical.com"),
  greenhouse("celonis", "Celonis", "celonis.com"),
  greenhouse("contentful", "Contentful", "contentful.com"),
  greenhouse("dataiku", "Dataiku", "dataiku.com"),
  greenhouse("deliveroo", "Deliveroo", "deliveroo.co.uk"),
  greenhouse("flix", "Flix", "flixbus.com"),
  greenhouse("gocardless", "GoCardless", "gocardless.com"),
  greenhouse("graphcore", "Graphcore", "graphcore.ai"),
  greenhouse("hellofresh", "HelloFresh", "hellofresh.com"),
  greenhouse("intercom", "Intercom", "intercom.com"),
  greenhouse("isomorphiclabs", "Isomorphic Labs", "isomorphiclabs.com"),
  greenhouse("jetbrains", "JetBrains", "jetbrains.com"),
  greenhouse("mirakl", "Mirakl", "mirakl.com"),
  greenhouse("monzo", "Monzo", "monzo.com"),
  greenhouse("n26", "N26", "n26.com"),
  greenhouse("raisin", "Raisin", "raisin.com"),
  greenhouse("solarisbank", "Solaris", "solarisgroup.com"),
  greenhouse("stabilityai", "Stability AI", "stability.ai"),
  greenhouse("sumup", "SumUp", "sumup.com"),
  greenhouse("tines", "Tines", "tines.com"),
  greenhouse("trivago", "trivago", "trivago.com"),
  greenhouse("typeform", "Typeform", "typeform.com"),
  greenhouse("wolt", "Wolt", "wolt.com"),
  lever("brevo", "Brevo", "brevo.com"),
  lever("contentsquare", "Contentsquare", "contentsquare.com"),
  lever("doctrine", "Doctrine", "doctrine.fr"),
  lever("finn", "FINN", "finn.com"),
  lever("malt", "Malt", "malt.com"),
  lever("octoenergy", "Octopus Energy", "octopus.energy"),
  lever("pigment", "Pigment", "pigment.com"),
  lever("sonarsource", "Sonar", "sonarsource.com"),
  lever("swile", "Swile", "swile.co"),
  lever("veepee", "Veepee", "veepee.com"),
  lever("younited", "Younited", "younited.com"),
  lever("zopa", "Zopa", "zopa.com"),
  // Global
  greenhouse("anthropic", "Anthropic", "anthropic.com"),
  greenhouse("circleci", "CircleCI", "circleci.com"),
  greenhouse("cloudflare", "Cloudflare", "cloudflare.com"),
  greenhouse("cockroachlabs", "Cockroach Labs", "cockroachlabs.com"),
  greenhouse("databricks", "Databricks", "databricks.com"),
  greenhouse("datadog", "Datadog", "datadoghq.com"),
  greenhouse("discord", "Discord", "discord.com"),
  greenhouse("dropbox", "Dropbox", "dropbox.com"),
  greenhouse("duolingo", "Duolingo", "duolingo.com"),
  greenhouse("elastic", "Elastic", "elastic.co"),
  greenhouse("figma", "Figma", "figma.com"),
  greenhouse("gitlab", "GitLab", "gitlab.com"),
  greenhouse("grafanalabs", "Grafana Labs", "grafana.com"),
  greenhouse("hubspotjobs", "HubSpot", "hubspot.com"),
  greenhouse("mongodb", "MongoDB", "mongodb.com"),
  greenhouse("newrelic", "New Relic", "newrelic.com"),
  greenhouse("pagerduty", "PagerDuty", "pagerduty.com"),
  greenhouse("planetscale", "PlanetScale", "planetscale.com"),
  greenhouse("reddit", "Reddit", "reddit.com"),
  greenhouse("starburst", "Starburst", "starburst.io"),
  greenhouse("stripe", "Stripe", "stripe.com"),
  greenhouse("sumologic", "Sumo Logic", "sumologic.com"),
  greenhouse("twilio", "Twilio", "twilio.com"),
  greenhouse("vercel", "Vercel", "vercel.com"),
  lever("metabase", "Metabase", "metabase.com"),
  lever("moonpay", "MoonPay", "moonpay.com"),
];

const slugPattern = /^[a-z0-9](?:[a-z0-9_-]{0,78}[a-z0-9])?$/i;

/** Reads a pasted Greenhouse or Lever link. Only the board name is kept, never the URL. */
export function parseBoardUrl(value: string): BoardRef | null {
  let url: URL;
  const text = value.trim();
  try { url = new URL(/^https?:\/\//i.test(text) ? text : "https://" + text); } catch { return null; }
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  const [first, second, third] = url.pathname.split("/").filter(Boolean);
  let ref: { provider: BoardProvider; region: BoardRegion; slug: string | null | undefined } | null = null;
  const greenhouseHost = /^(?:job-boards|boards)(\.eu)?\.greenhouse\.io$/.exec(host);
  if (greenhouseHost) {
    const slug = first === "embed" ? url.searchParams.get("for") : first;
    // One public API serves both Greenhouse regions.
    ref = { provider: "greenhouse", region: "global", slug };
  } else if (/^(?:boards-api|api)\.greenhouse\.io$/.test(host) && first === "v1" && second === "boards") {
    ref = { provider: "greenhouse", region: "global", slug: third };
  } else if (host === "jobs.lever.co" || host === "jobs.eu.lever.co") {
    ref = { provider: "lever", region: host === "jobs.eu.lever.co" ? "eu" : "global", slug: first };
  } else if ((host === "api.lever.co" || host === "api.eu.lever.co") && first === "v0" && second === "postings") {
    ref = { provider: "lever", region: host === "api.eu.lever.co" ? "eu" : "global", slug: third };
  }
  if (!ref?.slug || !slugPattern.test(ref.slug)) return null;
  // Lever board names are case-sensitive: api.lever.co knows AIFund but not aifund. Greenhouse ignores case.
  return { provider: ref.provider, region: ref.region, slug: ref.provider === "greenhouse" ? ref.slug.toLowerCase() : ref.slug };
}

export function boardEndpoint({ provider, region, slug }: BoardRef): string {
  return provider === "greenhouse"
    ? `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`
    : `https://${region === "eu" ? "api.eu" : "api"}.lever.co/v0/postings/${slug}?mode=json`;
}

export function boardPage({ provider, region, slug }: BoardRef): string {
  return provider === "greenhouse"
    ? `https://job-boards.greenhouse.io/${slug}`
    : `https://${region === "eu" ? "jobs.eu" : "jobs"}.lever.co/${slug}`;
}

export const providerName = (provider: string) => provider === "greenhouse" ? "Greenhouse" : provider === "lever" ? "Lever" : provider;
