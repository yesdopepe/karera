import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { activityWords, leftEvents } from "./activity-words";

const root = join(__dirname, "../..");
function sources(folder: string): string[] {
  return readdirSync(join(root, folder), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !/test/.test(join(entry.parentPath, entry.name).slice(root.length)))
    .map((entry) => readFileSync(join(entry.parentPath, entry.name), "utf8"));
}

/** Every event name written in the source. "outreach." is added by the campaign helper. */
function recordedEvents() {
  const found = new Set<string>();
  for (const text of [...sources("server"), ...sources("app"), ...sources("worker")]) {
    for (const [, name] of text.matchAll(/eventType: "([a-z_.]+)"/g)) found.add(name!);
    for (const [, name] of text.matchAll(/audit\(\w+, \{[^}]*?\}, "([a-z_]+\.[a-z_]+)"/g)) found.add(name!);
    for (const [, name] of text.matchAll(/type: "((?:message|campaign|gmail|recipient)\.[a-z_]+)"/g)) found.add("outreach." + name!);
    for (const [, name] of text.matchAll(/\blog\("(message\.[a-z_]+)"/g)) found.add("outreach." + name!);
  }
  // Built from a status at run time.
  for (const status of ["approved", "rejected"]) found.add("approval." + status);
  for (const status of ["completed", "cancelled", "failed", "paused"]) found.add("outreach.campaign." + status);
  for (const kind of ["reply", "bounce", "opt_out"]) found.add("outreach.message." + kind);
  // The two prefixes that such names are built from.
  for (const prefix of ["approval.", "outreach."]) found.delete(prefix);
  return [...found].sort();
}

describe("activity in words", () => {
  it("has a sentence for every event the product records, and no leftovers", () => {
    const events = recordedEvents();
    expect(events.length).toBeGreaterThan(20);
    expect(events.filter((name) => !activityWords[name])).toEqual([]);
    expect(Object.keys(activityWords).filter((name) => !events.includes(name))).toEqual([]);
  });

  it("says a form was not filled in when Karera could not read it", () => {
    const facts = { outcome: "failure", reason: "unknown_form", count: null, company: "Example", role: "Engineer", person: null, address: null, subject: null, campaign: null };
    expect(activityWords["application.prepared"]!.say(facts)).toMatchObject({ text: "Could not fill in the form for Engineer at Example", detail: expect.stringContaining("could not read") as string });
  });

  it("never claims that something certainly left when nobody confirmed it", () => {
    const facts = { reason: null, count: null, company: "Example", role: "Engineer", person: "Deniz", address: null, subject: null, campaign: null };
    for (const [type, { say }] of Object.entries(activityWords)) for (const outcome of ["success", "failure", "unknown"]) {
      const said = say({ ...facts, outcome });
      const listed = leftEvents.some((event) => event.type === type && (!event.outcome || event.outcome === outcome));
      expect([type, outcome, (said.left ?? "no") !== "no"]).toEqual([type, outcome, listed]);
      if (outcome === "unknown" && type !== "outreach.message.sent") expect(said.left).not.toBe("yes");
      expect(said.text).not.toMatch(/undefined|null|workflow|payload|hash|dry.?run/i);
    }
  });
});
