import { drizzle } from "drizzle-orm/node-postgres";
import { describe, expect, it } from "vitest";

import * as schema from "../../db/schema";
import { applicationContactKey, applicationCvKey } from "../../../app/account/application-preview/profile/private-keys";
import { publicCandidateProfile, upsertCandidateProfile } from "./profile-persistence";

const db = drizzle.mock({ schema });

describe("candidate profile upsert", () => {
  it("builds one insert with a user-unique conflict update", () => {
    const query = upsertCandidateProfile(db, "synthetic-user", { headline: "Engineer" }).toSQL();
    expect(query.sql).toMatch(/^insert into "candidate_profiles" /i);
    expect(query.sql).toContain('on conflict ("user_id") do update');
    expect(query.sql).toContain('returning');
    expect(query.params).toContain("synthetic-user");
  });

  it("clears explicit nulls but preserves omitted fields on update", () => {
    const query = upsertCandidateProfile(db, "synthetic-user", { headline: null }).toSQL();
    const update = query.sql.split(" do update set ")[1]?.split(" returning ")[0];
    expect(update).toContain('"updated_at"');
    expect(update).toContain('"headline"');
    expect(update).not.toContain('"summary"');
    expect(update).not.toContain('"location"');
    expect(update).not.toContain('"profile_data"');
    const headlineParam = update?.match(/"headline" = \$(\d+)/)?.[1];
    expect(headlineParam).toBeDefined();
    expect(query.params[Number(headlineParam) - 1]).toBeNull();
  });

  it("replaces ordinary profile data without touching the approved contact namespace", () => {
    const query = upsertCandidateProfile(db, "synthetic-user", {
      profileData: { note: "synthetic", [applicationContactKey]: { unauthorized: true }, [applicationCvKey]: { unauthorized: true } },
    }).toSQL();
    expect(query.sql).toContain('jsonb_build_object');
    expect(query.params.filter((value) => value === applicationContactKey)).toHaveLength(3);
    expect(query.params.filter((value) => value === applicationCvKey)).toHaveLength(3);
    const jsonParams = query.params.filter((value) => typeof value === "string" && value.startsWith("{"));
    expect(jsonParams.some((value) => value === '{"note":"synthetic"}')).toBe(true);
    expect(jsonParams.every((value) => !(value as string).includes("unauthorized"))).toBe(true);
  });

  it("never serializes approved application contacts through the generic profile helper", () => {
    expect(publicCandidateProfile({
      id: "synthetic", profileData: { unrelated: true, [applicationContactKey]: { email: "synthetic@example.com" }, [applicationCvKey]: { project: "synthetic project" } },
    })).toEqual({ id: "synthetic", profileData: { unrelated: true } });
  });

});
