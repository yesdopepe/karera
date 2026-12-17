"""Existing signed-in shell + synthetic CV + intercepted Together only.

Start the disposable application fixture with chat-application-provider.cjs
preloaded and KARERA_CHAT_CV_EXCERPT=1. Never use a real applicant file.
"""
import json
import os
from io import BytesIO
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4
from xml.sax.saxutils import escape
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

origin = os.environ.get("KARERA_UI_FIXTURE_ORIGIN", "")
parsed = urlsplit(origin)
if (os.environ.get("KARERA_UI_DISPOSABLE") != "1" or parsed.scheme != "https" or
        parsed.hostname != "127.0.0.1" or not parsed.port or parsed.username is not None or
        parsed.path or parsed.query or parsed.fragment):
    raise SystemExit("Requires a disposable HTTPS loopback origin")

evidence_dir = os.environ.get("KARERA_UI_EVIDENCE_DIR")
project = "Built a dashboard for volunteer shifts."
excerpt_text = "Volunteer Scheduler. " + project
private = "DO NOT SEND fixture@example.invalid"
local_file = private + "\n" + excerpt_text

def fixture_cv(use_docx):
    if not use_docx:
        return {"name": "fixture.txt", "mimeType": "text/plain", "buffer": local_file.encode()}
    data = BytesIO()
    with ZipFile(data, "w") as doc:
        doc.writestr("[Content_Types].xml",
                     '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                     '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                     '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
                     '</Types>')
        doc.writestr("_rels/.rels",
                     '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                     '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
                     '</Relationships>')
        paragraphs = "".join(f"<w:p><w:r><w:t>{escape(line)}</w:t></w:r></w:p>" for line in local_file.splitlines())
        doc.writestr("word/document.xml",
                     '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
                     paragraphs + "</w:body></w:document>")
    return {"name": "fixture.docx", "mimeType": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "buffer": data.getvalue()}

def run(browser, width, height, palette):
    ctx = browser.new_context(viewport={"width": width, "height": height}, color_scheme=palette,
                              ignore_https_errors=True, reduced_motion="reduce", service_workers="block")
    posts, outside, errors = [], [], []

    def guard(route):
        target = urlsplit(route.request.url)
        if (target.scheme, target.netloc) != (parsed.scheme, parsed.netloc):
            outside.append(route.request.url)
            route.abort()
            return
        if route.request.method == "POST":
            posts.append((target.path, route.request.post_data or ""))
        route.continue_()

    ctx.route("**/*", guard)
    uid = uuid4().hex
    login = ctx.request.post(origin + "/api/auth/sign-up/email", headers={"Origin": origin},
                             data={"email": uid + "@example.invalid", "password": uid, "name": "Fixture Applicant"})
    assert login.ok, login.status
    p = ctx.new_page()
    p.on("pageerror", lambda error: errors.append(str(error)))
    p.goto(origin + "/account/assistant")
    composer = p.get_by_role("textbox", name="Your message")
    composer.fill("I need a job.")
    with p.expect_file_chooser() as choose:
        p.get_by_role("button", name="Attach a CV").press("Enter")
    choose.value.set_files(fixture_cv(palette == "dark"))
    panel = p.get_by_role("region", name="Review your CV in this chat")
    imported = panel.get_by_role("textbox", name="Local CV text (not sent)")
    excerpt = panel.get_by_role("textbox", name="Exact excerpt Together AI will receive")
    expect(p.get_by_text("CV attached in this tab", exact=True)).to_be_visible()
    expect(imported).to_have_value(local_file)
    expect(excerpt).to_have_value("")
    assert not posts, "Attaching a file must not POST it anywhere"
    imported.evaluate("(e, start) => e.setSelectionRange(start, e.value.length)", len(private) + 1)
    panel.get_by_role("button", name="Use highlighted text").click()
    expect(excerpt).to_have_value(excerpt_text)
    send_excerpt = panel.get_by_role("button", name="Suggest sourced facts")
    expect(send_excerpt).to_be_disabled()
    assert not posts
    panel.get_by_role("checkbox", name="Send only this excerpt", exact=False).check()
    send_excerpt.click()
    panel.get_by_role("button", name="Use project contribution in review below").click()
    selected = panel.get_by_role("region", name="Selected CV facts")
    claim = selected.get_by_role("listitem")
    expect(claim).to_contain_text(project)
    claim.get_by_text("Show source excerpt", exact=True).press("Enter")
    expect(claim.locator("blockquote")).to_have_text(project)
    expect(claim.locator("blockquote")).to_be_visible()
    assert len(posts) == 1 and excerpt_text in posts[0][1] and private not in posts[0][1]
    selected.get_by_role("button", name="Approve facts for this tab").click()
    expect(selected.get_by_role("status")).to_contain_text("Approved for this tab only.")
    assert len(posts) == 1, "Local fact approval must not send/save any data"
    expect(composer).to_have_value("I need a job.")
    # The normal chat transport should be exactly the user's own text, never
    # the attached file, extracted text, selected excerpt or approved facts.
    p.get_by_role("button", name="Send message").click()
    expect(p.get_by_role("log", name="Conversation messages").get_by_text("I need a job.", exact=True)).to_be_visible()
    assert posts[1][0] == "/api/assistant"
    assert json.loads(posts[1][1]) == {"turns": ["I need a job."]}
    expect(selected.get_by_role("status")).to_contain_text("Approved for this tab only.")
    if evidence_dir:
        p.screenshot(path=Path(evidence_dir) / f"chat-cv-{width}-{palette}.png")
    assert not outside and not errors, (outside, errors)
    p.get_by_role("button", name="Start over").press("Enter")
    expect(panel).to_have_count(0)
    expect(p.get_by_text("CV attached in this tab", exact=True)).to_have_count(0)
    expect(p.get_by_role("button", name="Attach a CV")).to_be_visible()
    expect(composer).to_have_value("")
    assert len(posts) == 2
    ctx.close()
    kind = "DOCX" if palette == "dark" else "TXT"
    print(f"{width} {palette} {kind}: local upload, explicit excerpt consent, cited tab-only approval, unchanged chat payload; no external requests")

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("KARERA_UI_CHROMIUM"))
    try:
        for width, height in ((390, 844), (1440, 900)):
            for palette in ("light", "dark"):
                run(browser, width, height, palette)
    finally:
        browser.close()
