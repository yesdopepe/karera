"""Signed-in campaign navigation on a disposable HTTPS-loopback Karera server.

This fixture never starts external research, sends mail or schedules follow-ups.
"""
import json
import os
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

origin = os.environ.get("KARERA_UI_FIXTURE_ORIGIN", "")
parsed = urlsplit(origin)
if (os.environ.get("KARERA_UI_DISPOSABLE") != "1" or parsed.scheme != "https"
        or parsed.hostname not in {"localhost", "127.0.0.1", "::1"} or parsed.port is None
        or parsed.username is not None or parsed.path or parsed.query or parsed.fragment):
    raise SystemExit("Use an explicitly enabled disposable HTTPS loopback fixture.")

def fixture_context(browser, width, height, palette, requests, rejected, state=None):
    context = browser.new_context(viewport={"width": width, "height": height},
                                  color_scheme=palette, ignore_https_errors=True, service_workers="block", storage_state=state)

    def guard(route):
        request = route.request
        url = urlsplit(request.url)
        if (url.scheme, url.netloc) != (parsed.scheme, parsed.netloc):
            rejected.append((request.method, url.hostname, url.path))
            route.abort()
            return
        requests.append((request.method, url.path, request.post_data))
        route.continue_()

    context.route("**/*", guard)
    if state is None:
        response = context.request.post(origin + "/api/auth/sign-up/email", headers={"Origin": origin},
            data={"email": f"campaign-{uuid4().hex}@example.invalid", "password": uuid4().hex, "name": "Campaign fixture"})
        assert response.ok, f"Synthetic sign-up failed ({response.status}); run on a fresh disposable database."
    return context

