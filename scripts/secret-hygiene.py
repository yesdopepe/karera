"""Conservative, value-redacting preflight for tracked Karera source files."""
import re
import subprocess
import sys
from pathlib import Path, PurePosixPath

PRIVATE_FILE = re.compile(r"^(?:\.env(?:\..*)?|id_(?:rsa|ecdsa|ed25519)|.*\.(?:key|p12|pfx))$", re.I)
PROVIDER_CREDENTIALS = (
    ("private-key", re.compile(r"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----")),
    ("git-provider-token", re.compile(r"\b(?:gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b")),
    ("model-provider-token", re.compile(r"\bsk-(?:proj-|or-v1-)[A-Za-z0-9_-]{24,}\b")),
    ("google-credential", re.compile(r"\b(?:GOCSPX-[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{35}|ya29\.[A-Za-z0-9_-]{30,})\b")),
)
MANAGED_PG = re.compile(
    r"\bpostgres(?:ql)?://[^\s:/@]+:[^\s/@]+@"
    r"(?=[^\s/]+\.(?:supabase\.(?:com|co)|neon\.tech)(?::|/|\s|$))",
    re.I,
)
ENV_SECRET = re.compile(
    r"""^\s*(?:export\s+)?(BETTER_AUTH_SECRET|GOOGLE_CLIENT_SECRET|GMAIL_CLIENT_SECRET|"""
    r"""GMAIL_REFRESH_TOKEN|KARERA_ASSISTANT_(?:OPENAI|ENDPOINT|TOGETHER)_API_KEY)\s*[:=]\s*(["']?)([^\s"'#,]+)"""
)
LITERALS = {
    ("scripts/check-gmail-grant.test.mjs", "GMAIL_CLIENT_SECRET", "synthetic-secret"),
    ("scripts/check-gmail-grant.test.mjs", "GMAIL_REFRESH_TOKEN", "synthetic-refresh-token"),
    (".github/workflows/ci.yml", "BETTER_AUTH_SECRET", "ci-only-karera-auth-secret-0123456789abcdef"),
    ("apps/web/server/assistant/openai-intent.test.ts", "KARERA_ASSISTANT_OPENAI_API_KEY", "test-only-placeholder-key"),
    ("apps/web/server/assistant/openai-intent.test.ts", "KARERA_ASSISTANT_ENDPOINT_API_KEY", "openrouter-fixture-key"),
    ("apps/web/server/assistant/preview-provider.test.ts", "KARERA_ASSISTANT_OPENAI_API_KEY", "fake-key-for-tests-only"),
    ("apps/web/scripts/http-flow.mjs", "KARERA_ASSISTANT_TOGETHER_API_KEY", "karera-http-fixture-key"),
}


def check_file(path, content):
    name = PurePosixPath(path).name
    if PRIVATE_FILE.fullmatch(name) and not (
        (name == ".env.example") or (name.startswith(".env.") and name.endswith(".example"))
    ):
        yield 0, "private-config-file"
    for number, line in enumerate(content.splitlines(), 1):
        for rule, pattern in PROVIDER_CREDENTIALS:
            if pattern.search(line):
                yield number, rule
        if MANAGED_PG.search(line):
            yield number, "managed-postgres-password"
        match = ENV_SECRET.match(line)
        if match:
            key, quote, value = match.groups()
            config = name.startswith(".env") or name.endswith((".yml", ".yaml")) or "=" in match[0]
            reference = value.startswith(("${{", "$(", "${"))
            if (quote or config) and not reference and (path, key, value) not in LITERALS:
                yield number, "literal-service-secret"


def main():
    root = Path(subprocess.check_output(["git", "rev-parse", "--show-toplevel"], text=True).strip())
    files = subprocess.check_output(["git", "-C", str(root), "ls-files", "-z"]).decode().split("\0")
    findings = 0
    for original in filter(None, files):
        file = root / original
        if file.is_symlink() or not file.is_file():
            continue
        raw = file.read_bytes()
        try:
            content = "" if b"\0" in raw else raw.decode()
        except UnicodeDecodeError:
            content = ""
        for number, rule in check_file(original, content):
            print(f"{original}:{number}: {rule}", file=sys.stderr)
            findings += 1
    if findings:
        print(f"{findings} potential repository-secret finding(s); values withheld.", file=sys.stderr)
        return 1
    print("Tracked-source secret preflight passed (known patterns only).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
