export type ButtonVariant = "primary" | "secondary" | "quiet" | "danger";

/** Kit names for the shadcn/ui variants. Kept out of button.tsx so server components can use it. */
export const buttonStyles = {
  primary: { variant: "default", size: "default" },
  secondary: { variant: "outline", size: "default" },
  quiet: { variant: "link", size: "compact" },
  danger: { variant: "destructive", size: "default" },
} as const;
