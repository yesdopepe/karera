"""Fixture-only keyboard focus regression for delayed Assistant replies."""
import os
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

ORIGIN = os.environ.get("KARERA_UI_FIXTURE_ORIGIN", "")
parsed = urlsplit(ORIGIN)
if (os.environ.get("KARERA_UI_DISPOSABLE") != "1" or parsed.scheme != "https"
        or parsed.hostname not in {"localhost", "127.0.0.1", "::1"}
        or parsed.port is None or parsed.username is not None
        or parsed.path or parsed.query or parsed.fragment):
    raise SystemExit("Pass an exact HTTPS loopback origin and use a disposable fixture.")

SCREENSHOTS = os.environ.get("KARERA_UI_EVIDENCE_DIR")
BASELINE = os.environ.get("KARERA_UI_BASELINE") == "1"


def run(browser, width, height):
    external, errors, held = [], [], []
    context = browser.new_context(
        viewport={"width": width, "height": height}, color_scheme="light",
        reduced_motion="reduce", ignore_https_errors=True, service_workers="block",
    )

    def guard(route):
        url = urlsplit(route.request.url)
        if (url.scheme, url.netloc) != (parsed.scheme, parsed.netloc):
            external.append(route.request.url)
            route.abort()
        elif url.path == "/api/assistant" and route.request.method == "POST":
            held.append(route)
        else:
            route.continue_()

    def capture(page, phase):
        if SCREENSHOTS:
            evidence = Path(SCREENSHOTS)
            evidence.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=evidence / f"pending-chat-{width}-{phase}.png")

    context.route("**/*", guard)
    response = context.request.post(
        ORIGIN + "/api/auth/sign-up/email", headers={"Origin": ORIGIN}, max_redirects=0,
        data={"email": f"focus-{uuid4().hex}@example.invalid",
              "password": uuid4().hex, "name": "Fixture Applicant"},
    )
    assert response.ok, f"Synthetic signup failed ({response.status})."
    page = context.new_page()
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.goto(ORIGIN + "/account/assistant")
    composer = page.get_by_role("textbox", name="Your message")
    send = page.get_by_role("button", name="Send message")
    log = page.get_by_role("log", name="Conversation messages")
    theme = page.get_by_role("switch", name="Dark theme")

    def begin(prompt):
        composer.fill(prompt)
        send.press("Enter")
        expect(log.get_by_text("Karera is preparing a reply…")).to_be_visible()
        assert len(held) == 1, "Expected a single held Assistant request."

    def release():
        held.pop().continue_()
        expect(log.get_by_text("Karera is preparing a reply…")).to_have_count(0)
        expect(composer).to_have_value("")

    begin("How do I prepare for a technical interview?")
    theme.focus()
    expect(theme).to_be_focused()
    capture(page, "while-answer-pending")
    release()
    expect(composer if BASELINE else theme).to_be_focused()
    capture(page, "after-answer")

    if not BASELINE:
        # A user who sends and does not move on still gets the composer back.
        begin("Prepare application for Greenhouse job 6543219874")
        release()
        expect(composer).to_be_focused()

        # Same flow with an actual private form control alongside the chat.
        log.get_by_role("link", name="Review the Greenhouse application").press("Enter")
        card = page.get_by_role("region", name="Greenhouse applicant confirmation fixture")
        radio = card.get_by_role("radio", name="No", exact=True)
        expect(radio).to_be_visible()
        begin("How do I apply for a job?")
        radio.press("Space")
        expect(radio).to_be_checked()
        release()
        expect(radio).to_be_focused()
        expect(radio).to_be_checked()
        capture(page, "review-retained-focus")

    assert not external and not errors, (external, errors)
    context.close()
    print(f"{width}×{height}: focus after delayed reply {'reproduced' if BASELINE else 'verified'}")


with sync_playwright() as p:
    executable = os.environ.get("KARERA_UI_CHROMIUM")
    browser = p.chromium.launch(**({"executable_path": executable} if executable else {}))
    try:
        for viewport in ((390, 844), (1440, 900)):
            run(browser, *viewport)
    finally:
        browser.close()
