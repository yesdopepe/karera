import { expect, it } from "vitest";
import { contactSuggestions } from "./cv-contact";

it("recognizes explicit header contacts and filters relationship targets", () => {
  expect(contactSuggestions("Test Person\nhello@example.invalid | +1 555 555 0160",
    ["https://www.linkedin.com/in/example", "https://example.invalid/a"])).toEqual({
      firstName: "Test", lastName: "Person", email: "hello@example.invalid",
      phone: "+1 555 555 0160", linkedinUrl: "https://www.linkedin.com/in/example",
    });
});

it("omits competing identities, ambiguous profiles and unsafe URLs", () => {
  expect(contactSuggestions("Test Person\na@example.invalid b@example.invalid",
    ["https://linkedin.com/in/first", "https://linkedin.com/in/second"])).toEqual({});
  expect(contactSuggestions("Software Engineer\nhello@example.invalid",
    ["https://linkedin.com.example.invalid/in/name"])).toEqual({ email: "hello@example.invalid" });
});
