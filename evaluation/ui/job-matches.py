"""Verify source-backed, exact job matches inside the signed-in conversation."""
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

SCREENSHOTS = os.environ.get("KARERA_UI_EVIDENCE_DIR")


def capture(page, width, palette, state):
    if SCREENSHOTS:
        evidence = Path(SCREENSHOTS)
        evidence.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=evidence / f"{state}-{width}-{palette}.png")


def verify_full_results(page, width, palette):
    listing = page.get_by_role("list", name="Matching openings")
    release = listing.get_by_role("listitem").filter(
        has=page.get_by_role("heading", name="Release Engineer (HTTP fixture)"))
    expect(release.get_by_text("GitLab · Remote · Greenhouse", exact=True)).to_be_visible()
    preview = release.get_by_role("link", name="Preview application answers for Release Engineer", exact=False)
    official = release.get_by_role("link", name="Open official posting for Release Engineer", exact=False)
    expect(official).to_have_attribute("href", "https://job-boards.greenhouse.io/gitlab/jobs/6543219872")
    expect(official).to_have_attribute("target", "_blank")
    expect(official).to_have_attribute("rel", "noopener noreferrer")
    assert preview.bounding_box()["height"] >= 44
    assert official.bounding_box()["height"] >= 44
    expect(page.get_by_text("Some employer boards couldn’t be checked.", exact=False)).to_be_visible()
    page.locator("summary").filter(has_text="Employer sources").click()
    expect(page.get_by_text("Search run at", exact=False)).to_be_visible()
    page.locator("summary").filter(has_text="Employer sources").click()
    expect(page.locator('input[name="keyword"]')).to_have_value("engineer")
    release.scroll_into_view_if_needed()
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    area = "embedded" if "/account/assistant" in page.url else "standalone"
    capture(page, width, palette, "results-" + area)
    return preview


