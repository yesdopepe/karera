"""Fixture-only browser regression for the mobile conversation → review handoff."""
import os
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

COMMAND = "Prepare application for Greenhouse job 6543219874"
VISIBLE_QUESTION = "Will you now or in the future require sponsorship for a visa to remain in your current location?"
SYNTHETIC_ANSWER = "Synthetic framework " + uuid4().hex[:8]
NEXT_QUESTION = "Have you previously worked at or consulted for GitLab?"
REVIEW_TITLE = "Greenhouse applicant confirmation fixture"


def assert_in_viewport(locator, viewport_height):
    box = locator.bounding_box()
    assert box and box["y"] >= 56 and box["y"] + box["height"] <= viewport_height, box


def run(browser, palette):
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, reduced_motion="reduce",
                              color_scheme=palette, ignore_https_errors=True, service_workers="block")
    requests, external, page_errors = [], [], []

    def guard(route):
        url = urlsplit(route.request.url)
        if (url.scheme, url.netloc) != (parsed.scheme, parsed.netloc):
            external.append(route.request.url)
            route.abort()
            return
        requests.append((route.request.method, url.path, route.request.post_data))
        route.continue_()

    ctx.route("**/*", guard)
    synthetic_address = f"handoff-{uuid4().hex}@example.invalid"
    response = ctx.request.post(ORIGIN + "/api/auth/sign-up/email", headers={"Origin": ORIGIN},
                                data={"email": synthetic_address, "password": uuid4().hex, "name": "Fixture Applicant"},
                                max_redirects=0)
    assert response.ok, f"Synthetic sign-up failed ({response.status}); use a fresh disposable fixture."
    page = ctx.new_page()
    page.on("pageerror", lambda err: page_errors.append(str(err)))
    page.goto(ORIGIN + "/account/assistant")
    messages = page.get_by_role("log", name="Conversation messages")
    composer = page.get_by_role("textbox", name="Your message")
    composer.fill(COMMAND)
    page.get_by_role("button", name="Send message").click()
    handoff = messages.get_by_role("link", name="Review the Greenhouse application")
    expect(handoff).to_be_visible()
    expect(messages.get_by_text(VISIBLE_QUESTION, exact=False)).to_have_count(0)
    expect(messages.get_by_text("Nothing was submitted.", exact=False)).to_be_visible()

    # Preserve an unrelated, unsent composer draft across the real handoff.
    composer.fill("Unsent fixture note")
    handoff.click()
    review = page.locator("#career-review")
    guide = review.locator("#greenhouse-required-guidance")
    expect(review.get_by_role("heading", name=REVIEW_TITLE)).to_be_visible()
    question = guide.get_by_role("group", name=VISIBLE_QUESTION)
    confirm = guide.get_by_role("button", name="Confirm answer")
    expect(confirm).to_be_disabled()
    expect(question.get_by_role("radio", name="Yes")).not_to_be_checked()
    expect(question.get_by_role("radio", name="No")).not_to_be_checked()
    assert_in_viewport(review.get_by_role("heading", name=REVIEW_TITLE), 844)
    assert_in_viewport(question.get_by_text(VISIBLE_QUESTION, exact=True), 844)
    assert_in_viewport(confirm, 844)
    expect(composer).not_to_be_visible()
    assert page.evaluate("window.scrollY === 0 && document.documentElement.scrollWidth === innerWidth")
    expect(review).to_have_css("animation-duration", "0s")

    mutations_before = [row for row in requests if row[0] not in {"GET", "HEAD"}]
    storage_before = page.evaluate("JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)])")
    question.get_by_role("radio", name="No").check()
    confirm.click()
    guide.get_by_role("textbox", name="Your answer").fill(SYNTHETIC_ANSWER)
    confirm.click()
    expect(guide.get_by_text(SYNTHETIC_ANSWER, exact=True)).to_be_visible()
    expect(guide.get_by_role("group", name=NEXT_QUESTION)).to_be_focused()
    guide.get_by_role("button", name="Skip for now").click()
    expect(review.get_by_text("2 confirmed by you for this review", exact=False)).to_be_visible()

    # A skip doesn't count, and neither confirmed answer becomes a chat turn or a write.
    expect(messages.get_by_text(SYNTHETIC_ANSWER, exact=False)).to_have_count(0)
    assert storage_before == page.evaluate("JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)])")
    page.get_by_role("link", name="Back to conversation").click()
    expect(composer).to_be_visible()
    expect(composer).to_have_value("Unsent fixture note")
    handoff.click()
    expect(guide.get_by_role("group", name=VISIBLE_QUESTION)).to_be_visible()
    expect(review.get_by_text("0 confirmed by you for this review", exact=False)).to_be_visible()
    expect(guide.get_by_text(SYNTHETIC_ANSWER, exact=False)).to_have_count(0)
    assert [row for row in requests if row[0] not in {"GET", "HEAD"}] == mutations_before
    assert all(SYNTHETIC_ANSWER not in (body or "") for _, _, body in requests)
    assert not external and not page_errors, (external, page_errors)
    ctx.close()
    print(f"{palette} 390x844: handoff, first fold, local-only confirmation, skip and reset verified")


with sync_playwright() as p:
    executable = os.environ.get("KARERA_UI_CHROMIUM")
    browser = p.chromium.launch(**({"executable_path": executable} if executable else {}))
    try:
        for palette in ("light", "dark"):
            run(browser, palette)
    finally:
        browser.close()
