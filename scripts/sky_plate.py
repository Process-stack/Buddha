"""Takes the pictures in public/sky from the site itself, so they match the live scene exactly: one pair for sunrise and sunset, one for day, one for night.

    npm run build && npx vite preview --port 4173      then, in another window:      python scripts/sky_plate.py
Needs playwright and Pillow. Run it again after changing sky() in src/lib/director.ts or the light in MOODS.golden. To redo one light only, add its name: dawn, day or night."""
import io, os, sys
from PIL import Image
from playwright.sync_api import sync_playwright
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'sky')
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    for name, w, h, q, d, light in [(f'golden{s}{t}', w, h, 'high', d, light) for light, s in (('dawn', ''), ('day', '_day'), ('night', '_night')) if len(sys.argv) < 2 or light in sys.argv for t, w, h, d in (('', 2880, 1260, 1), ('_tall', 430, 932, 2))]:
        g = b.new_page(viewport={'width': w, 'height': h}, device_scale_factor=d); g.set_default_timeout(400000); g.goto(f'http://localhost:4173/?still&q={q}&time={light}&px=3.7'); g.wait_for_function('window.__ready')
        g.add_style_tag(content='header,main,.stops,#plate,#veil,#progress{visibility:hidden!important}.stops *{visibility:hidden!important}')
        g.evaluate("()=>{const o=s=>document.querySelector(s).getBoundingClientRect().top+scrollY,S=o('#sky-run');scrollTo({top:S+(o('#arrive')-S)*.66,behavior:'instant'})}"); g.wait_for_timeout(25000)
        im = Image.open(io.BytesIO(g.screenshot(timeout=400000))).convert('RGB'); im.save(os.path.join(OUT, name + '.webp'), quality=88, method=6); print(name, im.size, os.path.getsize(os.path.join(OUT, name + '.webp')) // 1024, 'KB', flush=True); g.close()
    b.close()
