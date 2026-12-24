/**
 * What Karera learns about jobs and preferences. The preference service keeps
 * the same list in karera_preference/vocabulary.json; a test compares them.
 */
export const vocabulary = {
  work_mode: {
    label: "Work mode",
    values: { remote: "Remote", hybrid: "Hybrid", on_site: "On site" },
  },
  task_family: {
    label: "Type of work",
    values: {
      data_engineering: "Data engineering",
      applied_ml: "Machine learning and data science",
      backend: "Backend and general software",
      frontend: "Frontend",
      mobile: "Mobile",
      infrastructure: "Infrastructure and reliability",
      security: "Security",
      analytics: "Data analysis",
      research: "Research",
      product: "Product and project management",
      design: "Design",
      solutions: "Solutions and technical support",
      business: "Business, sales and operations",
    },
  },
  seniority: {
    label: "Level",
    values: { intern: "Internship", entry: "Entry level", mid: "Mid level", senior: "Senior", lead: "Lead or manager" },
  },
  location_market: {
    label: "Job market",
    values: {
      turkiye: "Türkiye",
      europe: "Europe",
      north_america: "North America",
      asia_pacific: "Asia Pacific",
      other_region: "Other regions",
      global_remote: "Remote from anywhere",
    },
  },
  company_type: {
    label: "Type of organisation",
    values: {
      startup: "Startup",
      scaleup: "Growing company",
      enterprise: "Large company",
      public_research: "University or public research",
    },
  },
} as const;

export type Dimension = keyof typeof vocabulary;
export type DimensionValue<D extends Dimension = Dimension> = D extends Dimension ? keyof (typeof vocabulary)[D]["values"] & string : never;
export type JobFeatureValues = { [D in Dimension]: DimensionValue<D> | null };

export const dimensions = Object.keys(vocabulary) as Dimension[];

export function valuesOf<D extends Dimension>(dimension: D): [DimensionValue<D>, ...DimensionValue<D>[]] {
  return Object.keys(vocabulary[dimension].values) as [DimensionValue<D>, ...DimensionValue<D>[]];
}

export function isDimension(value: string): value is Dimension {
  return Object.hasOwn(vocabulary, value);
}

export function isValueOf(dimension: Dimension, value: unknown): value is DimensionValue {
  return typeof value === "string" && Object.hasOwn(vocabulary[dimension].values, value);
}

export function valueLabel(dimension: Dimension, value: string): string {
  const labels: Record<string, string> = vocabulary[dimension].values;
  return Object.hasOwn(labels, value) ? labels[value]! : value;
}

const languages: Record<string, string> = { en: "English", tr: "Turkish", de: "German", fr: "French", es: "Spanish", it: "Italian", nl: "Dutch", pt: "Portuguese", pl: "Polish", ja: "Japanese", ko: "Korean", zh: "Chinese" };
export const languageLabel = (code: string) => Object.hasOwn(languages, code) ? languages[code]! : code.toUpperCase();
