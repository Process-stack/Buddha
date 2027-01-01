export interface Quality { low: boolean; dpr: [number, number]; still: boolean; /** Set by ?px=1.5 (millions of pixels) to hold one sharpness. */ pixels?: number }
const q = new URLSearchParams(location.search);
const mobile = innerWidth < 860 || /Mobi|Android/i.test(navigator.userAgent) || (navigator.hardwareConcurrency ?? 8) <= 4 && innerWidth < 1100;
/** Add ?q=low or ?q=high to the address to force one, and ?still to freeze idle motion. */
export const quality: Quality = {
  low: q.get('q') === 'low' || (mobile && q.get('q') !== 'high'),
  dpr: [1, 2],
  pixels: Number(q.get('px')) * 1e6 || undefined,
  still: matchMedia('(prefers-reduced-motion: reduce)').matches || q.has('still'),
};
