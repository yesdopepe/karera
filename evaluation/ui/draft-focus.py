"""Run with KARERA_UI_DISPOSABLE=1 bash evaluation/ui/onboarding-local.sh draft-focus."""
import os
import re
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

origin = os.environ.get("KARERA_UI_FIXTURE_ORIGIN", "")
token = os.environ.get("KARERA_UI_FIXTURE_TOKEN", "")
if (os.environ.get("KARERA_UI_DISPOSABLE") != "1"
        or not re.fullmatch(r"https://127\.0\.0\.1:[0-9]{1,5}", origin)
        or not re.fullmatch(r"[0-9a-f]{64}", token)):
    raise SystemExit("Run with the disposable HTTPS loopback fixture.")


def run(browser, width, height, palette):
    ctx = browser.new_context(viewport={"width": width, "height": height}, color_scheme=palette,
                              ignore_https_errors=True, reduced_motion="reduce", service_workers="block")
    errors = []
    ready = ctx.request.get(origin + "/api/ready", max_redirects=0)
    assert ready.ok and ready.headers.get("x-karera-ui-fixture") == token

    def guard(route):
        if not route.request.url.startswith(origin + "/"):
            errors.append("Off-fixture request")
            route.abort()
        else:
            route.continue_()

    ctx.route("**/*", guard)

    def post(path, data):
        response = ctx.request.post(origin + path, data=data, headers={"Origin": origin}, max_redirects=0)
        assert response.ok, (path, response.status)
        return response.json()

    post("/api/auth/sign-up/email", {"name": "Fixture Applicant", "password": uuid4().hex,
                                    "email": f"{uuid4().hex}@example.invalid"})
    topic = {"claim": "documented-api", "tone": "concise"}
    source = post("/api/trpc/outreach.research", topic)["result"]["data"]
    saved = post("/api/trpc/outreach.createFromResearch",
                 dict(topic, snapshotId=source["evidence"]["snapshotId"]))["result"]["data"]
    first, second = ctx.new_page(), ctx.new_page()
    for tab in (first, second):
        tab.on("pageerror", lambda exc: errors.append(str(exc)))
        tab.goto(origin + "/account/assistant?review=outreach&inline=1&draft=" + saved["workflowId"])
        expect(tab.get_by_text("Version 1 · Awaiting your approval", exact=True)).to_be_visible()

    def check_result(tab, text, phase):
        result = tab.get_by_text(text, exact=True)
        expect(result).to_be_focused()
        expect(result).to_be_in_viewport(ratio=0.99)
        assert result.evaluate("""node => {
          const box = node.getBoundingClientRect();
          return node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
        }"""), "Result is covered"
        if directory := os.environ.get("KARERA_UI_EVIDENCE_DIR"):
            Path(directory).mkdir(exist_ok=True, parents=True)
            tab.screenshot(path=Path(directory) / f"{width}-{palette}-{phase}.png")

    second.get_by_role("button", name="Edit draft").press("Enter")
    second.get_by_label("Wording").select_option("warm")
    second.get_by_role("button", name="Save new version").press("Enter")
    check_result(second, "Version 2 · Awaiting your approval", "edited")
    second.close()
    first.bring_to_front()
    cancel = first.get_by_role("button", name="Cancel draft")
    cancel.press("Enter")
    check_result(first, "This draft version changed. Reload before continuing.", "stale")
    first.get_by_text("Draft options", exact=True).press("Enter")
    reload_draft = first.get_by_role("button", name="Reload draft")
    reload_draft.press("Enter")
    check_result(first, "Version 2 · Awaiting your approval", "reloaded")

    # Don't steal focus back when the user starts another task during a reload.
    held = []
    first.route(origin + "/api/trpc/outreach.get?*", lambda route: held.append(route), times=1)
    reload_draft.press("Enter")
    expect(first.get_by_text("Working…", exact=True)).to_be_visible()
    composer = first.get_by_role("textbox", name="Your message")
    composer.fill("Keep this unsent")
    assert len(held) == 1
    held[0].continue_()
    expect(reload_draft).to_be_enabled()
    expect(composer).to_be_focused()

    cancel.press("Enter")
    check_result(first, "Version 3 · Cancelled", "cancelled")
    expect(composer).to_have_value("Keep this unsent")
    assert not errors, errors
    ctx.close()
    print(f"{width}x{height} {palette}: edit, stale warning, reload, retained focus and cancellation passed")


with sync_playwright() as p:
    executable = os.environ.get("KARERA_UI_CHROMIUM")
    browser = p.chromium.launch(**({"executable_path": executable} if executable else {}))
    try:
        for size in ((390, 844), (1440, 900)):
            for theme in ("light", "dark"):
                run(browser, *size, theme)
    finally:
        browser.close()
