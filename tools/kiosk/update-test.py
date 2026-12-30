"""Integration test for the actual service worker and idle checkout gate. Requires Playwright Chromium."""
import os, tempfile, shutil, threading, subprocess
from functools import partial
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright, expect

base=Path(__file__).resolve().parent
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
    def end_headers(self):
        self.send_header('Cache-Control','no-store')
        super().end_headers()

with tempfile.TemporaryDirectory() as temp, sync_playwright() as p:
    root=Path(temp)/'ciao'
    shutil.copytree(base.parents[1]/'docs/ciao',root)
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=temp))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    browser=p.chromium.launch(executable_path=os.environ.get('PW_SHELL'))
    ctx=browser.new_context(locale='ko-KR',viewport={'width':1366,'height':768})
    page=ctx.new_page()
    url='http://127.0.0.1:'+str(server.server_port)+'/ciao/'
    page.goto(url)
    page.wait_for_function("!!navigator.serviceWorker.controller")
    page.locator('.product').first.click()
    page.locator('[data-op=add]').click()
    page.locator('#coupon').click()
    old=page.title()
    index=root/'index.html'
    index.write_text(index.read_text(encoding='utf8').replace('<title>','<title>Next '),encoding='utf8')
    subprocess.run(['node',str(base/'release.mjs'),str(root)],check=True)
    script=root/'shop.js'
    text=script.read_text(encoding='utf8')
    def update():
        return page.evaluate("""async()=>{const reg=await navigator.serviceWorker.ready;
          await reg.update();const w=reg.installing;if(!w)return reg.waiting?'installed':'unchanged';
          return new Promise(ok=>{const check=()=>{if(['installed','redundant'].includes(w.state))ok(w.state)};
          w.addEventListener('statechange',check);check()})}""")
    script.write_text(text+'\n//partial',encoding='utf8')
    assert update()=='redundant'
    print('Rejected partial deployment',flush=True)
    script.write_text(text,encoding='utf8',newline='\n')
    assert update()=='installed'
    page.wait_for_timeout(10200)
    assert page.title()==old
    expect(page.locator('#amount')).to_contain_text('4,500')
    print('Order still active, update held',flush=True)
    page.locator('#checkout').click()
    page.locator('[data-op=confirm]').click()
    expect(page.locator('.ticket')).to_contain_text('001')
    page.locator('[data-op=new]').click()
    expect(page).to_have_title('Next '+old,timeout=23000)
    print('New version applied without manual reload',flush=True)
    ctx.set_offline(True)
    page.reload()
    expect(page).to_have_title('Next '+old)
    page.locator('#history').click()
    expect(page.locator('#modal')).to_contain_text('4,500')
    print('Offline order retained',flush=True)
    browser.close()
    server.shutdown()
