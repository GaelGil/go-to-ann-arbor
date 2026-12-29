#!/usr/bin/env python3
"""Build one city package using its own manifest and build entry point."""
import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORLD_ROOT = ROOT / 'Assets' / 'Worlds'
CATALOG_BUILDER = Path(__file__).with_name('build-world-catalog.py')


def world_manifest(world_id):
    path = WORLD_ROOT / world_id / 'world.json'
    if not path.is_file():
        available = ', '.join(sorted(path.parent.name for path in WORLD_ROOT.glob('*/world.json')))
        raise SystemExit(f'Unknown world {world_id!r}. Available worlds: {available}')
    manifest = json.loads(path.read_text())
    if manifest.get('id') != world_id:
        raise SystemExit(f'{path}: id must match its folder name')
    return path, manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('world', nargs='?', help='city package id')
    parser.add_argument('--list', action='store_true', help='list available city package ids')
    args, forwarded = parser.parse_known_args()
    if args.list:
        print('\n'.join(sorted(path.parent.name for path in WORLD_ROOT.glob('*/world.json'))))
        return
    if not args.world:
        parser.error('world is required (or use --list)')
    manifest_path, manifest = world_manifest(args.world)
    entry = manifest.get('build', {}).get('entry')
    if not isinstance(entry, str):
        raise SystemExit(f'{manifest_path}: build.entry is required')
    builder = manifest_path.parent / entry
    if not builder.is_file():
        raise SystemExit(f'{manifest_path}: build entry does not exist: {entry}')
    subprocess.run([sys.executable, str(builder), *forwarded], check=True, cwd=ROOT)
    subprocess.run([sys.executable, str(CATALOG_BUILDER)], check=True, cwd=ROOT)


if __name__ == '__main__':
    main()
