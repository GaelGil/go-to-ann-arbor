#!/usr/bin/env python3
"""Run the existing Ann Arbor data builder against its city package."""
import argparse
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
WORLD_ID = 'ann-arbor'


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--refresh', action='store_true', help='accepted for a consistent city-build interface')
    parser.add_argument('--skip-terrain', action='store_true')
    args = parser.parse_args()
    if args.refresh:
        print('Ann Arbor sources are refreshed by the existing fetch tools; rebuilding local data.')
    environment = os.environ.copy()
    environment['CITY_RUNTIME_ROOT'] = str(ROOT / 'Web/worlds' / WORLD_ID)
    if args.skip_terrain:
        environment['SKIP_ELEVATION'] = '1'
    subprocess.run([sys.executable, str(Path(__file__).with_name('build-geodata.py')), str(ROOT)], check=True, cwd=ROOT, env=environment)


if __name__ == '__main__':
    main()
