import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowDown, ChevronDown, Menu, Volume2, VolumeX, X } from 'lucide-react';
import { nice } from './data/flights';
import { resolve, url } from './lib/assets';
import { canPlay, setSound, soundOn, watchSound } from './lib/sound';
import type { Route } from './data/flights';
import { getSky, setChoice, suffix, watchSky, type Choice } from './lib/clock';
import { getWeather, setWeather, watchWeather, type WeatherChoice } from './lib/weather';

export const LINKS = [['Start', '#top'], ['Cabin', '#cabin'], ['Everest', '#everest'], ['Aircraft', '#aircraft'], ['Your seat', '#seat'], ['Flight times', '#routes'], ['Contact', '#company']] as const;

/** Propellers, cabin and wind, following the scroll. Silent until pressed. */
function Sound() {
  const on = useSyncExternalStore(watchSound, soundOn); if (!canPlay) return null;
  return <button type="button" className="sound" aria-pressed={on} aria-label="Sound" title={on ? 'Turn sound off' : 'Turn sound on'} onClick={() => setSound(!on)}>{on ? <Volume2 size={22} aria-hidden="true" /> : <VolumeX size={22} aria-hidden="true" />}<span aria-hidden="true">{on ? 'Sound on' : 'Sound off'}</span></button>;
}

/** Site navigation. White over the opening film and the 3D journey, dark over the map and the white pages (see .light in styles.css). */
export function Nav() {
  const [open, setOpen] = useState(false);
  useEffect(() => { const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false); addEventListener('keydown', esc); return () => removeEventListener('keydown', esc); }, []);
  return (
    <header className="fixed inset-x-0 top-0 z-20 text-white transition-colors">
      <div className="bar relative flex items-center justify-between py-5 lg:py-6">
        <a href="#top" className="text-2xl leading-none font-semibold tracking-tight whitespace-nowrap">Buddha Air <span className="max-[379px]:mt-1 max-[379px]:ml-0 max-[379px]:block ml-1 text-sm font-medium tracking-normal opacity-75">concept design</span></a>
        <nav aria-label="Main" className="hidden items-center gap-6 whitespace-nowrap lg:flex xl:gap-8">
          {LINKS.map(([n, h]) => <a key={h} href={h} className="font-medium transition-colors hover:opacity-70">{n}</a>)}
        </nav>
        <div className="flex items-center gap-2 xl:gap-5"><Sound />
        <p className="book hidden items-center gap-5 xl:flex"><a href="https://www.buddhaair.com">Book flight</a><a className="pill" href="mailto:buddhaair@buddhaair.com">Enquire</a></p>
        <button type="button" className="-mr-2 p-2 lg:hidden" aria-expanded={open} aria-controls="menu" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>{open ? <X size={26} /> : <Menu size={26} />}</button></div>
        {open && (
          <nav id="menu" aria-label="Main" className="absolute inset-x-4 top-full rounded-2xl bg-white/95 p-3 text-gray-900 shadow-xl backdrop-blur lg:hidden">
            {LINKS.map(([n, h]) => <a key={h} href={h} onClick={() => setOpen(false)} className="block rounded-lg px-4 py-3 text-lg font-medium transition-colors hover:bg-gray-100">{n}</a>)}
          </nav>
        )}
      </div>
    </header>
  );
}

