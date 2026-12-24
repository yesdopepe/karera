import runpy
import unittest
from pathlib import Path

check = runpy.run_path(str(Path(__file__).with_name("secret-hygiene.py")))["check_file"]


class HygieneTest(unittest.TestCase):
    def test_private_files_and_templates(self):
        self.assertEqual(list(check("apps/web/.env.preview", "")), [(0, "private-config-file")])
        self.assertEqual(list(check(".env.example", "GMAIL_REFRESH_TOKEN=\n")), [])
        self.assertEqual(
            list(check(".env.example", "GMAIL_REFRESH_TOKEN=" + "synthetic-test-marker")),
            [(1, "literal-service-secret")],
        )

    def test_every_key_karera_uses(self):
        for name in ("KARERA_HUNTER_API_KEY", "KARERA_STACK_DB_PASSWORD", "KARERA_STACK_AUTH_SECRET", "KARERA_ASSISTANT_TOGETHER_API_KEY"):
            self.assertEqual(list(check(".env.example", name + "=" + "synthetic-test-marker")), [(1, "literal-service-secret")], name)
            self.assertEqual(list(check("infra/docker-compose.stack.yml", f"  {name}: ${{{name}:-}}")), [], name)

    def test_managed_connection(self):
        fixture = "postgresql://" + "fixture:synthetic-test-marker" + "@db.unit-test.supabase.co/karera"
        self.assertEqual(list(check("README.md", fixture)), [(1, "managed-postgres-password")])
        self.assertEqual(list(check("README.md", "postgresql://fixture@db.unit-test.supabase.co/karera")), [])

    def test_provider_pattern(self):
        self.assertEqual(list(check("notes.txt", "gh" + "p_" + "Z" * 36)), [(1, "git-provider-token")])
        self.assertEqual(list(check("notes.txt", "-----BEGIN " + "PRIVATE KEY-----")), [(1, "private-key")])

    def test_runtime_lookup_not_literal(self):
        self.assertEqual(list(check("apps/web/script.mjs", "BETTER_AUTH_SECRET: createHash('sha256'),")), [])
        self.assertEqual(list(check("workflow.yml", "GMAIL_REFRESH_TOKEN: " + "${{ secrets.GMAIL_REFRESH_TOKEN }}")), [])

    def test_together_key_restricted_to_explicit_test_fixture(self):
        value = 'KARERA_ASSISTANT_TOGETHER_API_KEY: "karera-http-fixture-key",'
        self.assertEqual(list(check("apps/web/scripts/http-flow.mjs", value)), [])
        self.assertEqual(list(check("apps/web/script.mjs", value)), [(1, "literal-service-secret")])


if __name__ == "__main__":
    unittest.main()
