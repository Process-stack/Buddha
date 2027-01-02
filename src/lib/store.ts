import { FLIGHTS, directFrom, routeInfo, type Route } from '../data/flights';

// The chosen route, shared by the page and the 3D scene.
let route: Route = routeInfo('PKR', 'KTM');
let since = 0;
const watchers = new Set<() => void>();
export const getRoute = () => route;
/** performance.now() when the route last changed, used to draw the new line on the map. */
export const routeSince = () => since;
export const subscribe = (f: () => void) => { watchers.add(f); return () => void watchers.delete(f); };
export function setRoute(from: string, to: string) {
  if (!FLIGHTS[`${from}-${to}`]) to = directFrom(from).includes('KTM') ? 'KTM' : directFrom(from)[0];
  route = routeInfo(from, to); since = performance.now(); watchers.forEach((f) => f());
}
export const goTo = (c: string) => {
  const from = route.from; if (c === from) return;
  if (FLIGHTS[`${from}-${c}`]) setRoute(from, c); else if (FLIGHTS[`KTM-${c}`]) setRoute('KTM', c); else setRoute(c, 'KTM');
};

// Which part of the aircraft is being looked at, and how far it has been turned by hand.
export type Part = 'all' | 'deck' | 'wing' | 'props' | 'cabin' | 'door' | 'tail' | 'gear';
export const craft: { part: Part; turn: number; /** Which part is under this point on the page. Set by the 3D scene. */ pick?: (x: number, y: number) => Part | null } = { part: 'all', turn: 0 };
