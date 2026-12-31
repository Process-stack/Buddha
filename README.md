# Buddha Air concept site

An unofficial concept by Process Shrestha. React Three Fiber on the front, Blender behind it.

## Run it

Needs Node 20 or newer. In VS Code: `Terminal > Run Task > Install`, then `Ctrl+Shift+B`. Or:

    npm install
    npm run dev

`npm run offline` makes `Buddha Air 3D.html`, one file that opens with a double-click.

Add `?q=low` or `?q=high` to the address to force the light or full version. Phones get the light one.

## Where things are

| Change | File |
| --- | --- |
| Opening screen and menu | `src/Hero.tsx` |
| Words | `src/App.tsx` |
| Colours and layout | `src/styles.css` |
| Flight times, airports, peaks | `src/data/flights.ts` |
| The camera journey and light for each stop | `src/lib/director.ts` |
| When each title fades in and out | `data-show` in `src/App.tsx` (four points along that stop, 0 to 1) |
| How long each stop lasts | the heights under "the journey" in `src/styles.css` |
| Renderer, bloom, vignette, tone mapping | `src/scene/BuddhaScene.tsx` |
| Propellers, lamps, landing gear | `src/scene/AtrAircraft.tsx` |
| Mountains and sky | `src/scene/HimalayaTerrain.tsx`, `src/scene/world.ts` |
| Volume clouds | `src/scene/clouds.ts` |
| Cabin | `src/scene/Cabin.tsx` |
| Apron and runway | `src/scene/Tarmac.tsx` |

## The journey

The opening film, then clouds, the aircraft at Pokhara, in through a cabin window, out on the mountain side, along the peaks to Everest, the propeller, take-off into the sunrise, then the route map.

## Blender (tested on 4.5)

    blender -b blender/atr72_source.blend  -P blender/realistic_atr_shaders.py -- --save blender/atr72_lookdev.blend
    blender -b blender/atr72_lookdev.blend -P blender/bake_for_web.py

| Script | What it does |
| --- | --- |
| `realistic_atr_shaders.py` | Materials, golden-hour light, Cycles on the GPU if there is one, AgX, and a report of UV maps and missing images. Safe to run again. `--render out.png --apron` makes a still. |
| `bake_for_web.py` | Bakes base colour, normal and ORM, exports `exports/atr72_realistic.glb` and copies it to `public/models`. The mountains have their own script, below. |
| `render_sky_hdr.py` | Renders `public/hdri/himalaya_golden.hdr` from the apron at Pokhara. |
| `build_cabin.py`, then `export_cabin.py` | Models the cabin, bakes the sunrise into it and writes `public/models/cabin.glb`. |
| `mountain_detail.py annapurna everest` | Plain Python, no Blender. Builds the mountain heights, surface and shadows in `public/terrain` from the survey data in `blender/data`. |
| `render_hero.py`, `cloud_volumes.py`, then `compose_hero.py` | Make the opening film, `public/video/hero.mp4`. The last two are plain Python and need ffmpeg. |
| `build_atr72.py` | Builds the aircraft and paints its livery. Needs Pillow in Blender's Python. Skip it if you bring your own mesh. |

To use another ATR mesh, import it, name the moving parts as listed in `HERO` in `bake_for_web.py`, and run the same two commands.

## Before you show it

- Flight times are from the Civil Aviation Authority of Nepal schedule for 15 April to 30 June 2026. Update them.
- The livery is a simplified stand-in. The official logo is not used.
- Keep the credit lines in the footer. The elevation data licence requires them.

## Sources

- Timetable: caanepal.gov.np. Company facts: Buddha Air company profile 2024 and buddhaair.com. ATR 72-600: Online Khabar, September 2026.
- Elevation: Copernicus DEM. Ground colour: NASA Blue Marble. Both resampled from grids in the public repository `aayushpoudel877-collab/hulaki`.
- Boundary: nepal-geojson (MIT). three.js, React Three Fiber, drei (MIT), postprocessing (Zlib). Tailwind CSS (MIT), Lucide (ISC). Type: Inter (OFL) and Anek by Ek Type (OFL).
- Rock and snow photographs: Poly Haven (CC0).
