#!/usr/bin/env python3
"""Stamp ?v=<version> on index.html's own script and style links so a deploy is never served from a stale cache.
vehicles.js passes the same version on to the 3D models and vehicle textures it loads.

    python3 scripts/stamp.py            version = short hash of HEAD (run just before committing a deploy)
    python3 scripts/stamp.py dev123     any other value, e.g. while testing locally
"""
import os, re, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ver = sys.argv[1] if len(sys.argv) > 1 else subprocess.check_output(['git', 'rev-parse', '--short', 'HEAD'], cwd=ROOT, text=True).strip()
p = os.path.join(ROOT, 'index.html')
html = open(p).read()
new, n = re.subn(r'((?:src|href)="(?!https?:)[^"?]+\.(?:js|css))(?:\?v=[^"]*)?"', rf'\1?v={ver}"', html)
open(p, 'w').write(new)
print(f'stamped {n} links with v={ver}')
