/** Opens the applications page with this posting ready to prepare. Nothing starts until the person says so. */
export const startApplicationHref = (postingUrl: string) => "/account/applications?" + new URLSearchParams({ url: postingUrl });

/** The posting behind an "/account/application-preview/…" link from an older chat or bookmark. */
export function postingFromPreviewLink(path: string): string | null {
  const greenhouse = /^\/account\/application-preview\/greenhouse\/([1-9]\d{0,17})$/.exec(path);
  // Those links were only ever made for this one Greenhouse board.
  if (greenhouse) return "https://job-boards.greenhouse.io/gitlab/jobs/" + greenhouse[1];
  const lever = /^\/account\/application-preview\/lever\/([a-z0-9][a-z0-9_-]{0,78})\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(path);
  return lever ? `https://jobs.lever.co/${lever[1]}/${lever[2]}` : null;
}
