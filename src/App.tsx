import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AIRPORTS, WORDS, directFrom, nice } from './data/flights';
import { Hero, Nav } from './Hero';
import { Rain } from './Rain';
import { resolve, url } from './lib/assets';
import { getSky, suffix, watchSky } from './lib/clock';
import { ROWS, bestMoment, clockOf, gaze, getSeat, groundVersion, setSeat, sights, stretch, watchGround, watchSeat, type Seat as SeatT } from './lib/seat';
import { craft, getRoute, goTo, setRoute, subscribe, type Part } from './lib/store';

const BuddhaScene = lazy(() => import('./scene/BuddhaScene'));
const useRoute = () => useSyncExternalStore(subscribe, getRoute);
const ORDER = Object.keys(AIRPORTS);

/** If 3D cannot start, the words, times and phone number still work. */
class Guard extends Component<{ children: ReactNode }, { off: boolean }> {
  state = { off: false };
  static getDerivedStateFromError() { return { off: true }; }
  componentDidCatch(e: unknown) { console.error(e); document.body.classList.add('no3d', 'ready'); }
  render() { return this.state.off ? null : this.props.children; }
}

function Finder({ ink }: { ink?: boolean }) {
  const r = useRoute(), to = directFrom(r.from).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  return (
    <form className={ink ? 'finder ink' : 'finder'} onSubmit={(e) => e.preventDefault()}>
      <label>From <select value={r.from} onChange={(e) => setRoute(e.target.value, r.to === e.target.value ? r.from : r.to)}>{ORDER.map((c) => <option key={c} value={c}>{AIRPORTS[c].name}</option>)}</select></label>
      <button type="button" className="swap" onClick={() => setRoute(r.to, r.from)} aria-label="Swap from and to"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4 4-4-4 4-4" fill="none" stroke="currentColor" strokeWidth="2" /></svg></button>
      <label>To <select value={r.to} onChange={(e) => setRoute(r.from, e.target.value)}>{to.map((c) => <option key={c} value={c}>{AIRPORTS[c].name}</option>)}</select></label>
    </form>
  );
}

function Timetable() {
  const r = useRoute(), { f } = r;
  return (
    <div className="sheet">
      <h2 id="routes-h">The longest hop in Nepal is 70 minutes.</h2>
      <Finder ink />
      <p className="names"><span lang="ne">{r.a.ne}</span><span lang="ne">{r.b.ne}</span></p>
      <dl>
        <div><dt>Flight time</dt><dd>{nice(f.minutes)}</dd></div>
        <div><dt>Distance</dt><dd>{Math.round(r.km)} km</dd></div>
        <div><dt>Mountains</dt><dd>On your {r.side}</dd></div>
      </dl>
      {f.rows.length > 0 && <>
        <p className="times-head"><span>Leaves</span><span>Lands</span><span>Flight</span></p>
        <ol id="times" tabIndex={0} aria-label="Flight times">{f.rows.map((x) => <li key={x.n}><b>{x.dep}</b><span>{x.arr}</span><i>{x.n}</i></li>)}</ol>
      </>}
      <p className="note">{f.rows.length ? `${f.days ? `Flies ${f.days}.` : 'Every day.'} From the schedule published for 15 April to 30 June 2026. Check today’s times before you travel.` : 'Days and times for this route come from reservations: 01 5970900, open 7 am to 7 pm.'}</p>
    </div>
  );
}

