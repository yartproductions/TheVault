#!/usr/bin/env python3
"""Money page: the tax jar, running costs, eBay float and next buy fill before payouts unlock; payouts split
equally and are logged; Ship safe checklist on sold items. Runs the Vault in local mode with sample books.
Run: python3 tests/money.py   (needs playwright + Chrome)"""
import sys, os, json, shutil, tempfile, threading, functools, http.server
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent
ok = []
def check(n, c, d=''):
    ok.append(bool(c)); print(('PASS ' if c else 'FAIL ') + n + (f'  [{d}]' if d and not c else ''))
site = Path(tempfile.mkdtemp()); shutil.copy(ROOT / 'index.html', site / 'index.html')
for f in ['sw.js', 'manifest.webmanifest']: shutil.copy(ROOT / f, site / f)
shutil.copytree(ROOT / 'icons', site / 'icons')
(site / 'config.js').write_text("window.VAULT_CONFIG={photos:'firestore',firebase:null,test:true};")
H = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(site)); H.log_message = lambda *a: None
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{srv.server_address[1]}/'
D = '2026-11-20'
tx = lambda c, amt, cat, desc='': {'code': c, 'date': D, 'desc': desc or cat, 'amount': amt, 'category': cat, 'method': 'Card', 'by': 'o1', 'payee': '', 'ref': '', 'link': '', 'tags': '', 'notes': ''}
store = {
  'meta/settings': {'owners': {'o1': 'Jon', 'o2': 'Alex'}, 'bins': ['A-01'], 'feePct': 13.25, 'shipFlat': 15, 'buyerPaysShipping': True, 'riskPct': 3, 'autoLock': 0, 'shopify': {'mode': 'export'},
                    'money': {'recurring': [{'id': 'r1', 'name': 'eBay store', 'amount': 27.95, 'every': 'month', 'next': '2026-11-01', 'category': 'Software & subscriptions'},
                                            {'id': 'r2', 'name': 'NJ LLC report', 'amount': 75, 'every': 'year', 'next': '2027-06-30', 'category': 'Taxes & filing'}], 'llcMonth': 6, 'people': 'Jon, Alex, Sam'}},
  'items/VR-00001': {'code': 'VR-00001', 'title': 'iPhone 13 128GB', 'category': 'Smartphone', 'status': 'sold', 'cost': 300, 'resale': 520, 'serial': '356789012345678', 'acquired': '2026-11-01',
                     'sale': {'code': 'SL-00001', 'channel': 'eBay', 'date': D, 'price': 500, 'fees': 65, 'ship': 0, 'buyer': 'b1', 'order': '1'}},
  'items/VR-00002': {'code': 'VR-00002', 'title': 'AirPods Pro', 'category': 'Audio', 'status': 'sold', 'cost': 100, 'resale': 210, 'serial': 'GX7ABC', 'acquired': '2026-11-01',
                     'sale': {'code': 'SL-00002', 'channel': 'eBay', 'date': D, 'price': 200, 'fees': 26, 'ship': 0, 'buyer': 'b2', 'order': '2'}},
  'txs/TX-00001': tx('TX-00001', 2000, 'Owner funding'), 'txs/TX-00002': tx('TX-00002', -1200, 'Inventory acquisition'),
  'txs/TX-00003': tx('TX-00003', 435, 'Sales'), 'txs/TX-00004': tx('TX-00004', 174, 'Sales'), 'txs/TX-00005': tx('TX-00005', -40, 'Supplies')}