const WEATHERS: [WeatherChoice, string][] = [['now', 'Kathmandu now'], ['clear', 'Clear'], ['cloudy', 'Cloudy'], ['rain', 'Rain'], ['fog', 'Fog'], ['snow', 'Snow']];
/** Kathmandu’s weather, which the site follows. Choosing another kind shows the site as it looks then. */
function WeatherPick() {
  const w = useSyncExternalStore(watchWeather, getWeather), real = w.choice === 'now' && w.live;
  return (
    <label className="clock"><span>{real ? <>{w.temp !== undefined && <b>{w.temp}° </b>}{w.say}<i> in Kathmandu</i></> : w.choice === 'now' ? 'Weather' : <>Showing <b>{w.say}</b></>}</span>
      <ChevronDown size={16} aria-hidden="true" /><select aria-label="Weather on the site" value={w.choice} onChange={(e) => setWeather(e.target.value as WeatherChoice)}>{WEATHERS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
  );
}
const CHOICES: [Choice, string][] = [['now', 'Nepal time now'], ['dawn', 'Sunrise'], ['day', 'Day'], ['dusk', 'Sunset'], ['night', 'Night']], SAY = { dawn: 'sunrise', day: 'daytime', dusk: 'sunset', night: 'night' };
/** The time in Nepal, which sets the light on the whole site. Choosing another light shows the site as it looks then. */
function Clock() {
  const sky = useSyncExternalStore(watchSky, getSky);
  return (
    <label className="clock"><span>{sky.choice === 'now' ? <><b>{sky.time}</b> in Nepal, {SAY[sky.look]}</> : <>Showing <b>{SAY[sky.look]}</b></>}</span>
      <ChevronDown size={16} aria-hidden="true" /><select aria-label="Light on the site" value={sky.choice} onChange={(e) => setChoice(e.target.value as Choice)}>{CHOICES.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
  );
}

/** The opening screen: a photograph of a Buddha Air ATR (public/photos) over a film of Everest at golden hour, rendered in Blender from the real terrain. Scrolling lifts it away into the 3D journey. */
export function Hero({ route }: { route: Route }) {
  const video = useRef<HTMLVideoElement>(null), copy = useRef<HTMLDivElement>(null), mist = useRef<HTMLDivElement>(null), still = matchMedia('(prefers-reduced-motion: reduce)').matches, [tall, setTall] = useState(() => matchMedia('(max-aspect-ratio: 4/5)').matches), sky = useSyncExternalStore(watchSky, getSky), set = suffix(sky.look), film = `hero${set}${tall ? '_tall' : ''}`, photo = set === '_night' ? 'aircraft_night' : 'aircraft';
  useEffect(() => { const q = matchMedia('(max-aspect-ratio: 4/5)'), f = () => setTall(q.matches); q.addEventListener('change', f); return () => q.removeEventListener('change', f); }, []);
  useEffect(() => { // rest the film once it has scrolled away
    const v = video.current!, see = new IntersectionObserver(([e]) => { if (e.isIntersecting && !still) void v.play().catch(() => {}); else v.pause(); }); see.observe(v);
    // The words fade before they reach the menu.
    const words = copy.current!, fade = () => { const a = Math.min(1, Math.max(0, 1 - scrollY / Math.max(60, words.offsetTop * 0.9 - 30))); words.style.opacity = String(a); words.style.visibility = a ? 'visible' : 'hidden'; mist.current!.style.opacity = String(Math.min(1, scrollY / (innerHeight * 0.3))); }; // and mist gathers along the lower edge, so it melts into the live clouds
    fade(); addEventListener('scroll', fade, { passive: true }); return () => { see.disconnect(); removeEventListener('scroll', fade); };
  }, [still, film]);
  return (
    <section id="hero" className="relative z-[4] h-screen overflow-hidden text-white" aria-labelledby="hero-h">
      <video key={film} ref={video} className="absolute inset-0 h-full w-full object-cover" src={resolve(url(`/video/${film}.mp4`))} poster={resolve(url(`/video/${film}.webp`))} autoPlay={!still} muted loop playsInline preload="auto" aria-hidden="true" />
      <div className="murk" aria-hidden="true" />
      <div className="dusk" aria-hidden="true" />
      <img className="ship" src={resolve(url(`/photos/${photo}.webp`))} srcSet={`${resolve(url(`/photos/${photo}_s.webp`))} 1300w, ${resolve(url(`/photos/${photo}.webp`))} 2600w`} sizes="(max-aspect-ratio: 4/5) 100vw, 62vw" width={2600} height={758} alt="A Buddha Air ATR 72 climbing away" fetchPriority="high" />
      <div ref={mist} className="mist" aria-hidden="true" />
      <div className="now"><WeatherPick /><Clock /></div>
      <div ref={copy} className="words">
        <p className="since">Flying Nepal since 1997</p>
        <h1 id="hero-h">Mountains.<br />Included.</h1>
        <p className="lead">{route.a.name} to {route.b.name} in {nice(route.f.minutes)}, with the Himalaya at your window.</p>
        <p className="acts"><a className="pill" href="https://www.buddhaair.com">Book now</a><a href="#journey">Discover <ArrowDown size={18} aria-hidden="true" /></a></p>
      </div>
    </section>
  );
}
