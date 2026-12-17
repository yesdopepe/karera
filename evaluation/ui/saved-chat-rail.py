"""Verify the truthful single saved conversation in the workspace rail."""
import os
from pathlib import Path
import json
from urllib.parse import urlsplit
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

ORIGIN = os.environ.get("KARERA_UI_FIXTURE_ORIGIN", "")
parsed = urlsplit(ORIGIN)
if (os.environ.get("KARERA_UI_DISPOSABLE") != "1" or parsed.scheme != "https"
        or parsed.hostname not in {"localhost", "127.0.0.1", "::1"}
        or parsed.port is None or parsed.netloc.startswith("@") or parsed.username is not None
        or parsed.path or parsed.query or parsed.fragment):
    raise SystemExit("Pass an exact HTTPS loopback origin and explicitly enable the disposable UI fixture.")

SCREENSHOTS = os.environ.get("KARERA_UI_EVIDENCE_DIR")


def capture(page, width, palette, state):
    if SCREENSHOTS:
        evidence = Path(SCREENSHOTS)
        evidence.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=evidence / f"{state}-{width}-{palette}.png")


def signup(browser, palette, width, height):
    ctx = browser.new_context(viewport={"width": width, "height": height}, color_scheme=palette,
                              reduced_motion="reduce", ignore_https_errors=True, service_workers="block")
    signup = ctx.request.post(ORIGIN + "/api/auth/sign-up/email", headers={"Origin": ORIGIN},
                              data={"email": f"saved-rail-{uuid4().hex}@example.invalid",
                                    "password": uuid4().hex, "name": "Fixture Applicant"},
                              max_redirects=0)
    assert signup.ok, f"Synthetic sign-up failed ({signup.status})."
    return ctx


