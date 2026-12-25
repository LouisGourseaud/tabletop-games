import { apply, newGame } from '../src/game/engine';
import { geometry } from '../src/game/geometry';
import { BANK_SIZE, COSTS, bankRate, bundle, covers, legalCabins, legalLodges, legalTrails, total } from '../src/game/rules';
import type { Action, Bundle, GameState, Resource, Rng } from '../src/game/types';
import { RESOURCES } from '../src/game/types';

export function seeded(seed: number): Rng {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const seats = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: `c${i}` }));

const pips = (s: GameState, v: number) =>
  geometry(s.mapId).vertices[v].hexes.reduce((n, h) => n + (s.tokens[h] ? 6 - Math.abs(7 - s.tokens[h]!) : 0), 0);

/** A simple but purposeful player, good enough to finish games. */
export function decide(s: GameState, rng: Rng): [number, Action] {
  const owing = Object.keys(s.owed)[0];
  if (s.phase === 'discard') {
    const p = Number(owing);
    const cards = bundle();
    for (let n = s.owed[p]; n > 0; n--) {
      const r = [...RESOURCES].sort((a, b) => s.players[p].res[b] - cards[b] - (s.players[p].res[a] - cards[a]))[0];
      cards[r]++;
    }
    return [p, { type: 'discard', cards }];
  }
  const p = s.turn;
  const me = s.players[p];
  const any = <T,>(a: T[]) => a[Math.floor(rng() * a.length)];
  const best = (vs: number[]) => [...vs].sort((a, b) => pips(s, b) - pips(s, a))[0];
  const trails = legalTrails(s, p);
  switch (s.phase) {
    case 'setupCabin': return [p, { type: 'cabin', vertex: best(legalCabins(s, p)) }];
    case 'setupTrail': return [p, { type: 'trail', edge: any(trails) }];
    case 'frost': {
      const hexes = geometry(s.mapId).hexes.filter((h) => h.id !== s.frost);
      const rival = hexes.filter((h) => h.corners.some((v) => s.buildings[v] && s.buildings[v].p !== p));
      return [p, { type: 'frost', hex: any(rival.length ? rival : hexes).id }];
    }
    case 'steal': return [p, { type: 'steal', player: any(s.victims) }];
    default:
  }
  if (s.freeTrails && trails.length) return [p, { type: 'trail', edge: any(trails) }];
  if (!s.cardPlayed) {
    if (me.cards.includes('warden')) return [p, { type: 'playCard', card: 'warden' }];
    if (me.cards.includes('trailblazing') && trails.length) return [p, { type: 'playCard', card: 'trailblazing' }];
    if (me.cards.includes('market')) return [p, { type: 'playCard', card: 'market', pick: any([...RESOURCES]) }];
    if (me.cards.includes('harvest') && s.bank.iron && s.bank.berries)
      return [p, { type: 'playCard', card: 'harvest', picks: ['iron', 'berries'] }];
  }
  if (s.phase === 'roll') return [p, { type: 'roll' }];

  const lodges = legalLodges(s, p);
  const cabins = legalCabins(s, p);
  if (lodges.length && covers(me.res, COSTS.lodge)) return [p, { type: 'lodge', vertex: best(lodges) }];
  if (cabins.length && covers(me.res, COSTS.cabin)) return [p, { type: 'cabin', vertex: best(cabins) }];
  if (!cabins.length && trails.length && covers(me.res, COSTS.trail)) return [p, { type: 'trail', edge: any(trails) }];
  if (s.deck.length && covers(me.res, COSTS.card) && (!lodges.length || rng() < 0.4)) return [p, { type: 'buyCard' }];
  const goals: Bundle[] = [];
  if (lodges.length) goals.push(COSTS.lodge);
  if (cabins.length) goals.push(COSTS.cabin);
  else if (trails.length) goals.push(COSTS.trail);
  if (s.deck.length) goals.push(COSTS.card);
  for (const goal of goals) {
    const get = RESOURCES.find((r) => me.res[r] < goal[r] && s.bank[r] > 0);
    const give = RESOURCES.find((r) => me.res[r] - goal[r] >= bankRate(s, p, r));
    if (get && give) return [p, { type: 'bank', give: give as Resource, get }];
  }
  return [p, { type: 'endTurn' }];
}

export function checkInvariants(s: GameState) {
  for (const r of RESOURCES) {
    const counts = [s.bank[r], ...s.players.map((p) => p.res[r])];
    if (counts.some((n) => n < 0)) throw new Error(`negative ${r}`);
    if (counts.reduce((a, b) => a + b) !== BANK_SIZE) throw new Error(`${r} not conserved`);
  }
  for (const v of Object.keys(s.buildings).map(Number))
    if (geometry(s.mapId).vertices[v].near.some((n) => s.buildings[n])) throw new Error('buildings too close');
  if (s.phase === 'main' && s.players.some((p) => total(p.res) < 0)) throw new Error('bad hand');
}

/** Plays a whole game; returns the final state (phase "over" unless it stalled). */
export function simulate(players: number, goal: number, seed: number, maxRounds = 400): GameState {
  const rng = seeded(seed);
  let s = newGame('classic', goal, seats(players), rng);
  while (s.phase !== 'over' && s.round < maxRounds) {
    const [p, action] = decide(s, rng);
    s = apply(s, p, action, rng);
    checkInvariants(s);
  }
  return s;
}
