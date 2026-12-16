"""Exercise the in-chat pending queue and campaign planner on an isolated app."""
import os
from urllib.parse import urlsplit
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

origin = os.environ.get("KARERA_UI_FIXTURE_ORIGIN", "")
parsed = urlsplit(origin)
if (os.environ.get("KARERA_UI_DISPOSABLE") != "1" or parsed.scheme != "https"
        or parsed.hostname != "127.0.0.1" or parsed.port is None
        or parsed.username is not None or parsed.path or parsed.query or parsed.fragment):
    raise SystemExit("A disposable HTTPS loopback fixture is required.")


def verify_navigation(page, width, composer):
    mobile = width <= 760
    rail = page.locator("#career-workspace-navigation")
    current = rail.locator("[aria-current=location]")
    opener = page.get_by_role("button", name="Open workspace navigation")
    closer = rail.get_by_role("button", name="Close workspace navigation")
    start = page.url
    draft = composer.input_value()
    if mobile:
        opener.press("Enter")
        expect(rail).to_have_attribute("aria-modal", "true")
        expect(closer).to_be_focused()
        page.keyboard.press("Shift+Tab")
        expect(rail.get_by_role("link", name="Your account")).to_be_focused()
        page.keyboard.press("Tab")
        expect(closer).to_be_focused()
    expect(current).to_have_text("Conversation")
    assert rail.bounding_box()["x"] == 0
    assert rail.bounding_box()["width"] == (min(.75 * width, 260) if mobile else 246)

    if mobile:
        page.keyboard.press("Escape")
        expect(opener).to_be_focused()
        opener.click()
        expect(closer).to_be_focused()
        page.mouse.click(width - 5, 180)
    else:
        expect(rail).not_to_have_attribute("aria-modal", "true")
        closer.press("Enter")
    expect(opener).to_be_focused()
    expect(page).to_have_url(start)
    expect(composer).to_have_value(draft)
    opener.press("Enter")
    expect(closer).to_be_focused()
    rail.get_by_role("link", name="Find jobs").press("Enter")
    expect(page.locator("input[name=keyword]")).to_be_visible()
    if mobile:
        expect(rail).not_to_be_visible()
        opener.click()
    expect(current).to_have_text("Find jobs")
    page.go_back()
    expect(page).to_have_url(start)
    if mobile:
        expect(opener).to_be_focused()
        expect(rail).not_to_be_visible()
    else:
        expect(current).to_have_text("Conversation")
    expect(composer).to_have_value(draft)

    if mobile:
        # A dismissed mobile drawer must not collapse the desktop sidebar.
        page.set_viewport_size({"width": 1440, "height": 900})
        expect(current).to_have_text("Conversation")
        expect(rail).to_be_visible()
        expect(rail).not_to_have_attribute("aria-modal", "true")
        page.set_viewport_size({"width": width, "height": 844})
        expect(rail).not_to_be_visible()
        expect(composer).to_have_value(draft)


def run(browser, width, height, scheme):
    ctx = browser.new_context(
        viewport={"width": width, "height": height}, color_scheme=scheme,
        reduced_motion="reduce", ignore_https_errors=True, service_workers="block",
    )
    external, app_errors, calls = [], [], []

    def guard(route):
        url = urlsplit(route.request.url)
        if (url.scheme, url.netloc) != (parsed.scheme, parsed.netloc):
            external.append(url.hostname)
            route.abort()
            return
        calls.append((route.request.method, url.path))
        route.continue_()

    ctx.route("**/*", guard)
    auth = ctx.request.post(
        origin + "/api/auth/sign-up/email", headers={"Origin": origin}, max_redirects=0,
        data={"email": f"chat-actions-{uuid4().hex}@example.invalid",
              "password": uuid4().hex, "name": "Karera Fixture"},
    )
    assert auth.ok, f"Synthetic signup failed ({auth.status})."
    page = ctx.new_page()
    page.on("pageerror", lambda error: app_errors.append(str(error)))
    page.goto(origin + "/account/assistant")
    composer = page.get_by_role("textbox", name="Your message")
    queue = page.get_by_text("Pending reviews", exact=True)
    expect(queue).to_be_visible()
    assert ("GET", "/api/trpc/outreach.pending") not in calls
    composer.fill("Keep this unsent draft")
    queue.click()
    expect(page.get_by_text("No saved application previews or pending outreach drafts.")).to_be_visible()
    verify_navigation(page, width, composer)
    expect(composer).to_have_value("Keep this unsent draft")
    queue.click()
    composer.fill("What needs my review?")
    page.get_by_role("button", name="Send message").click()
    expect(page.get_by_text("No saved application previews or pending outreach drafts.")).to_be_visible()
    expect(composer).to_have_value("")

    composer.fill("Start a campaign")
    page.get_by_role("button", name="Send message").click()
    name = page.get_by_role("textbox", name="Campaign name")
    expect(name).to_be_focused()
    title = "ML internship outreach"
    name.fill(title)
    page.get_by_role("textbox", name="Target audience").fill("Recruiting teams at verified ML companies")
    page.get_by_role("button", name="Save campaign draft").click()
    expect(page.get_by_text("Campaign draft saved. Nothing was sent or scheduled.")).to_be_visible()
    assert ("POST", "/api/assistant") not in calls, "These actions must not call the model."
    assert not [path for method, path in calls if method == "POST" and "outreach." in path], calls

    page.reload()
    page.get_by_text("Start a campaign", exact=True).click()
    expect(page.get_by_text(title, exact=True)).to_be_visible()
    assert not external and not app_errors, (external, app_errors)
    ctx.close()
    print(f"{width}×{height} {scheme}: navigation, pending, typed actions, campaign save and reuse passed")


with sync_playwright() as p:
    cmd = os.environ.get("KARERA_UI_CHROMIUM")
    browser = p.chromium.launch(**({"executable_path": cmd} if cmd else {}))
    try:
        for (width, height) in ((390, 844), (1440, 960)):
            for scheme in ("light", "dark"):
                run(browser, width, height, scheme)
    finally:
        browser.close()