def run(browser, palette, width, height):
    ctx = signup(browser, palette, width, height)
    external, errors, saved_api = [], [], []

    def guard(route):
        url = urlsplit(route.request.url)
        if (url.scheme, url.netloc) != (parsed.scheme, parsed.netloc):
            external.append(url.hostname)
            route.abort()
            return
        if url.path == "/api/assistant/conversation":
            saved_api.append((route.request.method, route.request.post_data))
        route.continue_()

    ctx.route("**/*", guard)
    page = ctx.new_page()
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.goto(ORIGIN + "/account/assistant")
    mobile = width <= 760
    rail = page.get_by_role("region", name="Your chats")
    toggle = page.get_by_role("button", name="Open workspace navigation")
    close = page.get_by_role("button", name="Close workspace navigation")
    composer = page.get_by_role("textbox", name="Your message")
    resume = rail.get_by_role("button", name="Resume saved chat")
    saved = page.locator("details").filter(has=page.get_by_text("Saved chat", exact=True))
    thread = page.get_by_role("log", name="Conversation messages")

    def open_rail():
        if mobile:
            toggle.press("Enter")
            expect(close).to_be_focused()

    def close_rail():
        if mobile:
            close.press("Escape")
            expect(toggle).to_be_focused()

    open_rail()
    expect(rail.get_by_text("No saved chat yet")).to_be_visible()
    expect(resume).to_have_count(0)
    assert saved_api == []
    capture(page, width, palette, "empty-account")
    close_rail()

    find_jobs = thread.get_by_role("button", name="Find jobs", exact=True)
    setup_link = thread.get_by_role("link", name="Set up application facts")
    start_over = page.get_by_role("button", name="Start over", exact=True)
    expect(find_jobs).to_have_count(1)
    expect(setup_link).to_have_attribute("href", "/account/assistant?review=profile#career-review")
    expect(start_over).to_have_count(0)
    expect(saved).to_have_count(0)
    expect(composer).to_be_editable()
    capture(page, width, palette, "empty-chat")
    setup_link.press("Enter")
    expect(page.locator("#career-review").get_by_role("heading", name="Choose what Karera can reuse")).to_be_visible()
    page.get_by_role("link", name="Back to conversation").press("Enter")
    expect(find_jobs).to_be_visible()
    find_jobs.press("Enter")
    expect(thread.get_by_text("Find job leads", exact=True)).to_be_visible()
    expect(start_over).to_be_enabled()
    expect(composer).to_be_focused()
    start_over.press("Enter")
    expect(find_jobs).to_be_enabled()
    expect(start_over).to_have_count(0)
    expect(saved).to_have_count(0)
    expect(composer).to_be_focused()
    assert saved_api == []

    sent = "Show me the workflow. Fixture " + uuid4().hex
    draft = "Unsent fixture " + uuid4().hex
    composer.fill(sent)
    page.get_by_role("button", name="Send message").click()
    expect(thread.get_by_text(sent, exact=True)).to_be_visible()
    saved.get_by_text("Saved chat", exact=True).click()
    save = saved.get_by_role("button", name="Save chat to account")
    expect(save).to_be_enabled()
    composer.fill(draft)
    expect(save).to_be_disabled()
    assert saved_api == []
    composer.fill("")
    save.click()
    expect(saved.get_by_text("Saved to your account.", exact=False)).to_be_visible()
    assert [verb for verb, _ in saved_api] == ["PUT"]
    body = json.loads(saved_api[0][1])
    assert body["revision"] is None and body["exchanges"][0]["user"] == sent
    assert draft not in saved_api[0][1]
    if width == 390 and palette == "light":
        peer = signup(browser, palette, width, height)
        peer_page = peer.new_page()
        peer_page.goto(ORIGIN + "/account/assistant")
        peer_page.get_by_role("button", name="Open workspace navigation").click()
        expect(peer_page.get_by_role("region", name="Your chats").get_by_text("No saved chat yet")).to_be_visible()
        assert sent not in peer_page.content()
        peer.close()

    composer.fill(draft)
    open_rail()
    expect(resume).to_be_disabled()
    expect(rail.get_by_text("Resume when this tab is empty.")).to_be_visible()
    resume.focus()  # aria-disabled remains keyboard discoverable, but not activatable.
    resume.press("Enter")
    assert [verb for verb, _ in saved_api] == ["PUT"]
    close_rail()
    expect(composer).to_have_value(draft)

    # On reload only an account-specific existence bit is rendered. Staying on
    # a review panel first exercises the mobile transition back into chat.
    url = ORIGIN + "/account/assistant?review=application"
    response = ctx.request.get(url)
    assert response.ok and sent not in response.text() and draft not in response.text()
    page.goto(url)
    open_rail()
    expect(resume).to_be_enabled()
    assert [verb for verb, _ in saved_api] == ["PUT"]
    capture(page, width, palette, "saved-after-reload")
    resume.press("Enter")
    expect(thread.get_by_text(sent, exact=True)).to_be_visible()
    expect(composer).to_be_focused()
    expect(composer).to_have_value("")
    assert [verb for verb, _ in saved_api] == ["PUT", "GET"]
    capture(page, width, palette, "restored-transcript")

    saved.get_by_text("Saved chat", exact=True).click()
    saved.get_by_role("button", name="Delete saved copy", exact=True).click()
    saved.get_by_role("button", name="Confirm delete saved copy").click()
    expect(saved.get_by_text("Saved copy deleted.", exact=False)).to_be_visible()
    expect(thread.get_by_text(sent, exact=True)).to_be_visible()
    open_rail()
    expect(rail.get_by_text("No saved chat yet")).to_be_visible()
    assert [verb for verb, _ in saved_api] == ["PUT", "GET", "DELETE"]
    assert not external and not errors, (external, errors)
    ctx.close()
    print(f"{palette} {width}x{height}: truthful rail, no eager transcript read, draft protection, restore and delete verified")


with sync_playwright() as p:
    executable = os.environ.get("KARERA_UI_CHROMIUM")
    browser = p.chromium.launch(**({"executable_path": executable} if executable else {}))
    try:
        for viewport in ((390, 844), (1440, 900)):
            for palette in ("light", "dark"):
                run(browser, palette, *viewport)
    finally:
        browser.close()