/** Part, name, figure, what the figure is, and why it matters. Sources are in the README. */
const PARTS: [Exclude<Part, 'all'>, string, string, string, string][] = [
  ['deck', 'Flight deck', '5 screens', 'in front of two pilots', 'On the new ATR 72-600 they replace most of the older dials.'],
  ['props', 'Propellers', '3.93 m', 'across, with six blades each', 'That is about twice the height of a tall person. A turboprop engine turns each one.'],
  ['wing', 'Wing', '27.05 m', 'from tip to tip', 'It sits on top of the cabin, so you look down at the hills instead of along a wing.'],
  ['cabin', 'Cabin', '70 seats', 'on the ATR 72-500', 'There are two either side of the aisle, so nobody gets a middle seat.'],
  ['door', 'Door', 'At the back', 'is where you board', 'The wide door near the front is for bags and cargo.'],
  ['gear', 'Landing gear', '3 legs', 'fold away after take-off', 'The main wheels tuck into the pods on the belly, so nothing hangs under the wing.'],
  ['tail', 'Tail', '7.65 m', 'from the ground to the top', 'The tailplane rides high on the fin, clear of the air coming off the propellers.'],
];
function Aircraft() {
  const [open, setOpen] = useState<Part>('all'), [turn, setTurn] = useState(0), note = PARTS.find((p) => p[0] === open);
  const look = (p: Part) => { craft.part = craft.part === p ? 'all' : p; craft.turn = 0; setOpen(craft.part); setTurn(0); };
  useEffect(() => { // drag anywhere on the aircraft chapter to turn it; a tap goes to the part under it, and a tap on the sky goes back
    const el = document.querySelector<HTMLElement>('#aircraft')!, dots = [...document.querySelectorAll<HTMLElement>('.dot')]; let x0 = 0, y0 = 0, t0 = 0, at = 0, on = false, moved = false;
    const point = (p?: Part | null) => { el.classList.toggle('tap', !!p); dots.forEach((d) => d.classList.toggle('near', d.dataset.part === p)); };
    const down = (e: PointerEvent) => { on = true; moved = false; x0 = e.clientX; y0 = e.clientY; at = e.timeStamp; t0 = craft.turn; el.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => {
      if (!on) { if (e.pointerType === 'mouse') point(craft.pick?.(e.clientX, e.clientY)); return; }
      if (!moved && Math.hypot(e.clientX - x0, e.clientY - y0) < 7) return; if (!moved) { moved = true; point(); el.classList.add('drag'); }
      craft.turn = t0 + (e.clientX - x0) * 0.007; setTurn(((craft.turn * 180 / Math.PI + 540) % 360 + 360) % 360 - 180);
    };
    const end = () => { on = false; el.classList.remove('drag'); }, leave = () => point();
    const up = (e: PointerEvent) => { const tap = on && !moved && e.timeStamp - at < 600; end(); if (!tap || !craft.pick) return; const p = craft.pick(e.clientX, e.clientY) ?? 'all'; if (p !== craft.part) look(p); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && craft.part !== 'all') look('all'); };
    const all = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', end], ['pointerleave', leave]] as [string, EventListener][]; all.forEach(([n, f]) => el.addEventListener(n, f)); addEventListener('keydown', esc);
    return () => { all.forEach(([n, f]) => el.removeEventListener(n, f)); removeEventListener('keydown', esc); };
  }, []);
  return (
    <>
      <div id="dots" aria-hidden="true">{PARTS.map(([p, n]) => <button key={p} type="button" tabIndex={-1} className={open === p ? 'dot on' : 'dot'} data-part={p} onClick={() => look(p)}><span>{n}</span></button>)}</div>
      <section className="stop" data-in="aircraft" data-show="0.30 0.40 0.86 0.94" aria-labelledby="ac-h">
        <h2 id="ac-h">{note ? note[1] : 'Aircraft'}</h2>
        <p aria-live="polite">{note ? <><b className="fig">{note[2]}</b> {note[3]}. {note[4]}</> : 'Tap any part of the plane to fly to it. The newest is 9N-AOS, the first ATR 72-600 in Nepal, which joined the fleet in September 2026.'}</p>
        <div className="parts">
          {PARTS.map(([p, n]) => <button key={p} type="button" aria-pressed={open === p} onClick={() => look(p)}>{n}</button>)}
          <label>Turn <input type="range" min={-180} max={180} value={turn} onChange={(e) => { setTurn(+e.target.value); craft.turn = +e.target.value * Math.PI / 180; }} /></label>
        </div>
      </section>
    </>
  );
}

