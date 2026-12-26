"""Chromium product checks. No personal files or third-party fixtures."""
from contextlib import contextmanager
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import shutil
import sys

from playwright.sync_api import sync_playwright, expect
from release import ROOT, WEB, stage

@contextmanager
def site(live):
    if live:
        yield 'https://loaff123.github.io/cueslack/'
        return
    with TemporaryDirectory() as temp:
        stage(Path(temp)/'cueslack')
        handler = partial(SimpleHTTPRequestHandler, directory=temp)
        with ThreadingHTTPServer(('127.0.0.1',0), handler) as server:
            thread=Thread(target=server.serve_forever,daemon=True)
            thread.start()
            try:
                yield f'http://127.0.0.1:{server.server_port}/cueslack/'
            finally:
                server.shutdown()
                thread.join()


def exercise(browser, url, dest, width, height):
    page = browser.new_page(viewport=dict(width=width,height=height))
    page.set_default_timeout(12000)
    errors, requests = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('requestfailed', lambda r: errors.append(r.url))
    page.on('console',lambda x: errors.append(x.text) if x.type in ['warning','error'] else None)
    page.on('response',lambda r: errors.append(r.url) if r.status>=400 else None)
    page.on('request',lambda r: requests.append((r.method,r.url)))

    def fits():
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
    def download(name):
        with page.expect_download() as pending:
            page.click('#export')
        assert pending.value.path().read_bytes()==(ROOT/'evidence'/name).read_bytes()
    def upload(name, raw):
        page.set_input_files('#file',dict(name=name,mimeType='text/plain',buffer=raw))

    page.goto(url)
    page.wait_for_selector('#lock1')
    page.reload()
    expect(page.locator('#valueA')).to_have_text('332 ms')
    expect(page.locator('#valueB')).to_have_text('1492 ms')
    expect(page.get_by_role('spinbutton', name='Minimum gap')).to_have_count(1)
    expect(page.locator('html')).to_have_attribute('lang','en')
    fits()
    page.screenshot(path=dest/f'en-{width}.png',full_page=True)
    download('night.vtt')
    page.focus('#lock1')
    page.keyboard.press('Space')
    expect(page.locator('#lock1')).to_be_focused()
    expect(page.locator('#export')).to_be_disabled()
    expect(page.locator('#valueA')).to_have_text('164 ms')
    page.click('#lang')
    expect(page.locator('html')).to_have_attribute('lang','zh-CN')
    expect(page.locator('#relax')).to_contain_text('17')
    expect(page.get_by_role('button',name='锁定字幕 1')).to_have_count(1)
    page.evaluate('scrollTo(0,0)')
    fits()
    page.screenshot(path=dest/f'zh-{width}.png',full_page=True)
    page.click('#relax')
    expect(page.locator('#export')).to_be_enabled()
    expect(page.locator('#cps')).to_have_value('17')
    page.click('#reset')
    page.fill('#cps','0')
    expect(page.locator('#export')).to_be_disabled()
    page.fill('#cps','15')
    expect(page.locator('#export')).to_be_enabled()
    # No outbound requests are needed for any imported file or export.
    before=len(requests)
    upload('river.srt',(ROOT/'examples/river.srt').read_bytes())
    expect(page.locator('#valueA')).to_have_text('160 ms')
    download('river.srt')
    upload('invalid.vtt',b'WEBVTT\n\n00:00.000 --> 00:03.000\n<i>Unsupported</i>')
    expect(page.locator('#error')).to_be_visible()
    expect(page.locator('#export')).to_be_disabled()
    expect(page.locator('#rows')).to_be_hidden()
    track='WEBVTT\n\n'+'\n\n'.join(f'00:{2*i:02}.000 --> 00:{2*i+1:02}.500\n'+
                                   ('A' if i<24 else 'X'*52) for i in range(25))
    upload('long-'+'x'*130+'.vtt',track.encode())
    expect(page.locator('#jump')).to_be_visible()
    page.click('#jump')
    expect(page.locator('#lock25')).to_be_focused()
    fits()
    page.click('#prev')
    expect(page.locator('#lock1')).to_be_visible()
    page.click('#sample')
    expect(page.locator('#valueA')).to_have_text('332 ms')
    assert requests[before:]==[],requests[before:]
    for name in WEB:
        if name=='.nojekyll':
            continue
        data=page.evaluate('''async name=>{
            const r=await fetch(name,{cache:'no-store'})
            if(!r.ok) throw Error(name)
            return Array.from(new Uint8Array(await r.arrayBuffer()))
        }''',name)
        assert bytes(data)==(ROOT/name).read_bytes(),name
    assert not errors,errors
    assert all(m=='GET' and u.startswith(url) for m,u in requests),requests
    page.close()
    print('PASS',width,height,'assets, layout, keyboard, language, conflict, file privacy, downloads')


if __name__=='__main__':
    output=Path(sys.argv[1])
    output.mkdir(parents=True)
    with site('--live' in sys.argv) as base, sync_playwright() as p:
        with p.chromium.launch(executable_path=shutil.which('chromium')) as b:
            print(base,b.version)
            for view in [(1366,900),(390,844),(320,720),(768,1024)]:
                exercise(b,base,output,*view)