SEED = "if(!localStorage.getItem('ov.store.v1')){localStorage.setItem('ov.store.v1',%s);localStorage.setItem('ov.pins',JSON.stringify({o1:{hash:'x'},o2:{hash:'y'}}));}sessionStorage.setItem('ov.owner','o1');" % json.dumps(json.dumps(store))
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
    ctx = b.new_context(viewport={'width': 1280, 'height': 1100}, timezone_id='America/New_York')
    ctx.route('https://**', lambda r: r.abort())
    pg = ctx.new_page(); pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.clock.set_fixed_time('2026-11-29T12:00:00-05:00')
    pg.add_init_script(SEED)
    pg.goto(url + '#/money'); pg.wait_for_timeout(1200)
    st = pg.evaluate("__vault.moneyState()")
    check('cash = everything in the books ($1,369)', abs(st['cash'] - 1369) < .01, st['cash'])
    check('profit = sales after fees − item costs − running costs ($609 − $400 − $40 = $169)', abs(st['profit'] - 169) < .01, st['profit'])
    b0 = {x['key']: x for x in st['buckets']}
    check('tax jar = 30% of profit ($50.70), filled first', abs(b0['tax']['need'] - 50.7) < .01 and b0['tax']['full'], b0['tax'])
    check('running costs = 3 × ($27.95 + $75/12) = $102.60', abs(b0['run']['need'] - 102.6) < .01 and b0['run']['full'], b0['run'])
    check('eBay float gets the rest ($1,215.70 of $5,000)', abs(b0['float']['have'] - 1215.7) < .01 and not b0['float']['full'], b0['float'])
    t = pg.inner_text('main')
    check('payouts are locked, with what’s left to go', st['locked'] and 'Payouts locked' in t and '$3,784' in t, t[:300])
    check('a next-buy budget of $0 is “not set”, not full', not b0['acq']['full'])
    check('the eBay store cost shows as due with a Log it button', pg.locator('[data-act="moneyLogDue"]').count() == 1)
    check('deadlines: the next one is the Jan 15 estimated taxes, then Jan 20 sales tax', 'Estimated taxes · Q4' in t and 'ST-50' in t, t[t.find('Coming up'):][:300])
    pg.screenshot(path='/tmp/vault-money-locked.png', full_page=True)
    # lower the targets so everything fills, then pay out
    for k, v in [('floatMin', '300'), ('floatTarget', '500'), ('acqBudget', '200')]:
        pg.fill(f'#mf-{k}', v); pg.press(f'#mf-{k}', 'Tab'); pg.wait_for_timeout(150)
    pg.wait_for_timeout(300); st = pg.evaluate("__vault.moneyState()")
    check('with every bucket full, the rest is withdrawable ($1,369 − $853.30 = $515.70)', not st['locked'] and abs(st['withdrawable'] - 515.7) < .01, st)
    pg.click('[data-act="moneyPayout"]'); pg.wait_for_timeout(200); pg.locator('.modal .btn.pri, [data-act="mOk"]').first.click(); pg.wait_for_timeout(600)
    pays = pg.evaluate("Object.values(__vault.S.txs).filter(t=>t.category==='Owner payout').map(t=>[t.payee,t.amount])")
    check('pay out splits it 3 ways and logs each in Bookkeeping', sorted(pays) == sorted([['Jon', -171.9], ['Alex', -171.9], ['Sam', -171.9]]), pays)
    st = pg.evaluate("__vault.moneyState()")
    check('after paying out, nothing is withdrawable and profit is unchanged', st['withdrawable'] < .01 and abs(st['profit'] - 169) < .01, st)
    pg.screenshot(path='/tmp/vault-money-paid.png', full_page=True)
    # log the due running cost
    pg.click('[data-act="moneyLogDue"]'); pg.wait_for_timeout(500)
    st2 = pg.evaluate("[__vault.moneyCfg().recurring[0].next, Object.values(__vault.S.txs).some(t=>t.desc==='eBay store'&&t.amount===-27.95)]")
    check('Log it books the cost and moves it to next month', st2 == ['2026-12-01', True], st2)
    # dashboard strip
    pg.goto(url + '#/dashboard'); pg.wait_for_timeout(600)
    check('the dashboard shows the money line and the next deadline', 'Next deadline' in pg.inner_text('main'))
    # ship safe on a sold $500 item
    pg.goto(url + '#/item/VR-00001'); pg.wait_for_timeout(700)
    t = pg.inner_text('main')
    check('Ship safe: UPS + signature and declared value on a $500 item', 'Ship UPS with signature required' in t and 'declared value' in t and '356789012345678' in t, t[t.find('Ship safe'):][:300])
    pg.click('[data-act="shipCheck"][data-k="sig"]'); pg.wait_for_timeout(300)
    check('ticking a step saves it without wiping the rest of the sale', pg.evaluate("__vault.S.items['VR-00001'].sale.checks.sig===true && __vault.S.items['VR-00001'].sale.price===500 && __vault.S.items['VR-00001'].sale.code==='SL-00001'"))
    pg.fill('#if-sale-returnSerial', '111111111111111'); pg.press('#if-sale-returnSerial', 'Tab'); pg.wait_for_timeout(400)
    check('a returned serial that doesn’t match is flagged, with what to do', 'Doesn’t match what you shipped' in pg.inner_text('main'))
    check('…and editing one sale field keeps the others', pg.evaluate("__vault.S.items['VR-00001'].sale.price===500 && __vault.S.items['VR-00001'].sale.checks.sig===true"))
    pg.screenshot(path='/tmp/vault-shipsafe.png', full_page=True)
    pg.goto(url + '#/item/VR-00002'); pg.wait_for_timeout(500)
    t = pg.inner_text('main')
    check('a $200 item: signature too (over $150)', 'signature' in t)
    # computers keep the sidebar; phones get the top bar + tab bar instead
    check('on a computer: the sidebar shows and the phone bars don’t', pg.locator('.side').is_visible() and not pg.locator('.tabbar').is_visible())
    pg.set_viewport_size({'width': 390, 'height': 844}); pg.goto(url + '#/dashboard'); pg.wait_for_timeout(500)
    check('on a phone: tab bar + top bar, no sidebar, nothing wider than the screen', pg.locator('.tabbar').is_visible() and pg.locator('.ptop').is_visible() and not pg.locator('.side').is_visible() and pg.evaluate('document.documentElement.scrollWidth') <= 390)
    pg.click('.tabbar a[href="#/more"]'); pg.wait_for_timeout(400)
    check('More lists the rest: Master Vault, Market, Customers, Bookkeeping, Activity, Settings', all(x in pg.inner_text('main') for x in ['Master Vault', 'Market', 'Customer Vault', 'Bookkeeping', 'Activity', 'Settings']))
    pg.click('.morerow[href="#/books"]'); pg.wait_for_timeout(400)
    check('…and opens them', 'Bookkeeping' in pg.inner_text('main'))
    # Home Screen install + notifications panel
    check('installable: manifest, Home Screen icon and full-screen tags', pg.locator('link[rel="manifest"]').count() == 1 and pg.locator('link[rel="apple-touch-icon"]').count() == 1 and pg.locator('meta[name="apple-mobile-web-app-capable"]').count() == 1)
    man = pg.evaluate("fetch('manifest.webmanifest').then(r=>r.json())")
    check('the manifest opens full screen with the Vault icon', man['display'] == 'standalone' and man['short_name'] == 'Vault' and len(man['icons']) == 2, man)
    pg.goto(url + '#/money'); pg.wait_for_timeout(500)
    check('Money shows the Notifications panel (local mode explains it needs live sync)', 'Notifications' in pg.inner_text('main') and 'live sync' in pg.inner_text('main'))
    check('no page errors', not errors, errors)
    b.close()
srv.shutdown(); print(f'\n{sum(ok)}/{len(ok)} passed'); sys.exit(0 if all(ok) else 1)
