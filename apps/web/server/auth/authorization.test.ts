import { describe, expect, it } from "vitest";

import { assertOwnsUserId, AuthorizationError } from "./authorization";

describe("authorization ownership helper", () => {
  it("allows matching authenticated ownership", () => {
    expect(() => assertOwnsUserId("user-1", "user-1")).not.toThrow();
  });

  it("rejects cross-user ownership", () => {
    expect(() => assertOwnsUserId("user-1", "user-2")).toThrow(AuthorizationError);
  });
});
