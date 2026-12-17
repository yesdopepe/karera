"""Check the signed-out and signed-in headers without any real accounts."""
import os
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

origin = os.environ.get("KARERA_UI_FIXTURE_ORIGIN", "")
parsed = urlsplit(origin)
if (os.environ.get("KARERA_UI_DISPOSABLE") != "1" or parsed.scheme != "https"
        or parsed.hostname != "127.0.0.1" or parsed.port is None
        or parsed.username is not None or parsed.path or parsed.query or parsed.fragment):
    raise SystemExit("A disposable HTTPS loopback fixture is required.")


def capture(page, state, width, palette):
    location = os.environ.get("KARERA_UI_EVIDENCE_DIR")
    if location:
        directory = Path(location)
        directory.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=directory / f"{state}-{width}-{palette}.png")


def check_header(page, palette):
    brand = page.get_by_role("link", name="Karera home")
    expect(brand).to_have_text("karera")
    expect(brand).to_have_attribute("href", "/")
    expect(brand.locator("svg")).to_have_attribute("aria-hidden", "true")
    assert brand.bounding_box()["height"] >= 44
    switch = page.get_by_role("switch", name="Dark theme")
    expect(switch).to_have_attribute("aria-checked", "true" if palette == "dark" else "false")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    return switch


def check_workspace(page, width, palette, email):
    tools = page.get_by_role("navigation", name="Career tools")
    for label, view in (("Find job leads", "leads"), ("Preview application answers", "application"),
                        ("Manage application facts", "profile"), ("Review source-backed outreach", "outreach")):
        expect(tools.get_by_role("link", name=label, exact=True)).to_have_attribute(
            "href", f"/account/assistant?review={view}#career-review")

    page.get_by_role("link", name="Open career workspace").press("Enter")
    composer = page.get_by_role("textbox", name="Your message")
    draft = "Keep this unsent message"
    composer.fill(draft)
    rail = page.locator("#career-workspace-navigation")
    opener = page.get_by_role("button", name="Open workspace navigation")

    def open_account():
        if width == 390:
            opener.press("Enter")
            expect(rail.get_by_role("button", name="Close workspace navigation")).to_be_focused()
        rail.get_by_role("link", name="Your account").press("Enter")
        expect(page.get_by_role("heading", name="Your account")).to_be_visible()
        expect(page.get_by_text(email, exact=True)).to_be_visible()
        expect(rail.locator("[aria-current=location]")).to_have_text("Your account")
        if width == 390:
            expect(rail).to_be_hidden()
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")

    open_account()
    capture(page, "workspace-account", width, palette)
    page.get_by_role("link", name="Open career workspace").press("Enter")
    expect(composer).to_have_value(draft)
    open_account()
    tools.get_by_role("link", name="Manage application facts").press("Enter")
    expect(page.get_by_role("heading", name="Approve details for application previews")).to_be_visible()
    expect(rail.locator("[aria-current=location]")).to_have_text("Application facts")
    capture(page, "profile", width, palette)
    page.get_by_role("link", name="Work preferences").press("Enter")
    expect(page.get_by_role("heading", name="Search preferences", exact=True)).to_be_visible()
    expect(rail.locator("[aria-current=location]")).to_have_text("Search preferences")
    capture(page, "preferences", width, palette)
    page.get_by_role("link", name="Skip for now").press("Enter")
    expect(composer).to_have_value(draft)
    capture(page, "return", width, palette)
    open_account()
    page.get_by_role("button", name="Sign out", exact=True).press("Enter")
    expect(page).to_have_url(origin + "/sign-in")
    page.goto(origin + "/account/assistant?review=account")
    expect(page).to_have_url(origin + "/sign-in")
    expect(page.get_by_text(email, exact=True)).to_have_count(0)


def expect_chat_entry(page):
    expect(page).to_have_url(origin + "/account/assistant")
    expect(page.get_by_role("textbox", name="Your message")).to_be_visible()
    expect(page.get_by_role("link", name="Set up application facts")).to_be_visible()
    expect(page.get_by_role("link", name="Set search preferences")).to_be_visible()


def run(browser, width, height, palette):
    ctx = browser.new_context(viewport={"width": width, "height": height}, color_scheme=palette,
                              reduced_motion="reduce", ignore_https_errors=True, service_workers="block")
    external, errors = [], []

    def guard(route):
        url = urlsplit(route.request.url)
        if (url.scheme, url.netloc) != (parsed.scheme, parsed.netloc):
            external.append(url.hostname)
            route.abort()
            return
        route.continue_()

    ctx.route("**/*", guard)
    page = ctx.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(origin + "/account")
    expect(page).to_have_url(origin + "/sign-in")
    expect(page.get_by_role("heading", name="Sign in to Karera")).to_be_visible()
    check_header(page, palette)
    capture(page, "sign-in", width, palette)

    page.get_by_role("button", name="Create an account").click()
    expect(page.get_by_role("heading", name="Create an account")).to_be_visible()
    email = f"brand-fixture-{uuid4().hex[:10]}@example.invalid"
    password = uuid4().hex
    page.get_by_role("textbox", name="Name", exact=True).fill("Fixture Applicant")
    page.get_by_role("textbox", name="Email address").fill(email)
    page.get_by_label("Password", exact=True).fill(password)
    page.get_by_role("button", name="Create account", exact=True).press("Enter")
    expect_chat_entry(page)
    capture(page, "chat-entry", width, palette)
    page.get_by_role("link", name="Set up application facts").press("Enter")
    expect(page.get_by_role("heading", name="Approve details for application previews")).to_be_visible()
    page.get_by_role("link", name="Back to conversation").press("Enter")
    expect(page.get_by_role("textbox", name="Your message")).to_be_visible()
    page.goto(origin + "/account")
    expect(page.get_by_text(email, exact=True)).to_be_visible()
    expect(page.get_by_role("link", name="Open career workspace")).to_have_attribute("href", "/account/assistant")
    capture(page, "account", width, palette)
    opposite = "dark" if palette == "light" else "light"
    check_header(page, palette).press("Space")
    check_header(page, opposite)

    page.goto(origin + "/sign-in")
    expect_chat_entry(page)
    page.goto(origin + "/account")
    check_header(page, opposite)
    page.get_by_role("button", name="Sign out", exact=True).click()
    expect(page).to_have_url(origin + "/sign-in")
    check_header(page, opposite)
    page.get_by_role("textbox", name="Email address").fill(email)
    page.get_by_label("Password", exact=True).fill(password)
    page.get_by_role("button", name="Sign in", exact=True).press("Enter")
    expect_chat_entry(page)
    page.goto(origin + "/account")
    check_header(page, opposite)
    check_workspace(page, width, opposite, email)
    assert not external and not errors, (external, errors)
    ctx.close()
    print(f"{width}×{height} {palette}: same wordmark, auth boundaries, keyboard theme and sign-out passed")


with sync_playwright() as p:
    executable = os.environ.get("KARERA_UI_CHROMIUM")
    browser = p.chromium.launch(**({"executable_path": executable} if executable else {}))
    try:
        for width, height in ((390, 844), (1440, 900)):
            for palette in ("light", "dark"):
                run(browser, width, height, palette)
    finally:
        browser.close()