const list = (n: string[]) => (n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`);
/** Seventeen rows drawn with the mountains at the top, so the nose points the way you are flying. */
function SeatMap({ side, seat }: { side: 'left' | 'right'; seat: SeatT }) {
  const box = useRef<HTMLDivElement>(null), other = side === 'left' ? 'right' : 'left', rows = Array.from({ length: ROWS }, (_, i) => (side === 'left' ? ROWS - i : i + 1));
  useEffect(() => { const b = box.current, s = b?.querySelector<HTMLElement>('input:checked'); if (b && s) b.scrollLeft = s.offsetLeft - b.clientWidth / 2; }, [side, seat.row]);
  return (
    <div className="plan" ref={box}>
      <p className="peakside" aria-hidden="true"><span>Mountains</span><svg viewBox="0 0 120 12" preserveAspectRatio="none"><path d="M0 12 9 6l6 3L27 1l8 6 7-3 9 6 11-9 7 5 6-2 9 7L95 2l8 6 7-3 10 7z" /></svg></p>
      <div className={`hull ${side}`} role="radiogroup" aria-label="Seats">
        {([[side, false], [side, true], [other, true], [other, false]] as const).map(([z, aisle]) => (
          <div key={z + aisle} className={`line${z === side ? ' good' : ''}${aisle ? ' aisle' : ''}`}>
            {rows.map((n) => <input key={n} type="radio" name="seat" checked={seat.row === n && seat.side === z && seat.aisle === aisle} onChange={() => setSeat({ row: n, side: z, aisle })} aria-label={`Row ${n}, ${z} ${aisle ? 'aisle' : 'window'}`} title={`Row ${n}, ${z} ${aisle ? 'aisle' : 'window'}`} />)}
          </div>))}
      </div>
    </div>
  );
}
function Seat() {
  const r = useRoute(), seat = useSyncExternalStore(watchSeat, getSeat), v = useSyncExternalStore(watchGround, groundVersion), key = `${r.from}-${r.to}`;
  useEffect(() => { // a new route starts at its own best moment, on the mountain side
    setSeat({ side: r.side, at: null });
  }, [key, r.side]);
  const [lo, hi] = stretch(r), at = seat.at ?? bestMoment(r), see = useMemo(() => sights(r, seat, at), [r, seat, at, v]), min = clockOf(r, at), wrong = seat.side !== r.side;
  useEffect(() => { // drag to turn your head
    const el = document.querySelector<HTMLElement>('#seat')!; let x0 = 0, y0 = 0, a = 0, b = 0, on = false; const cap = (x: number, m: number) => Math.max(-m, Math.min(m, x));
    const down = (e: PointerEvent) => { on = true; x0 = e.clientX; y0 = e.clientY; a = gaze.yaw; b = gaze.pitch; el.setPointerCapture(e.pointerId); el.classList.add('drag'); }, move = (e: PointerEvent) => { if (!on) return; const z = getSeat().side === 'left' ? -1 : 1, k = 0.9 / innerWidth; gaze.yaw = cap(a + (e.clientX - x0) * k * z, 0.5); if (e.pointerType === 'mouse') gaze.pitch = cap(b + (e.clientY - y0) * k, 0.16); }, end = () => { on = false; el.classList.remove('drag'); };
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    return () => { el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); };
  }, []);
  const names = see.slice(0, 3).map((q) => q.peak.name), near = see.slice(0, 3).sort((a, b) => a.km - b.km)[0], place = `Row ${seat.row}, ${seat.side} ${seat.aisle ? 'aisle' : 'window'}.`, when = `About ${min} minute${min === 1 ? '' : 's'} after take-off`;
  return (
    <section className="stop seat" data-in="seat" data-show="0.10 0.18 0.84 0.90" aria-labelledby="se-h">
      <div className="say">
        <h2 id="se-h">Pick your seat.</h2>
        <p aria-live="polite"><b>{place}</b> {names.length ? `${when} you see ${list(names)}${seat.aisle ? ' past your neighbour' : ''}. ${names.length > 1 ? `${near.peak.name} is` : 'It is'} ${Math.round(near.km)} km away.`
          : wrong ? 'This side looks south over the hills. The mountains are across the aisle.' : seat.aisle ? 'From the aisle, the wall and wing hide the big peaks just now. The window seat shows more.' : seat.row > 3 && seat.row < 13 ? 'The wing or engine covers the big peaks just now. Try row 13 or further back.' : 'Nearer ridges hide the big peaks just now. Move the time along.'}</p>
        {wrong && <button type="button" className="switch" onClick={() => setSeat({ side: r.side, aisle: false })}>Move to the {r.side} window</button>}
      </div>
      <div className="pick">
        <Finder />
        <SeatMap side={r.side} seat={seat} />
        <label className="when"><span>Time in the air</span><input type="range" min={0} max={100} value={Math.round((at - lo) / (hi - lo) * 100)} aria-valuetext={`${min} minutes after take-off`} onChange={(e) => setSeat({ at: lo + (hi - lo) * +e.target.value / 100 })} /><output>{min} min</output></label>
      </div>
    </section>
  );
}

export default function App() {
  const r = useRoute(), n = r.f.rows.length;
  useEffect(() => { if (location.hash) document.querySelector(location.hash)?.scrollIntoView(); }, []);
  const set = suffix(useSyncExternalStore(watchSky, getSky).look);
  return (
    <>
      <a className="skip" href="#routes">Skip to flight times</a>
      <div className="backdrop"><Guard><Suspense fallback={null}><BuddhaScene /></Suspense></Guard></div>
      <p className="sr" aria-live="polite">{`${r.a.name} to ${r.b.name}, ${nice(r.f.minutes)}. Sit on the ${r.side}.`}</p>
      <Nav />
      <picture id="plate" aria-hidden="true"><source media="(max-aspect-ratio: 1/1)" srcSet={resolve(url(`/sky/golden${set}_tall.webp`))} /><img src={resolve(url(`/sky/golden${set}.webp`))} alt="" /></picture>
      <div id="veil" aria-hidden="true" />
      <Rain />
      <div id="progress" aria-hidden="true"><i /></div>
      <main id="top">
        <Hero route={r} />
        <div id="journey" />
        {/* The words sit still over the picture; the empty sections below give the camera its distance. */}
        <div className="stops">
          <div id="shade" aria-hidden="true" />
          <p className="cue" data-in="sky" data-show="-1 -0.5 0.05 0.16">Scroll to start the flight</p>
          <p className="wordmark" aria-hidden="true" data-in="arrive" data-show="0.34 0.46 0.66 0.78">Buddha Air</p>
          <section className="stop" data-in="cabin" data-show="0.26 0.36 0.70 0.79" aria-labelledby="ca-h">
            <h2 id="ca-h">Sit on the {r.side}.</h2>
            <p>{`${r.a.name} to ${r.b.name} flies ${r.compass}, which keeps the Himalaya on your ${r.side} ${Math.abs(((r.bearing + 90) % 180) - 90) < 45 ? 'most of the way' : 'the whole way'}.`}</p>
            <Finder />
            <a className="go" href="#seat">See the view from your seat</a>
          </section>
          <section className="stop" data-in="everest" data-show="0.05 0.10 0.18 0.23" aria-labelledby="ev-h">
            <h2 id="ev-h">Everest</h2>
            <p>The flight leaves Kathmandu at 06:15 and is back on the ground at 07:15. Everyone gets a window seat, and the summit passes 32 kilometres from the glass.</p>
          </section>
          <div id="peaks" aria-hidden="true" />
          <p id="passing" aria-hidden="true" />
          <p className="sr">On the way you pass Gauri Shankar, Cho Oyu, Nuptse, Everest at 8,848.86 metres, Lhotse, Ama Dablam and Makalu.</p>
          <Aircraft />
          <Seat />
          <section className="stop" data-in="takeoff" data-show="0.56 0.70 0.93 1" aria-labelledby="to-h">
            <h2 id="to-h">Take off</h2>
            <p>{`${r.a.name} to ${r.b.name} takes ${nice(r.f.minutes)}. ${n ? r.f.days ? `It flies ${r.f.days}.` : `${WORDS[n]} leave${n === 1 ? 's' : ''} every day.` : ''}`}</p>
            <a className="go" href="#routes">See flight times</a>
          </section>
        </div>
        <div id="sky-run" /><div id="arrive" /><div id="cabin" /><div id="everest" /><div id="aircraft" /><div id="seat" /><div id="takeoff" />
        <section id="routes" aria-labelledby="routes-h">
          <div className="sticky">
            <div id="pins" aria-label="Airports. Choose one to fly there.">{ORDER.map((c) => <button key={c} type="button" data-c={c} className={`pin${c === r.from || c === r.to ? ' on' : ''}`} aria-pressed={c === r.to} onClick={() => goTo(c)}>{AIRPORTS[c].name}</button>)}</div>
            <Timetable />
          </div>
        </section>
        <section id="company" aria-labelledby="co-h">
          <div className="co-top">
            <h2 id="co-h">Flying Nepal since 1997.</h2>
            <ol className="years">
              <li><b>1997</b><span>First flight in October, on a Beechcraft 1900D.</span></li>
              <li><b>2010</b><span>The first ATR 72-500 arrives. First flight abroad, to Paro in Bhutan.</span></li>
              <li><b>2012</b><span>A closed-door maintenance hangar opens at Tribhuvan International Airport.</span></li>
              <li><b>2024</b><span>23.6 million passengers carried by September.</span></li>
              <li><b>2026</b><span>Nepal’s first ATR 72-600 enters service.</span></li>
            </ol>
          </div>
          <div className="call">
            <div><h2>Book by phone</h2><a className="tel" href="tel:+97715970900">01 5970900</a><p>Reservations answer from 7 am to 7 pm, every day.</p></div>
            <address>
              <p>Buddha Air<br />Jawalakhel, Lalitpur, Nepal</p>
              <p>Head office <a href="tel:+97715421015">+977 1 5421015</a><br /><a href="mailto:buddhaair@buddhaair.com">buddhaair@buddhaair.com</a></p>
              <p><a href="https://www.buddhaair.com">Book online at buddhaair.com</a></p>
            </address>
          </div>
          <footer>
            <p>Concept design by Process Shrestha, <a href="mailto:sucprostha@gmail.com">sucprostha@gmail.com</a>. This is not the official Buddha Air website.</p>
            <p>Mountains: contains modified Copernicus DEM data, © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA; all rights reserved. SRTM elevation: NASA/USGS. Ground colour: NASA Blue Marble. Vertical scale is exaggerated.</p>
            <p>Seat views are worked out from the same elevation data, with flying heights we have assumed. They leave out cloud and rain, and rows can differ between aircraft.</p>
            <p>Weather in Kathmandu: <a href="https://open-meteo.com/">Open-Meteo</a>, CC BY 4.0. It comes from weather models, so it can differ from the sky outside.</p>
          </footer>
        </section>
      </main>
    </>
  );
}
