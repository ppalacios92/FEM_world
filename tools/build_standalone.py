#!/usr/bin/env python3
import re
import base64
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'src'
DIST = ROOT / 'dist'
DIST.mkdir(parents=True, exist_ok=True)

html = (SRC / 'index.html').read_text(encoding='utf-8')
css = (SRC / 'styles.css').read_text(encoding='utf-8')
js = (SRC / 'js' / 'main.js').read_text(encoding='utf-8')

def inline_font(match):
    rel = match.group(1)
    font_path = SRC / rel
    b64 = base64.b64encode(font_path.read_bytes()).decode('ascii')
    return f'url("data:font/woff2;base64,{b64}")'

css_inlined = re.sub(r'url\("(assets/fonts/[^"]+\.woff2)"\)', inline_font, css)
html = re.sub(r'<link rel="stylesheet" href="\./styles\.css">', '<style>\n' + css_inlined + '\n</style>', html)
html = re.sub(r'<script src="\./js/main\.js"></script>', '<script>\n' + js + '\n</script>', html)

out = DIST / 'FEM_World_Standalone_fixed.rebuilt.html'
out.write_text(html, encoding='utf-8')
print(f'Built: {out}')
