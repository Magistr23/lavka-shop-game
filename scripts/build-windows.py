"""Developer packaging only; players need neither Python nor Git.
Builds committed source + exactly two verified Node files, never all of .local.
"""
import argparse,hashlib,io,json,subprocess,zipfile
from pathlib import Path
parser=argparse.ArgumentParser()
parser.add_argument('--output',required=True)
parser.add_argument('--arch',choices=['x64','arm64'],default='x64')
args=parser.parse_args()
root=Path(__file__).resolve().parents[1]
spec=json.loads((root/'scripts/runtime.json').read_text(encoding='utf-8-sig'))['platforms'][args.arch]
runtime=root/'.local/runtime'/spec['folder']
exe=(runtime/'node.exe').read_bytes()
if hashlib.sha256(exe).hexdigest()!=spec['exeSha256']:
    raise SystemExit('Runtime hash mismatch; package not created')
license_text=(runtime/'LICENSE').read_bytes()
source=zipfile.ZipFile(io.BytesIO(subprocess.check_output(['git','archive','--format=zip','HEAD'],cwd=root)))
output=Path(args.output).resolve()
if output.is_relative_to(runtime) or output==root:
    raise SystemExit('Choose an output path outside runtime')
output.parent.mkdir(parents=True,exist_ok=True)
with zipfile.ZipFile(output,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as target:
    for item in source.infolist():
        target.writestr('lavka-shop-game/'+item.filename,source.read(item))
    for name,data in [('node.exe',exe),('LICENSE',license_text)]:
        target.writestr('lavka-shop-game/.local/runtime/'+spec['folder']+'/'+name,data)
print('Windows '+args.arch+' package:',output,'bytes:',output.stat().st_size)
