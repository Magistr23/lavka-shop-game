"""Optional Windows end-to-end launcher check. No real user folders are altered.
--package <ready.zip>: extract exact delivery, prove cached startup with unusable download URL.
--download: fresh source copy, exclude installed Node and perform actual official download.
"""
import argparse,json,os,shutil,subprocess,time,uuid,zipfile
from pathlib import Path
import requests
from playwright.sync_api import sync_playwright,expect

parser=argparse.ArgumentParser();parser.add_argument('--package');parser.add_argument('--download',action='store_true');parser.add_argument('--port',type=int,default=4200)
args=parser.parse_args()
if os.name!='nt':raise SystemExit('Windows test only')
root=Path(__file__).resolve().parents[1]
testdir=root/'.local/oneclick-tests'/('Game with spaces '+uuid.uuid4().hex)
testdir.mkdir(parents=True)
if args.package:
    with zipfile.ZipFile(args.package) as archive:archive.extractall(testdir)
    game=testdir/'lavka-shop-game'
    manifest=game/'scripts/runtime.json'
    data=json.loads(manifest.read_text(encoding='utf-8-sig'))
    # Test fixture only: cached startup must never attempt this unusable download.
    for spec in data['platforms'].values():spec['url']='https://nodejs.org/dist/v0.0.0/node-v0.0.0-win-x64.zip'
    manifest.write_text(json.dumps(data),encoding='utf-8')
elif args.download:
    game=testdir/'source'
    shutil.copytree(root,game,ignore=shutil.ignore_patterns('.git','.local','node_modules','artifacts*','__pycache__'))
else:raise SystemExit('Choose --package or --download')

logfile=testdir/'launcher.log'
with logfile.open('w',encoding='utf-8') as log:
    command=[os.environ['COMSPEC'],'/d','/c',str(game/'Play.cmd'),'-NoOpen','-Portable','-Port',str(args.port)]
    process=subprocess.Popen(command,cwd=game,stdout=log,stderr=log)
    try:
        url=f'http://127.0.0.1:{args.port}'
        ready=False
        for i in range(150):
            if process.poll() is not None:break
            try:
                if requests.get(url+'/__lavka_health',timeout=.5).json().get('app')=='lavka-shop-game':ready=True;break
            except requests.RequestException:pass
            time.sleep(1)
        assert ready,logfile.read_text(encoding='utf-8',errors='replace')
        # A concurrent click must reuse a verified game server, not bind another process.
        again=subprocess.run(command,cwd=game,capture_output=True,timeout=10)
        assert again.returncode==0,again.stdout
        with sync_playwright() as pw:
            browser=pw.chromium.launch();page=browser.new_page();page.goto(url)
            page.get_by_role('button',name='Начать первый день',exact=True).click()
            page.locator('[data-action=plan]').click();page.locator('[data-action=buy]').click()
            expect(page.locator('#toast')).to_contain_text('Товары оплачены')
            page.locator('[data-action=trade]').click();expect(page.locator('#modal-title')).to_have_text('День 1 закрыт')
            browser.close()
        print('PASS: actual Play.cmd, portable runtime, spaced path, repeat launch, playable game',flush=True)
    finally:
        if process.poll() is None:subprocess.run(['taskkill','/PID',str(process.pid),'/T','/F'],capture_output=True)
