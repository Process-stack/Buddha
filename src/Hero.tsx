import { useEffect, useRef, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { nice } from './data/flights';
import { resolve, url } from './lib/assets';
import type { Route } from './data/flights';

export const LINKS = [['Start', '#top'], ['Cabin', '#cabin'], ['Everest', '#everest'], ['Aircraft', '#aircraft'], ['Your seat', '#seat'], ['Flight times', '#routes'], ['Contact', '#company']] as const;

/** Site navigation. Dark on the pale opening and the white pages, white over the 3D journey (see .light in styles.css). */
export function Nav() {
  const [open, setOpen] = useState(false);
  useEffect(() => { const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false); addEventListener('keydown', esc); return () => removeEventListener('keydown', esc); }, []);
  return (
    <header className="fixed inset-x-0 top-0 z-20 text-white transition-colors">
      <div className="relative mx-auto flex max-w-7xl items-center justify-between px-6 py-5 lg:px-8 lg:py-6">
        <a href="#top" className="text-2xl font-semibold tracking-tight whitespace-nowrap">Buddha Air <span className="ml-1 text-sm font-medium tracking-normal opacity-75">concept design</span></a>
        <nav aria-label="Main" className="hidden items-center gap-8 lg:flex">
          {LINKS.map(([n, h]) => <a key={h} href={h} className="font-medium transition-colors hover:opacity-70">{n}</a>)}
        </nav>
        <button type="button" className="-mr-2 p-2 lg:hidden" aria-expanded={open} aria-controls="menu" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>{open ? <X size={26} /> : <Menu size={26} />}</button>
        {open && (
          <nav id="menu" aria-label="Main" className="absolute inset-x-4 top-full rounded-2xl bg-white/95 p-3 text-gray-900 shadow-xl backdrop-blur lg:hidden">
            {LINKS.map(([n, h]) => <a key={h} href={h} onClick={() => setOpen(false)} className="block rounded-lg px-4 py-3 text-lg font-medium transition-colors hover:bg-gray-100">{n}</a>)}
          </nav>
        )}
      </div>
    </header>
  );
}

/** The opening screen: our own ATR 72-600, rendered in Blender, over a pale sky. Scrolling lifts it away into the 3D journey. */
export function Hero({ route }: { route: Route }) {
  const video = useRef<HTMLVideoElement>(null), copy = useRef<HTMLDivElement>(null), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => { // rest the film once it has scrolled away
    const v = video.current!, see = new IntersectionObserver(([e]) => { if (e.isIntersecting && !still) void v.play().catch(() => {}); else v.pause(); }); see.observe(v);
    // The words fade before they reach the menu.
    const words = copy.current!, fade = () => { const a = Math.min(1, Math.max(0, 1 - scrollY / Math.max(60, words.offsetTop * 0.9 - 30))); words.style.opacity = String(a); words.style.visibility = a ? 'visible' : 'hidden'; };
    fade(); addEventListener('scroll', fade, { passive: true }); return () => { see.disconnect(); removeEventListener('scroll', fade); };
  }, [still]);
  return (
    <section id="hero" className="relative z-[4] h-screen overflow-hidden bg-gray-50 text-center" aria-labelledby="hero-h">
      <video ref={video} className="absolute inset-0 h-full w-full object-cover object-[60%_100%] md:object-bottom" src={resolve(url('/video/hero.mp4'))} poster={resolve(url('/video/hero.webp'))} autoPlay={!still} muted loop playsInline preload="auto" aria-hidden="true" />
      <div className="relative flex h-full flex-col">
        <div className="flex flex-1 items-center justify-center px-6">
          <div ref={copy} className="-mt-72 md:-mt-80 [@media(max-height:860px)]:-mt-56 [@media(max-height:720px)]:-mt-48">
            <p className="mb-4 text-sm font-semibold tracking-wider text-gray-600 uppercase [@media(max-height:720px)]:hidden">Flying Nepal since 1997</p>
            <h1 id="hero-h" className="text-6xl leading-none font-normal tracking-tighter md:text-7xl lg:text-8xl">
              <span className="block text-gray-500">Mountains.</span>
              <span className="-mt-3 block text-[#202A36]">Included.</span>
            </h1>
            <p className="mx-auto mt-5 mb-6 max-w-2xl text-lg text-balance text-gray-600 md:text-xl">{route.a.name} to {route.b.name} in {nice(route.f.minutes)}, with the Himalaya at your window.</p>
            <div className="flex justify-center gap-4">
              <a href="#journey" className="rounded-full bg-gray-300 px-4 py-2 font-medium text-gray-800 transition-colors hover:bg-gray-400">Discover</a>
              <a href="https://www.buddhaair.com" className="rounded-full bg-[#202A36] px-4 py-2 font-medium text-white transition-colors hover:bg-[#1a2229]">Book now</a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