def run(browser, palette, width, height):
    ctx = browser.new_context(viewport={"width": width, "height": height}, color_scheme=palette,
                              reduced_motion="reduce", ignore_https_errors=True, service_workers="block")
    external, errors, mutations = [], [], []

    def guard(route):
        url = urlsplit(route.request.url)
        if (url.scheme, url.netloc) != (parsed.scheme, parsed.netloc):
            external.append(url.hostname)
            route.abort()
            return
        if route.request.method not in {"GET", "HEAD"}:
            mutations.append((route.request.method, url.path))
        route.continue_()

    ctx.route("**/*", guard)
    signup = ctx.request.post(ORIGIN + "/api/auth/sign-up/email", headers={"Origin": ORIGIN},
                              data={"email": f"job-matches-{uuid4().hex}@example.invalid",
                                    "password": uuid4().hex, "name": "Fixture Applicant"},
                              max_redirects=0)
    assert signup.ok, f"Synthetic sign-up failed ({signup.status})."
    page = ctx.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(ORIGIN + "/account/assistant")
    composer = page.get_by_role("textbox", name="Your message")
    thread = page.get_by_role("log", name="Conversation messages")
    rows = thread.get_by_role("list", name="Matching jobs")
    review = page.locator("#career-review")

    def ask(message):
        composer.fill(message)
        page.get_by_role("button", name="Send message").click()

    ask("Find engineer jobs anywhere")
    expect(rows).to_have_count(1)
    greenhouse = rows.get_by_role("link", name="Release Engineer (HTTP fixture) GitLab · Remote · Greenhouse")
    expect(greenhouse).to_have_attribute("href", "/account/assistant?review=application&job=6543219872&inline=1")
    expect(rows.get_by_role("link", name="Data Engineer (HTTP fixture) GitLab · Remote · Greenhouse")).to_be_visible()
    expect(thread.get_by_role("button", name="Prepare preview · Job")).to_have_count(0)
    expect(thread.get_by_role("link", name="View full job results")).to_have_attribute(
        "href", "/account/assistant?review=leads&search=1&keyword=engineer#career-review")
    expect(composer).to_be_visible()
    capture(page, width, palette, "matches")

    ask("Find product analyst jobs in Istanbul")
    expect(rows).to_have_count(2)
    lever = rows.get_by_role("link", name="Product Analyst (Lever HTTP fixture) Midas · Istanbul · Lever")
    expected_path = "/account/assistant?review=application&board=getmidas&job=5934d4a2-14d7-4056-a336-b470b60df581&inline=1"
    expect(lever).to_have_attribute("href", expected_path)
    composer.fill("Keep this unsent note")
    lever.press("Enter")
    expect(page.get_by_role("heading", name="Product Analyst (Lever HTTP fixture)")).to_be_focused()
    expect(lever).to_have_attribute("aria-current", "true")
    expect(greenhouse).not_to_have_attribute("aria-current", "true")
    expect(composer).to_have_value("Keep this unsent note")
    expect(composer).to_be_visible()
    expect(review).not_to_be_visible()
    capture(page, width, palette, "lever-match-inline")
    page.get_by_role("link", name="Close review").click()
    expect(composer).to_have_value("Keep this unsent note")
    expect(lever).not_to_have_attribute("aria-current", "true")

    greenhouse.press("Enter")
    expect(page.get_by_role("heading", name="Release Engineer (HTTP fixture)")).to_be_focused()
    expect(greenhouse).to_have_attribute("aria-current", "true")
    expect(lever).not_to_have_attribute("aria-current", "true")
    page.get_by_role("link", name="Close review").click()
    expect(composer).to_have_value("Keep this unsent note")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    assert not external and not errors, (external, errors)
    assert mutations == [("POST", "/api/assistant")] * 2, mutations
    # The full workspace and standalone discovery use the same scan rows,
    # but retain their distinct review URLs and separate official links.
    thread.get_by_role("link", name="View full job results").first.click()
    preview = verify_full_results(page, width, palette)
    expect(preview).to_have_attribute("href",
        "/account/assistant?review=application&job=6543219872&search=1&keyword=engineer&inline=1")
    preview.press("Enter")
    expect(page.get_by_role("heading", name="Release Engineer (HTTP fixture)")).to_be_focused()
    expect(composer).to_have_value("Keep this unsent note")
    page.get_by_role("link", name="Back to job results").click()
    expect(page.locator('input[name="keyword"]')).to_have_value("engineer")
    page.get_by_role("link", name="Back to conversation").click()
    expect(composer).to_have_value("Keep this unsent note")
    composer.fill("")
    saved = page.locator("details").filter(has=page.get_by_text("Saved chat", exact=True))
    saved.get_by_text("Saved chat", exact=True).click()
    saved.get_by_role("button", name="Save chat to account").click()
    expect(saved.get_by_text("Saved to your account.", exact=False)).to_be_visible()
    page.reload()
    if width <= 760:
        page.get_by_role("button", name="Open workspace navigation").click()
    page.get_by_role("region", name="Your chats").get_by_role("button", name="Resume saved chat").click()
    expect(lever).to_have_attribute("href", expected_path)
    expect(greenhouse).to_be_visible()
    page.goto(ORIGIN + "/account/leads?search=1&keyword=engineer")
    preview = verify_full_results(page, width, palette)
    expect(preview).to_have_attribute("href", "/account/application-preview/greenhouse/6543219872")
    preview.press("Enter")
    expect(page.get_by_role("heading", name="Release Engineer (HTTP fixture)")).to_be_visible()
    assert not external and not errors, (external, errors)
    ctx.close()
    print(f"{palette} {width}x{height}: source rows, exact provider choice, draft and focus preserved, saved rows restored, embedded/standalone route parity")


with sync_playwright() as p:
    executable = os.environ.get("KARERA_UI_CHROMIUM")
    browser = p.chromium.launch(**({"executable_path": executable} if executable else {}))
    try:
        for viewport in ((390, 844), (1440, 900)):
            for palette in ("light", "dark"):
                run(browser, palette, *viewport)
    finally:
        browser.close()
