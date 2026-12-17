"""Sign in synthetically and prove that the approved onboarding fields, not CVs, are saved."""
import io
import os
import re
from pathlib import Path
from urllib.parse import unquote, urlsplit
from uuid import uuid4
from xml.sax.saxutils import escape
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

ORIGIN = os.environ.get("KARERA_UI_FIXTURE_ORIGIN", "")
TOKEN = os.environ.get("KARERA_UI_FIXTURE_TOKEN", "")
parts = urlsplit(ORIGIN)
if (os.environ.get("KARERA_UI_DISPOSABLE") != "1"
        or not re.fullmatch(r"https://127\.0\.0\.1:[0-9]{1,5}", ORIGIN)
        or not parts.port or not re.fullmatch(r"[0-9a-f]{64}", TOKEN)):
    raise SystemExit("Run evaluation/ui/onboarding-local.sh with KARERA_UI_DISPOSABLE=1.")

SCREENSHOTS = os.environ.get("KARERA_UI_EVIDENCE_DIR")
RAW_MARKER = "PRIVATE_CV_ONBOARDING_MARKER"


def make_pdf(lines):
    """Small deterministic, genuine selectable-text PDF; no sample personal file is stored."""
    stream = "\n".join(
        f"BT /F1 12 Tf 1 0 0 1 72 {720 - i * 24} Tm ({line}) Tj ET"
        for i, line in enumerate(lines)
    ).encode("ascii")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
        b"/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        f"<< /Length {len(stream)} >>\nstream\n".encode() + stream + b"\nendstream",
    ]
    result = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for index, obj in enumerate(objects, 1):
        offsets.append(len(result))
        result.extend(f"{index} 0 obj\n".encode() + obj + b"\nendobj\n")
    xref = len(result)
    result.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode())
    result.extend(b"".join(f"{offset:010d} 00000 n \n".encode() for offset in offsets[1:]))
    result.extend(f"trailer\n<< /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())
    return bytes(result)


def make_docx(lines):
    """Minimal real Word package with only the normal main document part."""
    paragraphs = "".join(f"<w:p><w:r><w:t>{escape(line)}</w:t></w:r></w:p>" for line in lines)
    content = io.BytesIO()
    with ZipFile(content, "w") as archive:
        archive.writestr("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                         '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                         '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
        archive.writestr("_rels/.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                         '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
        archive.writestr("word/document.xml",
                         '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                         f"<w:body>{paragraphs}</w:body></w:document>")
    return content.getvalue()


PDF_NAME = "synthetic-private-cv.pdf"
DOCX_NAME = "synthetic-private-cv.docx"
PDF = make_pdf(["Preferred role: Data Engineer", "Preferred location: Berlin, Germany",
                "Preferred work arrangement: Hybrid", f"Email: {RAW_MARKER}@example.invalid", "Address: London"])
DOCX = make_docx(["Employment History", "Backend Engineer | Sample employer | 2022-2024",
                  f"Email: {RAW_MARKER}@example.invalid", "Address: Ankara"])


def signup(context):
    ready = context.request.get(ORIGIN + "/api/ready", max_redirects=0)
    assert ready.ok and ready.headers.get("x-karera-ui-fixture") == TOKEN, "Disposable fixture handshake failed."
    response = context.request.post(
        ORIGIN + "/api/auth/sign-up/email", headers={"Origin": ORIGIN}, max_redirects=0,
        data={"name": "Synthetic applicant", "email": f"onboarding-{uuid4().hex}@example.invalid",
              "password": uuid4().hex},
    )
    assert response.ok, f"Synthetic signup failed ({response.status})."


def check(browser, width, height, palette, check_peer=False):
    phase = None
    writes, blocked, errors = [], [], []

    # No real account ever enters this context. The isolated HTTPS launcher
    # verifies itself above before any synthetic signup is attempted.
    context = browser.new_context(
        viewport={"width": width, "height": height}, color_scheme=palette,
        reduced_motion="reduce", ignore_https_errors=True, service_workers="block",
    )

    def guard(route):
        request = route.request
        url = urlsplit(request.url)
        if (url.scheme, url.netloc) != (parts.scheme, parts.netloc):
            blocked.append("off-fixture destination")
            return route.abort()
        if any(marker in unquote(request.url) for marker in (RAW_MARKER, PDF_NAME, DOCX_NAME)):
            blocked.append("synthetic CV marker in a URL")
            return route.abort()
        if request.method not in {"GET", "HEAD"}:
            if request.method != "POST" or (url.path, url.query) != ("/account/assistant", "review=preferences") or phase is None:
                blocked.append("unexpected browser write")
                return route.abort()
            body = request.post_data_buffer or b""
            if any(marker in body for marker in (
                RAW_MARKER.encode(), PDF_NAME.encode(), DOCX_NAME.encode(), b"%PDF", b"JVBERi0",
                b'filename="', b"Preferred role:",
                b"Employment History",
            )):
                blocked.append("synthetic CV marker entered a write")
                return route.abort()
            writes.append((phase, body))
        return route.continue_()

    def capture(page, step):
        if SCREENSHOTS:
            output = Path(SCREENSHOTS)
            output.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=output / f"cv-onboarding-{step}-{width}-{palette}.png")

    def block_socket(socket):
        blocked.append("unexpected browser WebSocket")
        socket.close()

    context.route("**/*", guard)
    context.route_web_socket("**/*", block_socket)
    try:
        signup(context)
        page = context.new_page()
        page.on("pageerror", lambda _error: errors.append("browser page error"))
        page.goto(ORIGIN + "/account/assistant")
        expect(page.get_by_role("heading", name="Career assistant")).to_be_visible()

        def open_setup():
            page.get_by_role("link", name="Set search preferences", exact=True).press("Enter")
            expect(page.get_by_role("heading", name="Search preferences", exact=True)).to_be_visible()

        def within_first_fold(locator):
            expect(locator).to_be_visible()
            box = locator.bounding_box()
            assert box and box["y"] >= 0 and box["y"] + box["height"] <= height, "Primary control clipped."

        open_setup()
        upload = page.get_by_label("Choose a CV file")
        within_first_fold(upload)
        expect(page.get_by_label("Role or keyword")).to_have_count(0)
        capture(page, "upload")
        page.get_by_role("link", name="Skip for now").press("Enter")
        expect(page.get_by_role("heading", name="Career assistant")).to_be_visible()
        open_setup()

        upload.set_input_files({"name": PDF_NAME, "mimeType": "application/pdf", "buffer": PDF})
        expect(page.get_by_role("heading", name="Review your search preferences")).to_be_visible()
        role = page.get_by_label("Role or keyword")
        location = page.get_by_label("Location", exact=True)
        mode = page.get_by_label("Work arrangement")
        save = page.get_by_role("button", name="Save preferences", exact=True)
        expect(role).to_have_value("Data Engineer")
        expect(role).to_be_focused()
        expect(location).to_have_value("Berlin, Germany")
        expect(mode).to_have_value("hybrid")
        within_first_fold(save)
        expect(upload).to_be_hidden()
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth"), "Horizontal overflow."
        capture(page, "review")

        replace = page.locator("summary").filter(has_text="Use another CV")
        replace.press("Enter")
        upload.set_input_files({"name": "synthetic-empty.pdf", "mimeType": "application/pdf", "buffer": b""})
        expect(page.locator("p[role=alert]")).to_contain_text("The CV file is empty.")
        expect(role).to_have_value("Data Engineer")
        expect(location).to_have_value("Berlin, Germany")

        upload.set_input_files({
            "name": DOCX_NAME,
            "mimeType": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "buffer": DOCX,
        })
        expect(role).to_have_value("Backend Engineer")
        expect(page.get_by_text("Historical job title in the CV", exact=False)).to_be_visible()
        expect(location).to_have_value("Berlin, Germany")  # Ankara was an address, not a preference.
        expect(page.get_by_text("From earlier CV: Explicit preferred work location in the CV.", exact=True)).to_be_visible()
        expect(upload).to_be_hidden()

        role.fill("Senior Data Engineer")
        location.fill("Paris, France")
        assert not writes and not blocked, "Onboarding wrote before explicit approval."
        phase = "save"
        save.press("Enter")
        expect(page.get_by_text("Search preferences saved.", exact=True)).to_be_visible()
        phase = None
        assert len(writes) == 1 and writes[0][0] == "save", "Expected one explicit save."
        assert all(value in writes[0][1] for value in (b"Senior Data Engineer", b"Paris, France", b"hybrid"))
        page.reload()
        expect(role).to_have_value("Senior Data Engineer")
        expect(location).to_have_value("Paris, France")
        expect(mode).to_have_value("hybrid")
        within_first_fold(save)

        page.get_by_role("link", name="Use saved preferences in Find jobs").press("Enter")
        expect(page.get_by_role("searchbox", name="Role or keyword")).to_have_value("Senior Data Engineer")
        expect(page.get_by_role("searchbox", name="Listed location")).to_have_value("Paris, France")
        expect(page.get_by_role("heading", name="Search results")).to_have_count(0)
        assert "Senior" not in page.url and "Paris" not in page.url, "Private prefill leaked into the URL."
        page.go_back()
        expect(role).to_have_value("Senior Data Engineer")

        if check_peer:
            peer = browser.new_context(ignore_https_errors=True, service_workers="block")
            try:
                peer.route("**/*", guard)
                peer.route_web_socket("**/*", block_socket)
                signup(peer)
                other = peer.new_page()
                other.goto(ORIGIN + "/account/onboarding")
                expect(other.get_by_role("link", name="Use saved preferences in Find jobs")).to_have_count(0)
                other.get_by_role("button", name="Answer manually").press("Enter")
                expect(other.get_by_label("Role or keyword")).to_have_value("")
                expect(other.get_by_label("Location", exact=True)).to_have_value("")
            finally:
                peer.close()

        page.get_by_role("button", name="Remove saved preferences").press("Enter")
        assert len(writes) == 1, "Opening removal confirmation wrote prematurely."
        phase = "remove"
        page.get_by_role("button", name="Remove preferences", exact=True).press("Enter")
        expect(page.get_by_text("Search preferences removed.", exact=True)).to_be_visible()
        phase = None
        expect(role).to_have_value("")
        expect(location).to_have_value("")
        expect(mode).to_have_value("any")
        page.reload()
        expect(page.get_by_role("link", name="Use saved preferences in Find jobs")).to_have_count(0)
        assert [action for action, _ in writes] == ["save", "remove"], "Unexpected preference writes."
        assert not blocked and not errors, f"Unexpected browser behavior: {blocked + errors}"
    finally:
        context.close()
    print(f"{width}x{height} {palette}: real PDF/DOCX, consent, persistence/prefill/removal, no raw CV transfer.", flush=True)


with sync_playwright() as playwright:
    executable = os.environ.get("KARERA_UI_CHROMIUM")
    matrix = [(390, 844, "light"), (1440, 900, "dark")]
    if os.environ.get("KARERA_UI_FULL_MATRIX") == "1":
        matrix += [(390, 844, "dark"), (1440, 900, "light")]
    for index, (width, height, palette) in enumerate(matrix):
        with playwright.chromium.launch(**({"executable_path": executable} if executable else {})) as browser:
            check(browser, width, height, palette, check_peer=index == 0)
