#!/usr/bin/env python3
"""One command builds and installs a reproducible world pack."""
import argparse, json, os, shutil, subprocess, sys, urllib.request
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
DEPS=('shapely==2.1.2','numpy==2.2.6','pillow==11.3.0')

def ensure_dependencies():
    try: import shapely, numpy, PIL; return
    except ImportError: pass
    uv=shutil.which('uv')
    if not uv: raise SystemExit('This build needs uv (https://docs.astral.sh/uv/) or shapely, numpy and Pillow installed.')
    if os.environ.get('SF_WORLD_UV'): raise SystemExit('The geospatial build dependencies could not be loaded.')
    os.environ['SF_WORLD_UV']='1'; os.execvpe(uv,[uv,'run',*(item for dep in DEPS for item in ('--with',dep)),'python3',__file__,*sys.argv[1:]],os.environ)

def download(url,path):
    if path.exists(): return
    path.parent.mkdir(parents=True,exist_ok=True); request=urllib.request.Request(url,headers={'User-Agent':'GoToSFWorldBuilder/1.0'})
    try:
        with urllib.request.urlopen(request,timeout=120) as response, path.open('wb') as out: shutil.copyfileobj(response,out)
    except Exception:
        subprocess.run(['curl','-fsSL','--retry','4','-o',str(path),url],check=True)

def main():
    parser=argparse.ArgumentParser(); parser.add_argument('world',choices=['san-francisco']); parser.add_argument('--refresh',action='store_true'); parser.add_argument('--baseline'); parser.add_argument('--skip-terrain',action='store_true')
    args=parser.parse_args(); ensure_dependencies()
    manifest_path=ROOT/'Assets/Worlds'/f'{args.world}.json'; manifest=json.loads(manifest_path.read_text())
    cache=ROOT/'.lamp/reference/worlds'/args.world; work=ROOT/'.build/worlds'/args.world
    generated_baseline=work/'upstream/cities'/manifest['upstream']['city']; requested_baseline=Path(args.baseline).resolve() if args.baseline else None
    baseline=requested_baseline if requested_baseline and requested_baseline.joinpath('city-geodata.js').exists() else generated_baseline
    if requested_baseline and baseline != requested_baseline:
        print(f'Baseline pack not found at {requested_baseline}; using the generated baseline cache.')
    if not baseline.joinpath('city-geodata.js').exists() or args.refresh and not requested_baseline:
        checkout=work/'upstream'; builder=checkout/manifest['upstream']['builder']; commit=manifest['upstream']['commit']
        download(f"{manifest['upstream']['repository']}/raw/{commit}/{manifest['upstream']['builder']}",builder)
        subprocess.run([sys.executable,str(builder),'--city',manifest['upstream']['city']],check=True,cwd=checkout)
        baseline=generated_baseline
    if not baseline.joinpath('city-geodata.js').exists(): raise SystemExit(f'Baseline pack not found: {baseline}')
    stage=work/'stage'; shutil.rmtree(stage,ignore_errors=True); shutil.copytree(baseline,stage)
    command=[sys.executable,str(ROOT/'Assets/Tools/build-sf-data.py'),'--manifest',str(manifest_path),'--output',str(stage),'--cache',str(cache)]
    if args.refresh: command.append('--refresh')
    if args.skip_terrain: command.append('--skip-terrain')
    subprocess.run(command,check=True,cwd=ROOT)
    install=work/'install'; shutil.rmtree(install,ignore_errors=True); (install/'js').mkdir(parents=True)
    for name in ('city-geodata.js','building-geodata.bin.gz','tree-geodata.bin.gz'): shutil.copy2(stage/name,install/'js'/name)
    shutil.copytree(stage/'data',install/'data')
    shutil.copy2(stage/'world-build.json',install/'world-build.json')
    destination=ROOT/'Web/worlds'/args.world; backup=destination.with_name(destination.name+'.previous')
    shutil.rmtree(backup,ignore_errors=True)
    try:
        if destination.exists(): destination.replace(backup)
        install.replace(destination)
    except Exception:
        if backup.exists() and not destination.exists(): backup.replace(destination)
        raise
    shutil.rmtree(backup,ignore_errors=True)
    print(f'Installed {args.world} in {destination.relative_to(ROOT)}')
if __name__=='__main__': main()
