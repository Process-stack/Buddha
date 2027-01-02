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
| Opening screen and menu | `src/Hero.tsx`, film in `public/video`, aircraft photo in `public/photos` |
| Words | `src/App.tsx` |
| Colours and layout | `src/styles.css` |
| Flight times, airports, peaks | `src/data/flights.ts` |
| The camera journey and light for each stop | `src/lib/director.ts` |
| When each title fades in and out | `data-show` in `src/App.tsx` (four points along that stop, 0 to 1) |
| How long each stop lasts | the heights under "the journey" in `src/styles.css` |
| Renderer, bloom, vignette, tone mapping | `src/scene/BuddhaScene.tsx` |
| Propellers, lamps, landing gear | `src/scene/AtrAircraft.tsx` |
| Time of day: the clock in Nepal and the height of the sun over Kathmandu | `src/lib/clock.ts`; the light in each scene is `MOODS` in `src/lib/director.ts`. Add `?time=21:30` or `?time=night` to the address to see another time |
| Weather: Kathmandu now, from [Open-Meteo](https://open-meteo.com/) (CC BY 4.0), asked for every 15 minutes | `src/lib/weather.ts`; how much of it reaches each scene is `UNDER` in `src/lib/director.ts`, and falling rain and snow are in `src/Rain.tsx`. Add `?weather=clear`, `cloudy`, `rain`, `fog` or `snow` to the address to preview. With no internet the site keeps fair weather. The free service is for non-commercial use only, so a live airline site would need a paid plan |
| Tapping the plane: dots, and which part is under a finger | `src/scene/tap.ts`; the facts are `PARTS` in `src/App.tsx`; where the camera goes is `PARTS` in `src/lib/director.ts` |
| Sound: propellers, cabin and wind, made in the browser with no audio files | `src/lib/sound.ts` (`mixAt` sets what is heard where) |
| Smooth scrolling: how many pixels to draw | `src/lib/pace.ts` (add `?px=2` to the address to hold 2 million) |
| Still picture and restart if the graphics chip drops the scene | `src/scene/BuddhaScene.tsx`, `#rest` in `src/styles.css` |
| Mountains and sky | `src/scene/HimalayaTerrain.tsx`, `src/scene/world.ts` |
| Blender views of Everest, projected onto the live terrain | `src/scene/views.ts`, pictures in `public/views` |
| The landing at Pokhara that joins the clouds to the airport | `land()` in `src/lib/director.ts`; the cloud it sinks through is `#pass`, made with `scripts/cloud_pass.py`; tyre smoke and runway lights are in `src/scene/Tarmac.tsx` |
| Volume clouds | `src/scene/clouds.ts` |
| Cabin | `src/scene/Cabin.tsx` |
| "Pick your seat": which peaks each seat sees | `src/lib/seat.ts` (positions, heights, sight lines), `Seat` in `src/App.tsx` (the seat map), `seatShot` in `src/lib/director.ts` (the camera) |
| Apron and runway | `src/scene/Tarmac.tsx` |

## The journey

The opening film, then clouds, the aircraft at Pokhara, in through a cabin window, out on the mountain side, along the peaks to Everest, the propeller, a seat of your choice on any route, take-off into the sunrise, then the route map.

### How the seat view works

Every route is flown over real elevation data from Dhaulagiri to Kanchenjunga. For the chosen row, side and minute, `seat.ts` checks each named summit against the direction of the window, the ridges in between, the curve of the Earth, and the modelled wing and engines. It opens at the moment with the most mountain in view. Two things are assumptions to check with the airline: the cruising heights (`cruise` in `seat.ts`) and the 17 rows, taken from the 68-seat ATR 72-500. Heights are drawn a fifth taller than life (`TALL`). Distances are true. The range loads just after the page is ready, about 6 MB on a computer and 3 MB on a phone.

## Blender (tested on 4.5)

    blender -b blender/atr72_source.blend  -P blender/realistic_atr_shaders.py -- --save blender/atr72_lookdev.blend
    blender -b blender/atr72_lookdev.blend -P blender/bake_for_web.py

| Script | What it does |
| --- | --- |
| `realistic_atr_shaders.py` | Materials, golden-hour light, Cycles on the GPU if there is one, AgX, and a report of UV maps and missing images. Safe to run again. `--render out.png --apron` makes a still. |
| `bake_for_web.py` | Bakes base colour, normal and ORM, exports `exports/atr72_realistic.glb` and copies it to `public/models`. The mountains have their own script, below. |
| `render_sky_hdr.py` | Renders `public/hdri/himalaya_golden.hdr` from the apron at Pokhara. |
| `build_cabin.py`, then `export_cabin.py` | Models the cabin, bakes the sunrise into it and writes `public/models/cabin.glb`. |
| `mountain_detail.py annapurna everest range` | Plain Python, no Blender. Builds the mountain heights, surface and shadows in `public/terrain` from the survey data in `blender/data`. |
| `make_everest.sh` | Run `mountain_detail.py everest` first. Renders the Everest fly-past in Cycles: 31 views along the flight and one wide view for the aircraft section, about an hour and a half on two CPU cores. It runs `everest_mesh.py` (survey, rock and snow), `everest_views.py` (Blender) and `pack_everest.py` (haze and web pictures). Set `BPY` to a Python that has `bpy` 4.5. |
| `hero_range.py`, `everest_views.py --view 99 --part 0 --ppd 64 --samples 28 --golden`, `hero_clouds.py`, then `compose_hero.py` | Make the opening film at golden hour: Everest from the real terrain and a sea of cloud, as two films (`public/video/hero.mp4` wide, `hero_tall.mp4` for phones). Needs numpy, numba, scipy, Pillow, opencv, OpenEXR and ffmpeg. `compose_hero.py --still` makes only the pictures. Run `render_hero.py` first and add `--aircraft` to put the Blender aircraft in the film instead of the photograph. |
| `build_atr72.py` | Builds the aircraft and paints its livery. The outline, window spacing, flight deck panes, fin, engines and wheel pods were measured off a side photograph of 9N-AMD, in metres from the nose. Needs Pillow in Blender's Python. Skip it if you bring your own mesh. |

If you change the flight path in `everestPath()` in `src/scene/world.ts`, change `scripts/everest_path.mjs` too, run it, delete `public/views` and render again.

To use another ATR mesh, import it, name the moving parts as listed in `HERO` in `bake_for_web.py`, and run the same two commands.

## Before you show it

- Flight times are from the Civil Aviation Authority of Nepal schedule for 15 April to 30 June 2026. Update them.
- The paint follows the real fleet's colours and sweep. The dove emblem is Buddha Air's trademark and is not drawn on the 3D aircraft. Its tail and engines carry an original emblem instead: the skyline round Everest, worked out from the elevation data (`ridge_art` in `blender/build_atr72.py`). If Buddha Air supplies its official artwork, `paint_fin` and `paint_nac` in the same file are the places for it.
- The aircraft on the opening page is a photograph (`public/photos/aircraft.webp`, and a small copy). Get the photographer's permission, or Buddha Air's own picture, before the site goes public. To swap it, save another cut-out with a transparent background under the same names.
- Keep the credit lines in the footer. The elevation data licence requires them.

## Sources

- Timetable: caanepal.gov.np. Company facts: Buddha Air company profile 2024 and buddhaair.com. ATR 72-600: Online Khabar, September 2026.
- Aircraft facts: propeller, span and height from ATR's ATR 72-600 factsheet and SKYbrary; 70 seats from buddhaair.com (ATR 72-500); five cockpit screens and the front cargo and rear passenger doors from Airframer.
- Elevation: Copernicus DEM. Ground colour: NASA Blue Marble. Both resampled from grids in the public repository `aayushpoudel877-collab/hulaki`. West and east of Everest: NASA SRTM v2.1, public domain, from USGS.
- Boundary: nepal-geojson (MIT). three.js, React Three Fiber, drei (MIT), postprocessing (Zlib). Tailwind CSS (MIT), Lucide (ISC). Type: Inter, Playfair Display and Anek by Ek Type (all OFL).
- Rock and snow photographs: Poly Haven (CC0).

## Pictures for each light

The opening film and the sky pictures come in three sets: sunrise and sunset (`hero.mp4`, `golden.webp`), day (`_day`) and night (`_night`).

    python blender/compose_hero.py --look day        (or night)
    python scripts/sky_plate.py day                  (or dawn, night)
    python scripts/night_photo.py                    (the aircraft photograph by moonlight, with its windows lit)
