export function reviewCountLabel(count: number, noun: "option" | "requirement") {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
