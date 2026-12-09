// Narrow, independently checked gold for the built-in pilot, NOT the final 12-case set.
// Sources were checked 2026-12-09. An evidence ID identifies the app's matching
// curated source, not an arbitrary source with a name that happens to match.
export const sourceLabels = {
  "api-docs": {
    id: "c2dfa121-9c42-4203-a709-1c744c8597be",
    url: "https://ikas.dev/docs/api/getting-started/authentication",
    basis: "Private Apps authentication and the documented Admin GraphQL endpoint.",
  },
  "theme-docs": {
    id: "ffbaadd4-35f7-43a9-b5c4-707f2ff5845d",
    url: "https://ikas.dev/docs/theme/getting-started/introduction",
    basis: "Storefront theme development documentation expressly described as beta and early-access.",
  },
};

export const ikasGold = [
  {
    id: "ikas-platform-engineering",
    draftExpected: true,
    suitableChannels: [], // pilot makes no verified channel recommendation
    support: [{
      text: "ikas documents a GraphQL Admin API for private integrations.",
      evidenceId: sourceLabels["api-docs"].id,
    }],
  },
  {
    id: "ikas-storefront-engineering",
    draftExpected: true,
    suitableChannels: [],
    support: [{
      text: "ikas publishes early-access documentation for building storefront themes.",
      evidenceId: sourceLabels["theme-docs"].id,
    }],
  },
  {
    id: "ikas-unsupported-hiring-control",
    draftExpected: false,
    suitableChannels: [],
    support: [],
  },
];
