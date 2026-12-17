"""Signed-in contract from CV extraction through chat to the employer handoff.
The model transport and public ATS reads are fixture-only; employer traffic is forbidden.
"""
import os
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

origin = os.environ.get("KARERA_UI_FIXTURE_ORIGIN", "")
parsed = urlsplit(origin)
if (os.environ.get("KARERA_UI_DISPOSABLE") != "1" or parsed.scheme != "https" or
        parsed.hostname != "127.0.0.1" or not parsed.port or parsed.username is not None or
        parsed.path or parsed.query or parsed.fragment):
    raise SystemExit("Requires a disposable HTTPS loopback origin")

project = "Built a dashboard for volunteer shifts."
selected = "Volunteer Scheduler. " + project
private_header = "DO NOT SEND fixture@example.invalid"
page_name = "Greenhouse applicant confirmation fixture"
screenshot_dir = os.environ.get("KARERA_UI_EVIDENCE_DIR")
handoff_url = "https://job-boards.greenhouse.io/gitlab/jobs/6543219874"


def run(browser, palette, width, height):
    ctx = browser.new_context(viewport={"width": width, "height": height}, color_scheme=palette, reduced_motion="reduce",
                              ignore_https_errors=True, service_workers="block")
    local, external, errors = [], [], []

    def guard(route):
        u = urlsplit(route.request.url)
        if (u.scheme, u.netloc) != (parsed.scheme, parsed.netloc):
            external.append(route.request.url)
            route.abort()
        else:
            local.append((route.request.method, route.request.post_data if route.request.method == "POST" else None))
            route.continue_()

    def shot(page, name):
        if screenshot_dir:
            out = Path(screenshot_dir)
            out.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=out / f"{name}-{width}-{palette}.png")

    ctx.route("**/*", guard)
    uid = uuid4().hex
    response = ctx.request.post(origin + "/api/auth/sign-up/email", headers={"Origin": origin},
                                data={"email": uid + "@example.invalid", "password": uid, "name": "Fixture Applicant"})
    assert response.ok, response.status
    p = ctx.new_page()
    p.on("pageerror", lambda error: errors.append(str(error)))
    p.goto(origin + "/account/application-preview/profile/cv")
    expect(p.get_by_role("heading", name="1. Review a CV excerpt with AI")).to_be_visible()
    before = len([r for r in local if r[0] == "POST"])
    p.get_by_label("Import a CV for fact review").set_input_files({
        "name": "fixture.txt", "mimeType": "text/plain",
        "buffer": (private_header + "\n" + selected).encode(),
    })
    source = p.get_by_role("textbox", name="Local CV text (not sent)")
    excerpt = p.get_by_role("textbox", name="Exact excerpt Together AI will receive")
    expect(source).to_have_value(private_header + "\n" + selected)
    expect(excerpt).to_have_value("")
    source.evaluate("(e, start) => e.setSelectionRange(start, e.value.length)", len(private_header) + 1)
    p.get_by_role("button", name="Use highlighted text").click()
    expect(excerpt).to_have_value(selected)
    expect(excerpt).to_be_focused()
    send = p.get_by_role("button", name="Suggest sourced facts")
    expect(send).to_be_disabled()
    assert len([r for r in local if r[0] == "POST"]) == before
    p.get_by_role("checkbox", name="Send only this excerpt", exact=False).check()
    send.click()
    expect(p.get_by_role("status").get_by_text("Draft facts are ready to check.", exact=False)).to_be_visible()
    assert private_header not in (next(data for method, data in reversed(local) if method == "POST") or "")
    p.get_by_role("button", name="Use project contribution in review below").click()
    expect(p.get_by_role("textbox", name="Project contribution")).to_have_value(project)
    p.get_by_role("checkbox", name="Allow Karera to save", exact=False).check()
    p.get_by_role("button", name="Approve and save work facts").click()
    expect(p.get_by_role("status").get_by_text("approved for reuse", exact=False)).to_be_visible()
    shot(p, "cv-confirmed")

    p.goto(origin + "/account/assistant")
    composer = p.get_by_role("textbox", name="Your message")
    composer.fill("Prepare application for Greenhouse job 6543219874")
    p.get_by_role("button", name="Send message").click()
    p.get_by_role("link", name="Review the Greenhouse application").click()
    card = p.get_by_role("region", name=page_name)
    expect(card.get_by_role("heading", name=page_name)).to_be_visible()
    link = card.get_by_role("link", name="Continue on Greenhouse (new tab)")
    expect(link).to_have_attribute("href", handoff_url)
    expect(link).to_have_attribute("target", "_blank")

    # The holder moves the same action state, not cloned server panels.
    disclosure = "Draft answers with approved facts (2)"
    card.get_by_text(disclosure, exact=True).click()
    shot(p, "review-before")
    card.get_by_role("checkbox", name="Send these questions", exact=False).check()
    card.get_by_role("button", name="Prepare drafts").click()
    expect(card.get_by_text(project, exact=True)).to_be_visible()
    expect(card.get_by_text("Approved sources · Project", exact=True)).to_be_visible()
    expect(card.get_by_role("region", name="Questions still needing your answer").get_by_text("Which tools powered your project?")).to_be_visible()
    assert card.get_by_text("authorization", exact=False).count() == 0
    heading = card.get_by_role("heading", name="Review draft answers")
    expect(heading).to_be_focused()
    answer = card.get_by_text(project, exact=True)
    assert answer.evaluate("""node => {
      const r = node.getBoundingClientRect();
      const p = node.closest('[aria-labelledby]');
      const bounds = p.getBoundingClientRect();
      return r.top >= Math.max(56, bounds.top) && r.bottom <= Math.min(innerHeight, bounds.bottom);
    }"""), "The prepared answer is clipped after generation"
    shot(p, "review-after")
    clarification = card.get_by_role("region", name="Questions still needing your answer")
    assert clarification.get_by_role("textbox").count() == 1
    local_answer = "Fixture clarification kept in this tab only."
    posts_before = len([r for r in local if r[0] == "POST"])
    clarification.get_by_role("textbox").fill(local_answer)
    clarification.get_by_role("button", name="Confirm for review").click()
    expect(clarification.get_by_text(local_answer, exact=True)).to_be_visible()
    assert len([r for r in local if r[0] == "POST"]) == posts_before
    shot(p, "clarification-confirmed")

    current_url = p.url
    card.get_by_role("button", name="Full review").click()
    expect(p.locator("#career-review").get_by_text(project, exact=True).first).to_be_visible()
    expect(p.locator("#career-review").get_by_role("region", name="Questions still needing your answer").get_by_text(local_answer, exact=True)).to_be_visible()
    p.get_by_role("button", name="Back to question").click()
    expect(card.get_by_text(project, exact=True)).to_be_visible()
    expect(clarification.get_by_text(local_answer, exact=True)).to_be_visible()
    assert local_answer not in composer.input_value()
    assert all(local_answer not in (body or "") for _, body in local)
    assert p.url == current_url
    assert not external, external
    assert not errors, errors
    assert p.evaluate("document.documentElement.scrollWidth === innerWidth")
    ctx.close()
    print(f"{width} {palette}: CV → approved evidence → exact chat ATS draft → handoff; no external traffic")


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("KARERA_UI_CHROMIUM"))
    for palette in ("light", "dark"):
        run(browser, palette, 390, 844)
        run(browser, palette, 1440, 900)
    browser.close()
