from pathlib import Path
import sys
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parent
chromium = sys.argv[1] if len(sys.argv) > 1 else None
shots = root / 'screenshots'
shots.mkdir(exist_ok=True)
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=chromium, headless=True, args=['--no-sandbox'])
    for width,height,motion in [(1440,900,'no-preference'), (390,844,'reduce')]:
        page = browser.new_page(viewport={'width':width,'height':height}, reduced_motion=motion)
        network=[]; errors=[]
        page.on('request',lambda request: network.append(request.url) if request.url.startswith(('https://','http://')) else None)
        page.on('pageerror',lambda error: errors.append(str(error)))
        page.goto((root/'prototype.html').as_uri())
        expect(page.get_by_role('heading',name='The career desk.')).to_be_visible()
        assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
        page.screenshot(path=str(shots/f'{width}-find.png'),full_page=True,animations='disabled')
        page.get_by_role('button',name='Data Engineer, Product Analytics',exact=False).press('Enter')
        expect(page.locator('#panel-title')).to_be_focused()
        expect(page.get_by_label('Yes',exact=True)).not_to_be_checked()
        expect(page.get_by_label('No',exact=True)).not_to_be_checked()
        expect(page.get_by_role('button',name='03 Approve')).to_be_disabled()
        assert page.evaluate("document.querySelector('#view').getAnimations().length") == (1 if motion == 'no-preference' else 0)
        page.get_by_role('button',name='Skip for now').click()
        expect(page.locator('#review-status')).to_contain_text('still outstanding')
        page.get_by_text('01 · Greenhouse posting').click()
        expect(page.get_by_text('The posting describes shared analytics models',exact=False)).to_be_visible()
        page.get_by_role('textbox',name='Ask Karera').fill('What is missing?')
        page.get_by_role('button',name='Ask',exact=True).click()
        expect(page.locator('#command-result')).to_contain_text('previous work with Northline Systems')
        page.screenshot(path=str(shots/f'{width}-review.png'),full_page=True,animations='disabled')
        page.get_by_label('No',exact=True).check()
        page.get_by_role('button',name='Confirm answer').click()
        expect(page.get_by_text('Confirmed: No')).to_be_visible()
        page.get_by_role('button',name='Change answer').click()
        expect(page.get_by_text('Needs you')).to_be_visible()
        page.get_by_label('Yes',exact=True).check()
        page.get_by_role('button',name='Confirm answer').click()
        expect(page.get_by_text('Confirmed: Yes')).to_be_visible()
        page.get_by_role('button',name='Review outreach').click()
        page.get_by_role('button',name='Prepare draft').click()
        expect(page.locator('.letter small')).to_contain_text('approved demo profile')
        page.screenshot(path=str(shots/f'{width}-draft.png'),full_page=True,animations='disabled')
        page.get_by_role('button',name='Approve preview').click()
        expect(page.get_by_text('Preview receipt',exact=True)).to_be_visible()
        expect(page.get_by_text('Nothing sent')).to_be_visible()
        expect(page.get_by_role('button',name='Approve preview')).to_have_count(0)
        assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
        page.screenshot(path=str(shots/f'{width}-receipt.png'),full_page=True,animations='disabled')
        page.get_by_role('button',name='01 Find roles').click()
        page.get_by_role('button',name='Analytics Engineer, Data Platform',exact=False).click()
        expect(page.get_by_text('Needs you')).to_be_visible()
        assert not errors, errors
        assert not network, network
        print(f'PASS {width}px {motion}: keyboard, sources, confirmation, draft, receipt, no network')
        page.close()
    browser.close()