def verify(browser, width, height, palette, owner_state, peer_state):
    requests, rejected, errors = [], [], []
    context = fixture_context(browser, width, height, palette, requests, rejected, owner_state)
    page = context.new_page()
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(origin + "/account/assistant?review=campaign#career-review")
    planner = page.get_by_role("region", name="Campaign planner")
    expect(planner).to_have_count(1)
    expect(planner).to_have_attribute("id", "career-review")
    expect(planner.get_by_role("heading", name="Plan an outreach campaign")).to_be_visible()
    expect(planner).to_be_focused()
    expect(page.get_by_text("Live campaigns aren’t connected yet")).to_have_count(0)
    name = "Fixture campaign " + uuid4().hex[:8]
    planner.get_by_label("Campaign name").fill(name)
    planner.get_by_label("Target audience").fill("Mid-sized product engineering teams")
    planner.get_by_label("First follow-up day").fill("3")
    planner.get_by_label("Second follow-up day").fill("7")
    planner.get_by_role("button", name="Save campaign draft").click()
    expect(planner.get_by_role("status")).to_have_text("Campaign draft saved. Nothing was sent or scheduled.")
    if evidence := os.environ.get("KARERA_UI_EVIDENCE_DIR"):
        directory = Path(evidence)
        directory.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=directory / f"campaign-{width}-{palette}.png")
    composer = page.get_by_role("textbox", name="Your message")
    composer.fill("Keep this unrelated unsent chat draft")
    planner.get_by_role("link", name="Research a company for an outreach draft").click()
    expect(page.get_by_role("heading", name="Check official company evidence")).to_be_visible()
    if width > 720:  # On phones Karera shows focused review instead of both panes.
        expect(composer).to_have_value("Keep this unrelated unsent chat draft")
    page.get_by_role("link", name="Back to campaign planner").click()
    expect(planner.get_by_label("Campaign name")).to_have_value(name)
    expect(composer).to_have_value("Keep this unrelated unsent chat draft")
    planner.get_by_role("link", name="See pending reviews and saved plans").click()
    expect(page.get_by_text("No saved application previews or pending outreach drafts.")).to_be_visible()
    expect(page.locator("#career-pending-reviews")).to_be_focused()
    expect(composer).to_have_value("Keep this unrelated unsent chat draft")
    assert any(method == "GET" and path == "/api/trpc/outreach.pending" for method, path, _ in requests)
    saved_plans = page.get_by_role("list", name="Saved campaign plans")
    draft_link = saved_plans.get_by_role("link", name=name)
    expect(draft_link).to_have_accessible_description("Saved plan · No delivery approval or schedule")
    plan_href = draft_link.get_attribute("href")
    assert plan_href and "review=campaign&plan=" in plan_href
    if evidence := os.environ.get("KARERA_UI_EVIDENCE_DIR"):
        page.screenshot(path=Path(evidence) / f"saved-plans-{width}-{palette}.png")
    draft_link.click()
    expect(planner.get_by_label("Campaign name")).to_have_value(name)
    expect(composer).to_have_value("Keep this unrelated unsent chat draft")
    page.reload()

    expect(planner.get_by_label("Campaign name")).to_have_value(name)
    expect(planner.get_by_label("First follow-up day")).to_have_value("3")
    expect(planner.get_by_label("Second follow-up day")).to_have_value("7")

    draft_id = parse_qs(urlsplit(plan_href).query)["plan"][0]
    saved = context.request.get(origin + "/api/assistant/campaign-plans?id=" + draft_id).json()["draft"]
    latest_audience = "Changed elsewhere: platform engineering teams"
    fixture_edit = context.request.put(origin + "/api/assistant/campaign-plans", headers={"Origin": origin},
        data={"id": draft_id, "revision": saved["revision"],
              "plan": {"name": saved["name"], "audience": latest_audience, "days": saved["days"]}})
    assert fixture_edit.ok
    planner.get_by_label("Target audience").fill("My unsaved audience edit")
    planner.get_by_role("button", name="Save campaign draft").click()
    expect(planner.get_by_role("alert")).to_have_text("This saved plan changed elsewhere. Your edits are still here.")
    expect(planner.get_by_label("Target audience")).to_have_value("My unsaved audience edit")
    planner.get_by_role("button", name="Discard edits and reload this plan").click()
    expect(planner.get_by_label("Target audience")).to_have_value(latest_audience)

    planner.get_by_role("button", name="Start a campaign").click()
    expect(planner.get_by_label("Campaign name")).not_to_be_visible()
    composer.fill("Plan a campaign")
    page.get_by_role("button", name="Send message").click()
    expect(planner.get_by_label("Campaign name")).to_be_visible()
    expect(planner.get_by_label("Campaign name")).to_have_value(name)
    page.goto(origin + "/account/assistant?review=campaign&plan=" + str(uuid4()) + "#career-review")
    expect(planner.get_by_text("This campaign plan is unavailable.")).to_be_visible()
    expect(planner.get_by_role("button", name="Save campaign draft")).to_have_count(0)
    assert not rejected and not errors, (rejected, errors)
    changes = [(method, path, json.loads(data)) for method, path, data in requests if method not in {"GET", "HEAD"}]
    assert len(changes) == 2 and all(item[:2] == ("PUT", "/api/assistant/campaign-plans") for item in changes), changes
    assert changes[1][2]["plan"]["audience"] == "My unsaved audience edit"
    assert changes[0][2]["plan"] == {"name": name, "audience": "Mid-sized product engineering teams", "days": [3, 7]}
    context.close()

    peer_requests, peer_rejected = [], []
    peer = fixture_context(browser, width, height, palette, peer_requests, peer_rejected, peer_state)
    other = peer.new_page()
    other.goto(origin + "/account/assistant?review=campaign")
    expect(other.get_by_label("Campaign name")).to_have_value("")
    expect(other.get_by_role("button", name="Save campaign draft")).to_be_enabled()
    expect(other.get_by_role("button", name=name)).to_have_count(0)
    other.goto(origin + plan_href)
    expect(other.get_by_text("This campaign plan is unavailable.")).to_be_visible()
    expect(other.get_by_role("button", name="Save campaign draft")).to_have_count(0)
    assert not peer_rejected and all(method in {"GET", "HEAD"} for method, _, _ in peer_requests), peer_requests
    peer.close()
    print(f"PASS {width} px {palette}: same chat planner, owner-only durable draft, pending list, exact 409 recovery, local draft PUTs only, zero external requests")

with sync_playwright() as playwright:
    executable = os.environ.get("KARERA_UI_CHROMIUM")
    browser = playwright.chromium.launch(executable_path=executable, args=["--no-sandbox"])
    def new_session():
        context = fixture_context(browser, 390, 844, "light", [], [])
        state = context.storage_state()
        context.close()
        return state

    owner_state, peer_state = new_session(), new_session()
    for width, height in [(390, 844), (1440, 900)]:
        for palette in ["light", "dark"]:
            verify(browser, width, height, palette, owner_state, peer_state)
    browser.close()
