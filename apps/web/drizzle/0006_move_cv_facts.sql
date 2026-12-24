-- Data only. The role, skills line and project from a CV lived in candidate_profiles.profile_data and were
-- copied to portfolio_records when a fact list was read. From here on each fact is its own approved record.
-- Copies keep their id, because drafts point at it.
UPDATE "portfolio_records" r SET "user_approved" = false, "updated_at" = now()
FROM "candidate_profiles" p
WHERE r."candidate_profile_id" = p."id" AND r."user_approved" AND r."kind" IN ('cv_role', 'cv_skills', 'cv_project')
  AND r."description" IS DISTINCT FROM p."profile_data" -> 'kareraApplicationCvFactsV1' -> 'facts' ->> substr(r."kind", 4);--> statement-breakpoint
INSERT INTO "portfolio_records" ("candidate_profile_id", "kind", "title", "description", "user_approved")
SELECT p."id", f."kind", f."title", btrim(f."value"), true
FROM "candidate_profiles" p CROSS JOIN LATERAL (VALUES
  ('cv_role', 'Role or title', p."profile_data" -> 'kareraApplicationCvFactsV1' -> 'facts' ->> 'role'),
  ('cv_skills', 'Skills', p."profile_data" -> 'kareraApplicationCvFactsV1' -> 'facts' ->> 'skills'),
  ('cv_project', 'Project contribution', p."profile_data" -> 'kareraApplicationCvFactsV1' -> 'facts' ->> 'project')
) AS f("kind", "title", "value")
WHERE btrim(f."value") <> '' AND NOT EXISTS (
  SELECT 1 FROM "portfolio_records" r WHERE r."candidate_profile_id" = p."id" AND r."user_approved" AND r."kind" = f."kind"
);--> statement-breakpoint
UPDATE "portfolio_records" SET
  "evidence_data" = CASE WHEN "kind" = 'cv_role' THEN jsonb_build_object('source', 'cv', 'currentRole', "description") ELSE '{"source": "cv"}'::jsonb END,
  "kind" = CASE "kind" WHEN 'cv_role' THEN 'experience' WHEN 'cv_skills' THEN 'skill' ELSE 'project' END
WHERE "kind" IN ('cv_role', 'cv_skills', 'cv_project');--> statement-breakpoint
UPDATE "candidate_profiles" SET "profile_data" = "profile_data" - 'kareraApplicationCvFactsV1'
WHERE "profile_data" ? 'kareraApplicationCvFactsV1';
