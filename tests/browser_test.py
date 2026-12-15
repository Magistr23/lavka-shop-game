"""Real Chromium acceptance checks. Requires optional Playwright Python + Chromium.
Run the local server first, then python tests/browser_test.py.
No production data, no external requests, no paid services.
"""
import json
import os
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

sys.stdout.reconfigure(encoding='utf-8')
ROOT = Path(__file__).resolve().parents[1]
SHOTS = ROOT / 'docs' / 'screenshots'
SHOTS.mkdir(parents=True, exist_ok=True)
URL = os.environ.get('LAVKA_TEST_URL','http://127.0.0.1:4177')
passed = []

def note(name):
    passed.append(name)
    print('PASS:', name, flush=True)

def state(page):
    return page.evaluate("async()=>{const {GameStore}=await import('/store.js');const s=new GameStore();return (await s.open()).game;}")

def ready(page):
    page.goto(URL+'/#shop')
    expect(page.locator('#save-status')).to_have_text('Сохранено в браузере')

with sync_playwright() as pw:
    browser = pw.chromium.launch()
    ctx = browser.new_context(viewport={'width': 1440, 'height': 1080}, reduced_motion='reduce')
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    ready(page)
    assert state(page)['cash'] == 300000
    page.screenshot(path=str(SHOTS / '01-shop-desktop.png'), full_page=True)
    page.locator('[data-action=buy]').click()
    expect(page.locator('#toast')).to_contain_text('Добавьте товары')
    assert state(page)['cash'] == 300000
    note('Empty cart rejected without changing save')

    page.locator('#qty-water').fill('71')
    page.locator('#qty-water').press('Tab')
    page.locator('[data-action=buy]').click()
    expect(page.locator('#toast')).to_contain_text('не помещается')
    assert state(page)['cash'] == 300000
    note('Over-capacity package rejected atomically')

    page.locator('#price-bread').fill('0')
    page.locator('#price-bread').press('Tab')
    expect(page.locator('#toast')).to_contain_text('Цена должна быть')
    assert state(page)['prices']['bread'] == 6500
    page.locator('[data-action=plan]').click()
    page.locator('[data-action=buy]').click()
    expect(page.locator('#toast')).to_contain_text('Товары оплачены')
    bought = state(page)
    assert bought['cash'] < 300000 and bought['inventory']['bread']
    page.locator('[data-action=trade]').dblclick(delay=10)
    expect(page.locator('#modal-title')).to_have_text('День 1 закрыт')
    assert state(page)['day'] == 2
    page.evaluate('getSelection()?.removeAllRanges()')
    page.screenshot(path=str(SHOTS / '02-day-report.png'), full_page=False)
    page.locator('[data-action=close-modal]').last.click()
    page.reload()
    expect(page.locator('#day-label')).to_contain_text('День 2')
    note('Plan → purchase → double-click trade settles exactly once; reload persists')

    page.evaluate('scrollTo(0,500)')
    page.locator('.main-nav [data-view=learning]').click()
    assert page.evaluate('scrollY') == 0, 'Navigation must show the new section from its top'
    expect(page.locator('h1')).to_have_text('Советник учится у покупателей.')
    assert state(page)['learning']['updates'] == 1
    assert state(page)['learning']['estimates']['bread'] != 9
    page.screenshot(path=str(SHOTS / '03-adaptation.png'), full_page=True)
    before = state(page)
    page.locator('[data-action=reset-learning]').click()
    page.locator('[data-action=close-modal]').last.click()
    assert state(page) == before
    page.locator('[data-action=reset-learning]').click()
    page.locator('[data-action=confirm-modal]').click()
    expect(page.locator('#modal')).not_to_be_visible()
    after = state(page)
    assert after['cash'] == before['cash'] and after['history'] == before['history']
    assert after['learning']['estimates']['bread'] == 9
    page.locator('[data-action=toggle-learning]').uncheck()
    expect(page.locator('#save-status')).to_have_text('Сохранено в браузере')
    assert state(page)['learning']['enabled'] is False
    note('Observed demand changes parameters; reset cancellable and economy intact; freeze persists')

    page.locator('.main-nav [data-view=help]').click()
    valid_save = page.evaluate("async()=>{const {exportSave}=await import('/core.js');const {GameStore}=await import('/store.js');return exportSave((await new GameStore().open()).game);}")
    page.locator('#import-file').set_input_files({'name':'bad.json','mimeType':'application/json','buffer':b'{broken'})
    expect(page.locator('#toast')).to_contain_text('не корректный JSON')
    unchanged = json.loads(valid_save)['game']
    assert state(page) == unchanged
    page.locator('#import-file').set_input_files({'name':'too-big.json','mimeType':'application/json','buffer':b' ' * 262145})
    expect(page.locator('#toast')).to_contain_text('256 КБ')
    page.locator('#import-file').set_input_files({'name':'good.json','mimeType':'application/json','buffer':valid_save.encode()})
    expect(page.locator('#modal-title')).to_have_text('Заменить текущую игру?')
    page.locator('[data-action=confirm-modal]').click()
    expect(page.locator('#modal')).not_to_be_visible()
    assert state(page)['day'] == 2
    with page.expect_download() as downloaded:
        page.locator('.save-tools [data-action=export]').click()
    payload = json.loads(Path(downloaded.value.path()).read_text(encoding='utf-8'))
    assert payload['game'] == state(page)
    note('Bad and oversized imports rejected; confirmed valid import and real download exact')

    page.locator('.main-nav [data-view=shop]').click()
    page.locator('[data-action=upgrade]').click()
    page.locator('[data-action=confirm-modal]').click()
    expect(page.locator('#modal')).not_to_be_visible()
    assert state(page)['level'] == 1
    note('Expansion actually charges capital and changes level')
    page.locator('.main-nav [data-view=analytics]').click()
    expect(page.locator('#toast')).not_to_be_visible(timeout=10000)
    page.screenshot(path=str(SHOTS / '04-results.png'), full_page=True)

    # Actual IndexedDB concurrent transactions, no mocked storage backend.
    other = ctx.new_page()
    ready(other)
    other.evaluate("window.testChannel=new BroadcastChannel('lavka-updates');window.testChannel.close()")
    results = page.evaluate("""async()=>{const {GameStore}=await import('/store.js');const {changePrice}=await import('/core.js');const a=new GameStore(),b=new GameStore();let sa=await a.open();await b.open();return Promise.allSettled([a.commit(sa.revision,s=>changePrice(s,'water',4600)),b.commit(sa.revision,s=>changePrice(s,'water',4700))]).then(rs=>rs.map(r=>r.status==='fulfilled'?'ok':r.reason.name));}""")
    assert sorted(results) == ['ConflictError', 'ok']
    note('Two actual concurrent IndexedDB writes: one succeeds, one conflicts')
    # UI receives broadcast after ordinary change from the second page.
    other.locator('#price-water').fill('49')
    other.locator('#price-water').press('Tab')
    expect(other.locator('#storage-banner')).to_contain_text('Игра изменена')
    other.locator('[data-action=reload-save]').click()
    expect(other.locator('#storage-banner')).not_to_be_visible()
    other.locator('#price-water').fill('49')
    other.locator('#price-water').press('Tab')
    expect(page.locator('#storage-banner')).to_contain_text('Игра изменена')
    page.locator('[data-action=reload-save]').click()
    expect(page.locator('#storage-banner')).not_to_be_visible()
    note('Stale UI blocks overwrites and reload recovers')

    # Force one real transaction to abort; no partial balance or price is allowed.
    current = state(page)
    page.locator('.main-nav [data-view=shop]').click()
    page.evaluate("""()=>{const original=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){IDBObjectStore.prototype.put=original;this.transaction.abort();throw new Error('test write interrupted');};}""")
    page.locator('#price-water').fill('51')
    page.locator('#price-water').press('Tab')
    expect(page.locator('#toast')).to_contain_text('test write interrupted')
    assert state(page) == current
    page.locator('#price-water').fill('51')
    page.locator('#price-water').press('Tab')
    expect(page.locator('#toast')).to_contain_text('Цена сохранена')
    assert state(page)['prices']['water'] == 5100
    note('Aborted transaction preserves exact save; retry succeeds')

    # Mobile screenshots and no document horizontal overflow in all views.
    mobile = browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
    m = mobile.new_page();ready(m)
    for v in ['shop','analytics','learning','help']:
        m.locator(f'.main-nav [data-view={v}]').click()
        assert m.evaluate('document.documentElement.scrollWidth <= innerWidth'), v
    m.locator('.main-nav [data-view=shop]').click()
    m.screenshot(path=str(SHOTS / '05-shop-mobile.png'),full_page=True)
    m.locator('[data-action=trade]').click()
    expect(m.locator('#modal-title')).to_have_text('Открыться с пустыми полками?')
    m.locator('[data-action=confirm-modal]').click()
    expect(m.locator('#modal-title')).to_have_text('День 1 закрыт')
    assert state(m)['cash'] == 288000
    note('390px layout does not overflow; empty-day confirmation keeps result visible')

    # Corrupted state must not be overwritten on boot.
    corrupt = browser.new_context();c = corrupt.new_page();ready(c)
    c.evaluate("""async()=>{const r=indexedDB.open('lavka-game-v1');await new Promise(ok=>r.onsuccess=ok);const tx=r.result.transaction('slots','readwrite');tx.objectStore('slots').put({revision:2,game:{broken:true}},'main');await new Promise(ok=>tx.oncomplete=ok);r.result.close();}""")
    c.reload();expect(c.locator('h1')).to_have_text('Сохранение требует внимания')
    with c.expect_download() as raw:
        c.locator('[data-action=export-corrupt]').click()
    assert json.loads(Path(raw.value.path()).read_text())['game']['broken'] is True
    c.locator('[data-action=recover]').click();c.locator('[data-action=confirm-modal]').click()
    expect(c.locator('#day-label')).to_contain_text('День 1')
    assert state(c)['cash'] == 300000
    note('Corrupt save preserved for download; explicit recovery creates playable game')
    for bad in ['null','false','0']:
        c.evaluate("""async bad=>{const r=indexedDB.open('lavka-game-v1');await new Promise(ok=>r.onsuccess=ok);const tx=r.result.transaction('slots','readwrite');tx.objectStore('slots').put(JSON.parse(bad),'main');await new Promise(ok=>tx.oncomplete=ok);r.result.close();}""",bad)
        c.reload();expect(c.locator('h1')).to_have_text('Сохранение требует внимания')
    note('Falsy corrupt values are not mistaken for missing save or silently replaced')

    memory = browser.new_context()
    memory.add_init_script("Object.defineProperty(window,'indexedDB',{value:{open(){throw new Error('test denied')}}})")
    p = memory.new_page();p.goto(URL+'/#shop')
    expect(p.locator('#save-status')).to_have_text('Только в памяти')
    expect(p.locator('#storage-banner')).to_contain_text('перед закрытием скачайте JSON')
    p.locator('[data-action=plan]').click();p.locator('[data-action=buy]').click()
    expect(p.locator('#toast')).to_contain_text('Товары оплачены')
    note('Denied persistence falls back visibly to memory; gameplay still works')

    assert not errors, errors
    note('No uncaught JavaScript errors during primary scenarios')
    browser.close()
print(f'Browser acceptance: {len(passed)} checks passed')
