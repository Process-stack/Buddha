import { Component, Suspense, lazy, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AIRPORTS, WORDS, directFrom, nice } from './data/flights';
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

function Finder({ ink, cta }: { ink?: boolean; cta?: boolean }) {
  const r = useRoute(), to = directFrom(r.from).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  return (
    <form className={ink ? 'finder ink' : 'finder'} onSubmit={(e) => e.preventDefault()}>
      <label>From <select value={r.from} onChange={(e) => setRoute(e.target.value, r.to === e.target.value ? r.from : r.to)}>{ORDER.map((c) => <option key={c} value={c}>{AIRPORTS[c].name}</option>)}</select></label>
      <button type="button" className="swap" onClick={() => setRoute(r.to, r.from)} aria-label="Swap from and to"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4 4-4-4 4-4" fill="none" stroke="currentColor" strokeWidth="2" /></svg></button>
      <label>To <select value={r.to} onChange={(e) => setRoute(r.from, e.target.value)}>{to.map((c) => <option key={c} value={c}>{AIRPORTS[c].name}</option>)}</select></label>
      {cta && <a className="go" href="#routes">See flight times</a>}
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

const PARTS: [Part, string, string][] = [
  ['wing', 'Wing', 'It sits on top of the cabin, so you look down at the hills instead of along a wing.'],
  ['props', 'Propellers', 'Two turboprops with six blades each. Each propeller is 3.93 metres across.'],
  ['cabin', 'Cabin', 'Two seats either side of the aisle. There is no middle seat.'],
  ['gear', 'Landing gear', 'The main wheels fold into the pods on the belly, so nothing hangs under the wing.'],
  ['tail', 'Tail', 'The tailplane rides high on the fin, clear of the air coming off the propellers.'],
];
function Aircraft() {
  const [open, setOpen] = useState<Part>('all'), [turn, setTurn] = useState(0);
  const look = (p: Part) => { const n = open === p ? 'all' : p; setOpen(n); craft.part = n; craft.turn = 0; setTurn(0); };
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('.craft')) return; const el = e.currentTarget, x0 = e.clientX, t0 = craft.turn; el.setPointerCapture(e.pointerId); el.classList.add('drag');
    const move = (m: PointerEvent) => { craft.turn = t0 + (m.clientX - x0) * 0.007; setTurn(((craft.turn * 180 / Math.PI + 540) % 360 + 360) % 360 - 180); };
    const end = () => { el.classList.remove('drag'); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  };
  return (
    <section id="aircraft" aria-labelledby="ac-h">
      <div className="sticky" id="craft-stage" onPointerDown={drag}>
        <div className="craft">
          <h2 id="ac-h">Every flight is an ATR.</h2>
          <p>The newest is 9N-AOS, the first ATR 72-600 in Nepal. It joined the fleet in September 2026.</p>
          <ul className="parts">{PARTS.map(([p, n, t]) => <li key={p}><button type="button" aria-expanded={open === p} onClick={() => look(p)}>{n}</button>{open === p && <p>{t}</p>}</li>)}</ul>
          <label className="turn">Turn the aircraft <input type="range" min={-180} max={180} value={turn} onChange={(e) => { setTurn(+e.target.value); craft.turn = +e.target.value * Math.PI / 180; }} /></label>
        </div>
      </div>
    </section>
  );
}

export default function App() {
  const r = useRoute(), n = r.f.rows.length;
  useEffect(() => { if (location.hash) document.querySelector(location.hash)?.scrollIntoView(); }, []);
  return (
    <>
      <a className="skip" href="#routes">Skip to flight times</a>
      <div className="backdrop"><Guard><Suspense fallback={null}><BuddhaScene /></Suspense></Guard></div>
      <p className="sr" aria-live="polite">{`${r.a.name} to ${r.b.name}, ${nice(r.f.minutes)}. Sit on the ${r.side}.`}</p>
      <header>
        <a className="mark" href="#top">Buddha Air <small>concept design</small></a>
        <nav aria-label="Main"><a href="#routes">Routes</a><a href="#everest">Everest flight</a><a href="#aircraft">Aircraft</a><a href="#company">Contact</a></nav>
      </header>
      <main id="top">
        <section className="hero">
          <h1>Sit on the {r.side}.</h1>
          <div className="hero-foot">
            <p id="lede">{`${r.a.name} to ${r.b.name} flies ${r.compass}, which keeps the Himalaya on your ${r.side}.`}</p>
            <Finder cta />
          </div>
        </section>
        <section id="climb" aria-label="In the air">
          <div className="sticky"><p>{nice(r.f.minutes)} in the air.<br />{n ? r.f.days ? 'Three days a week.' : `${WORDS[n]} every day.` : `${Math.round(r.km)} kilometres.`}</p></div>
        </section>
        <section id="routes" aria-labelledby="routes-h">
          <div className="sticky">
            <div id="pins" aria-label="Airports. Choose one to fly there.">{ORDER.map((c) => <button key={c} type="button" data-c={c} className={`pin${c === r.from || c === r.to ? ' on' : ''}`} aria-pressed={c === r.to} onClick={() => goTo(c)}>{AIRPORTS[c].name}</button>)}</div>
            <Timetable />
          </div>
        </section>
        <section id="everest" aria-labelledby="ev-h">
          <div className="wall">
            <h2 id="ev-h">See Everest before breakfast.</h2>
            <div className="wall-text">
              <p>The Everest Experience leaves Kathmandu at 06:15 and is back on the ground at 07:15. Everyone gets a window seat.</p>
              <p>At its closest the summit is 32 kilometres from the glass. You go home with a certificate that has your name on it.</p>
            </div>
          </div>
          <div id="view">
            <div className="sticky">
              <div className="cabin"><div id="hole"><i /></div></div>
              <p id="wall-note">Scroll to lean into the window.</p>
              <div id="peaks" aria-hidden="true" />
              <p id="passing" />
              <p className="sr">On the way you pass Langtang Lirung, Shishapangma, Gauri Shankar, Cho Oyu, Nuptse, Everest at 8,848.86 metres, Lhotse, Ama Dablam and Makalu.</p>
            </div>
          </div>
        </section>
        <Aircraft />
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
            <p>Mountains: contains modified Copernicus DEM data, © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA; all rights reserved. Ground colour: NASA Blue Marble. Vertical scale is exaggerated.</p>
          </footer>
        </section>
      </main>
    </>
  );
}
