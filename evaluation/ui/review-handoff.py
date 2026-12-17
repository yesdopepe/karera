"""Fixture-only browser regression for the mobile conversation → review handoff."""
import os
from pathlib import Path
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

BASELINE = os.environ.get("KARERA_UI_BASELINE") == "1"
SCREENSHOTS = os.environ.get("KARERA_UI_EVIDENCE_DIR")
COMMAND = "Prepare application for Greenhouse job 6543219874"
VISIBLE_QUESTION = "Will you now or in the future require sponsorship for a visa to remain in your current location?"
SYNTHETIC_ANSWER = "Synthetic framework " + uuid4().hex[:8]
NEXT_QUESTION = "Have you previously worked at or consulted for GitLab?"
REVIEW_TITLE = "Greenhouse applicant confirmation fixture"


def assert_in_viewport(locator, viewport_height):
    box = locator.bounding_box()
    assert box and box["y"] >= 56 and box["y"] + box["height"] <= viewport_height, box


def capture(page, width, palette, state):
    if SCREENSHOTS:
        evidence = Path(SCREENSHOTS)
        evidence.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=evidence / f"{state}-{width}-{palette}.png")


def run(browser, palette, width, height):
    ctx = browser.new_context(viewport={"width": width, "height": height}, reduced_motion="reduce",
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
    handoffs = messages.get_by_role("link", name="Review the Greenhouse application")

    def send(value):
        composer.fill(value)
        page.get_by_role("button", name="Send message").click()

    send("Prepare application for Greenhouse job 6543219870")
    expect(handoffs).to_have_count(1)
    send("How do I prepare for a technical interview?")
    expect(messages.get_by_text("How do I prepare for a technical interview?", exact=True)).to_be_visible()
    expect(page.get_by_role("button", name="Start over")).to_be_enabled()
    send(COMMAND)
    expect(handoffs).to_have_count(2)
    expect(messages.get_by_text(VISIBLE_QUESTION, exact=False)).to_have_count(0)
    expect(messages.get_by_text("Nothing was submitted.", exact=False).last).to_be_visible()

    composer.fill("Unsent fixture note")
    handoffs.last.focus()
    handoffs.last.press("Enter")
    review = page.locator("#career-review")
    guide_full = review.locator("#greenhouse-required-guidance")
    card = page.get_by_role("region", name=REVIEW_TITLE)
    guide = guide_full if BASELINE else card
    initial_heading = (review if BASELINE else card).get_by_role("heading", name=REVIEW_TITLE)
    expect(initial_heading).to_be_visible()
    question = guide.get_by_role("group", name=VISIBLE_QUESTION)
    confirm = guide.get_by_role("button", name="Confirm answer")
    expect(confirm).to_be_disabled()
    expect(question.get_by_role("radio", name="Yes")).not_to_be_checked()
    expect(question.get_by_role("radio", name="No")).not_to_be_checked()
    assert_in_viewport(initial_heading, height)
    assert_in_viewport(question.get_by_text(VISIBLE_QUESTION, exact=True), height)
    assert_in_viewport(confirm, height)
    assert page.evaluate("window.scrollY === 0 && document.documentElement.scrollWidth === innerWidth")
    expect(review).to_have_css("animation-duration", "0s")
    capture(page, width, palette, "before" if BASELINE else "after")
    if BASELINE:
        ctx.close()
        print(f"baseline {palette} {width}x{height}: captured split/full review")
        return

    expect(initial_heading).to_be_focused()
    expect(review).not_to_be_visible()
    assert_in_viewport(composer, height)
    expect(composer).to_have_value("Unsent fixture note")
    assert_in_viewport(card.get_by_role("button", name="Full review"), height)
    expect(card.get_by_role("radio")).to_have_count(2)

    mutations_before = [row for row in requests if row[0] not in {"GET", "HEAD"}]
    storage_before = page.evaluate("JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)])")
    question.get_by_role("radio", name="No").focus()
    question.get_by_role("radio", name="No").press("Space")
    confirm.press("Enter")
    text_group = guide.get_by_role("group", name="What is your primary programming language and/or framework?")
    expect(text_group).to_be_focused()
    guide.get_by_role("textbox", name="Your answer").fill(SYNTHETIC_ANSWER)
    scoped_url = page.url
    pause_requests = len(requests)
    card.get_by_role("button", name="Pause review").press("Enter")
    expect(initial_heading).to_be_focused()
    expect(card.get_by_text("Review paused in this tab.", exact=False)).to_be_visible()
    expect(text_group).to_have_count(0)
    expect(card.locator("[data-application-draft-slot]")).to_have_count(0)
    expect(composer).to_have_value("Unsent fixture note")
    expect(composer).to_be_editable()
    capture(page, width, palette, "greenhouse-paused")
    card.get_by_role("button", name="Continue application").press("Enter")
    expect(text_group).to_be_visible()
    expect(card.locator("[data-application-draft-slot]")).to_have_count(1)
    expect(text_group.get_by_role("textbox")).to_have_value(SYNTHETIC_ANSWER)
    assert page.url == scoped_url
    assert not requests[pause_requests:], "Pause/resume is the same mounted review, with no network"
    confirm.press("Enter")
    expect(guide.get_by_role("group", name=NEXT_QUESTION)).to_be_focused()
    guide.get_by_role("button", name="Skip for now").press("Enter")
    expect(guide.get_by_text("No more guided questions")).to_be_focused()
    guide.get_by_text("2 confirmed · 1 skipped", exact=True).click()
    expect(guide.get_by_text(SYNTHETIC_ANSWER, exact=True)).to_be_visible()
    guide.get_by_role("button", name="Change answer").last.click()
    expect(text_group).to_be_focused()
    expect(text_group.get_by_role("textbox")).to_have_value(SYNTHETIC_ANSWER)
    confirm.press("Enter")
    expect(messages.get_by_text(SYNTHETIC_ANSWER, exact=False)).to_have_count(0)

    # Full view is the same session and navigation does not refetch the page.
    after_confirm_count = len(requests)
    card.get_by_role("button", name="Full review").click()
    expect(review).to_be_focused()
    expect(review.get_by_text("2 confirmed by you for this review", exact=False)).to_be_visible()
    expect(guide_full.get_by_text(SYNTHETIC_ANSWER, exact=True)).to_be_visible()
    expect(guide_full.get_by_text("work authorization", exact=False)).to_have_count(0)
    expect(review.get_by_role("heading", name="Explain your work authorization in detail.")).to_be_visible()
    capture(page, width, palette, "after-full")
    review.get_by_role("button", name="Back to question").click()
    expect(guide.get_by_text("2 confirmed · 1 skipped", exact=True)).to_be_visible()
    expect(composer).to_have_value("Unsent fixture note")
    assert not any(path.startswith("/account/assistant") for _, path, _ in requests[after_confirm_count:])
    assert storage_before == page.evaluate("JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)])")

    # Closing forgets answers but keeps conversation and its draft.
    card.get_by_role("link", name="Close review").click()
    expect(composer).to_have_value("Unsent fixture note")
    handoffs.last.click()
    expect(question).to_be_visible()
    expect(confirm).to_be_disabled()
    expect(card.get_by_text(SYNTHETIC_ANSWER, exact=False)).to_have_count(0)

    # Deferring the visa question again must not lock out later answers.
    skip = card.get_by_role("button", name="Skip for now")
    for prompt in (question, text_group, guide.get_by_role("group", name=NEXT_QUESTION)):
        expect(prompt).to_be_visible()
        skip.press("Enter")
    card.get_by_text("0 confirmed · 3 skipped", exact=True).press("Enter")
    resume = card.get_by_role("button", name="Return to a skipped question")
    resume.press("Enter")
    expect(question).to_be_focused()
    skip.press("Enter")
    resume.press("Enter")
    expect(text_group).to_be_focused()
    expect(text_group.get_by_role("textbox")).to_have_value("")
    text_group.get_by_role("textbox").fill(SYNTHETIC_ANSWER)
    confirm.press("Enter")
    expect(card.get_by_text("1 confirmed · 2 skipped", exact=True)).to_be_visible()
    resume.press("Enter")
    expect(guide.get_by_role("group", name=NEXT_QUESTION)).to_be_focused()
    expect(confirm).to_be_disabled()
    skip.press("Enter")
    resume.press("Enter")
    expect(question).to_be_focused()
    expect(confirm).to_be_disabled()
    assert storage_before == page.evaluate("JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)])")
    card.get_by_role("link", name="Close review").click()

    # The first/other listing cannot inherit the selected listing's answers.
    handoffs.first.click()
    other = page.get_by_role("region", name="Data Engineer (HTTP fixture)")
    expect(other.get_by_text("No supported questions to answer here.")).to_be_visible()
    expect(other.get_by_role("button", name="Confirm answer")).to_have_count(0)
    expect(other.get_by_text(SYNTHETIC_ANSWER, exact=False)).to_have_count(0)
    other.get_by_role("button", name="Full review").click()
    expect(review.get_by_role("heading", name="LinkedIn URL")).to_be_visible()
    optional_item = review.get_by_role("listitem").filter(has=page.get_by_role("heading", name="LinkedIn URL", exact=True))
    expect(optional_item.get_by_text("Optional · text", exact=True)).to_be_visible()
    expect(optional_item.get_by_text("Auto-filled", exact=True)).to_have_count(0)
    expect(optional_item.get_by_role("textbox")).to_have_count(0)
    expect(review.get_by_text("0 confirmed by you for this review", exact=False)).to_be_visible()

    # Exercise the real search handoff. The exact Lever listing must open in
    # this thread without inheriting a Greenhouse answer or clearing the draft.
    review.get_by_role("link", name="Close review").click()
    expect(composer).to_be_visible()
    composer.fill("Keep this unsent draft")
    if width <= 760:
        page.get_by_role("button", name="Open workspace navigation").click()
    page.get_by_role("link", name="Find jobs").click()
    keyword = page.locator("input[name=keyword]")
    location = page.locator("input[name=location]")
    keyword.fill("product")
    location.fill("Istanbul")
    page.get_by_role("button", name="Search openings").click()
    listing = page.get_by_role("link", name="Review Lever form for Product Analyst")
    listing.press("Enter")
    lever_title = "Product Analyst (Lever HTTP fixture)"
    lever = page.get_by_role("region", name=lever_title)
    heading = lever.get_by_role("heading", name=lever_title)
    expect(heading).to_be_focused()
    expect(lever.get_by_text("Lever · Application review")).to_be_visible()
    expect(lever.get_by_text("Next required on Lever:", exact=False)).to_be_visible()
    expect(lever.get_by_text("Email", exact=True)).to_be_visible()
    expect(lever.get_by_text(SYNTHETIC_ANSWER, exact=False)).to_have_count(0)
    expect(page.get_by_role("button", name="Confirm answer")).to_have_count(0)
    expect(composer).to_be_visible()
    expect(composer).to_have_value("Keep this unsent draft")
    capture(page, width, palette, "lever-inline")
    lever.get_by_role("button", name="Full review").press("Enter")
    expect(review).to_be_focused()
    expect(review.get_by_role("heading", name=lever_title)).to_be_visible()
    expect(review.get_by_role("link", name="Open official Lever form")).to_have_attribute(
        "href", "https://jobs.lever.co/getmidas/5934d4a2-14d7-4056-a336-b470b60df581/apply")
    expect(review.get_by_text(SYNTHETIC_ANSWER, exact=False)).to_have_count(0)
    lever_url = page.url
    review.get_by_role("button", name="Pause review").press("Enter")
    expect(heading).to_be_focused()
    expect(lever.get_by_text("Next required on Lever:", exact=False)).to_have_count(0)
    expect(lever.get_by_text("Review paused in this tab.", exact=False)).to_be_visible()
    lever.get_by_role("button", name="Continue application").press("Enter")
    expect(lever.get_by_text("Next required on Lever:", exact=False)).to_be_visible()
    assert page.url == lever_url
    lever.get_by_role("button", name="Full review").press("Enter")
    review.get_by_role("button", name="Back to summary").press("Enter")
    expect(heading).to_be_focused()
    lever.get_by_role("link", name="Back to job results").click()
    expect(listing).to_be_visible()
    expect(keyword).to_have_value("product")
    expect(location).to_have_value("Istanbul")
    review.get_by_role("link", name="Back to conversation").click()
    expect(composer).to_be_visible()
    expect(composer).to_have_value("Keep this unsent draft")
    assert [row for row in requests if row[0] not in {"GET", "HEAD"}] == mutations_before
    assert all(SYNTHETIC_ANSWER not in (body or "") for _, _, body in requests)
    assert not external and not page_errors, (external, page_errors)
    ctx.close()
    print(f"{palette} {width}x{height}: first fold, keyboard, same session, no writes, close/reset, and provider isolation verified")


with sync_playwright() as p:
    executable = os.environ.get("KARERA_UI_CHROMIUM")
    browser = p.chromium.launch(**({"executable_path": executable} if executable else {}))
    try:
        for viewport in ((390, 844), (1440, 900)):
            for palette in ("light", "dark"):
                run(browser, palette, *viewport)
    finally:
        browser.close()
