import { geometry } from './geometry';
import type { Bundle, Card, GameState, PublicState, Resource } from './types';
import { RESOURCES } from './types';

export const LIMITS = { trail: 15, cabin: 5, lodge: 4 };
export const BANK_SIZE = 19;
export const HAND_LIMIT = 7;
export const MIN_LONGEST = 5;
export const MIN_WARDENS = 3;

export const bundle = (b: Partial<Bundle> = {}): Bundle => ({
  timber: 0, clay: 0, fleece: 0, berries: 0, iron: 0, ...b,
});

export const COSTS = {
  trail: bundle({ timber: 1, clay: 1 }),
  cabin: bundle({ timber: 1, clay: 1, fleece: 1, berries: 1 }),
  lodge: bundle({ berries: 2, iron: 3 }),
  card: bundle({ fleece: 1, berries: 1, iron: 1 }),
};

export const DECK: Record<Card, number> = { warden: 14, tale: 5, trailblazing: 2, harvest: 2, market: 2 };

export const total = (b: Bundle) => RESOURCES.reduce((n, r) => n + b[r], 0);
export const covers = (have: Bundle, need: Bundle) => RESOURCES.every((r) => have[r] >= need[r]);

export function pieces(s: PublicState, p: number) {
  const built = Object.values(s.buildings).filter((b) => b.p === p);
  const lodge = built.filter((b) => b.kind === 'lodge').length;
  return { trail: Object.values(s.trails).filter((o) => o === p).length, cabin: built.length - lodge, lodge };
}

export function legalCabins(s: PublicState, p: number): number[] {
  const g = geometry(s.mapId);
  const setup = s.phase === 'setupCabin';
  if (!setup && pieces(s, p).cabin >= LIMITS.cabin) return [];
  return g.vertices
    .filter((v) => !s.buildings[v.id] && v.near.every((n) => !s.buildings[n]))
    .filter((v) => setup || v.edges.some((e) => s.trails[e] === p))
    .map((v) => v.id);
}

export function legalTrails(s: PublicState, p: number): number[] {
  const g = geometry(s.mapId);
  if (pieces(s, p).trail >= LIMITS.trail) return [];
  if (s.phase === 'setupTrail') {
    return g.vertices[s.setupVertex!].edges.filter((e) => s.trails[e] === undefined);
  }
  const connects = (v: number) => {
    const b = s.buildings[v];
    if (b) return b.p === p;
    return g.vertices[v].edges.some((e) => s.trails[e] === p);
  };
  return g.edges.filter((e) => s.trails[e.id] === undefined && (connects(e.a) || connects(e.b))).map((e) => e.id);
}

export function legalLodges(s: PublicState, p: number): number[] {
  if (pieces(s, p).lodge >= LIMITS.lodge) return [];
  return Object.entries(s.buildings)
    .filter(([, b]) => b.p === p && b.kind === 'cabin')
    .map(([v]) => Number(v));
}

/** How many of `give` the bank wants for one other resource. */
export function bankRate(s: PublicState, p: number, give: Resource): number {
  const g = geometry(s.mapId);
  let rate = 4;
  for (const h of s.harbors) {
    const e = g.edges[h.edge];
    if (s.buildings[e.a]?.p !== p && s.buildings[e.b]?.p !== p) continue;
    if (h.kind === give) return 2;
    if (h.kind === 'any') rate = 3;
  }
  return rate;
}

/** Longest unbroken run of trails; rival buildings cut it. */
export function trailLength(s: PublicState, p: number): number {
  const g = geometry(s.mapId);
  const mine = Object.keys(s.trails).map(Number).filter((e) => s.trails[e] === p);
  const used = new Set<number>();
  const walk = (v: number): number => {
    let best = 0;
    for (const e of g.vertices[v].edges) {
      if (s.trails[e] !== p || used.has(e)) continue;
      const next = g.edges[e].a === v ? g.edges[e].b : g.edges[e].a;
      const blocked = s.buildings[next] && s.buildings[next].p !== p;
      used.add(e);
      best = Math.max(best, 1 + (blocked ? 0 : walk(next)));
      used.delete(e);
    }
    return best;
  };
  const ends = new Set(mine.flatMap((e) => [g.edges[e].a, g.edges[e].b]));
  return Math.max(0, ...[...ends].map(walk));
}

export function publicPoints(s: PublicState, p: number): number {
  const { cabin, lodge } = pieces(s, p);
  return cabin + lodge * 2 + (s.longest?.p === p ? 2 : 0) + (s.warden?.p === p ? 2 : 0);
}

export function truePoints(s: GameState, p: number): number {
  const pl = s.players[p];
  return publicPoints(s, p) + [...pl.cards, ...pl.fresh].filter((c) => c === 'tale').length;
}
