import { describe, expect, test } from 'vitest';
import { apply, newGame, viewFor } from '../src/game/engine';
import { geometry } from '../src/game/geometry';
import { maxGoal, setupProblem } from '../src/game/goal';
import { bankRate, bundle, legalCabins, legalTrails, trailLength } from '../src/game/rules';
import type { Action, GameState } from '../src/game/types';
import { decide, seats, seeded } from './bot';

const rng = seeded(7);
const g = geometry('classic');

/** A game just past setup, on player 0's main phase with empty hands. */
function ready(n = 3): GameState {
  let s = newGame('classic', 10, seats(n), seeded(3));
  while (s.round === 0) { const [p, a] = decide(s, rng); s = apply(s, p, a, rng); }
  for (const p of s.players) give(s, 0, {}, p);
  s.phase = 'main';
  return s;
}
function give(s: GameState, p: number, res: Parameters<typeof bundle>[0], pl = s.players[p]) {
  const next = bundle(res);
  for (const r of Object.keys(next) as (keyof typeof next)[]) { s.bank[r] += pl.res[r] - next[r]; pl.res[r] = next[r]; }
}
const fails = (s: GameState, p: number, a: unknown, why: RegExp) => expect(() => apply(s, p, a as Action, rng)).toThrow(why);
/** Rng that yields the given dice. */
const dice = (a: number, b: number) => { const q = [a, b]; return () => ((q.shift() ?? 1) - 0.5) / 6; };

describe('map', () => {
  test('is a 3-4-5-4-3 board', () => {
    expect([g.hexes.length, g.vertices.length, g.edges.length, g.coast.length]).toEqual([19, 54, 72, 30]);
  });
  test('keeps 6s and 8s apart and harbors off each other', () => {
    for (let seed = 0; seed < 100; seed++) {
      const s = newGame('classic', 10, seats(3), seeded(seed));
      const busy = (h: number) => s.tokens[h] === 6 || s.tokens[h] === 8;
      for (const h of g.hexes) if (busy(h.id)) expect(h.neighbors.some(busy)).toBe(false);
      const corners = s.harbors.flatMap((h) => [g.edges[h.edge].a, g.edges[h.edge].b]);
      expect(new Set(corners).size).toBe(18);
    }
  });
});

describe('goal limit', () => {
  test('depends on player count', () => expect([2, 3, 4].map((n) => maxGoal('classic', n))).toEqual([13, 11, 10]));
  test('blocks bad setups', () => {
    expect(setupProblem('classic', 4, 10)).toBeNull();
    expect(setupProblem('classic', 4, 11)).toMatch(/Maximum: 10/);
    expect(setupProblem('classic', 1, 10)).toMatch(/at least 2/);
    expect(setupProblem('classic', 5, 5)).toMatch(/at most 4/);
    expect(setupProblem('classic', 3, 5.5)).not.toBeNull();
  });
});

describe('setup', () => {
  test('goes round in snake order and the second cabin pays out', () => {
    let s = newGame('classic', 10, seats(3), seeded(5));
    const order: number[] = [];
    while (s.round === 0) {
      if (s.phase === 'setupCabin') order.push(s.turn);
      const [p, a] = decide(s, rng);
      s = apply(s, p, a, rng);
    }
    expect(order).toEqual([0, 1, 2, 2, 1, 0]);
    expect(s.players.every((p) => Object.values(p.res).some(Boolean))).toBe(true);
  });
  test('enforces spacing', () => {
    let s = newGame('classic', 10, seats(2), seeded(5));
    s = apply(s, 0, { type: 'cabin', vertex: 20 }, rng);
    s = apply(s, 0, { type: 'trail', edge: g.vertices[20].edges[0] }, rng);
    for (const v of [20, ...g.vertices[20].near]) fails(s, 1, { type: 'cabin', vertex: v }, /can't build/);
  });
});

describe('turns', () => {
  test('rejects acting out of turn, building unpaid and rolling twice', () => {
    const s = ready();
    fails(s, 1, { type: 'endTurn' }, /isn't your turn/);
    fails(s, 0, { type: 'trail', edge: legalTrails(s, 0)[0] }, /resources/);
    fails(s, 0, { type: 'roll' }, /can't roll/);
  });
  test('rejects malformed messages', () => {
    const s = ready();
    give(s, 0, { timber: 4 });
    fails(s, 0, { type: 'offer', give: { ...bundle(), timber: -1 }, get: bundle({ clay: 1 }) }, /Invalid/);
    fails(s, 0, { type: 'offer', give: null, get: 3 }, /Invalid/);
    fails(s, 0, { type: 'bank', give: 'constructor', get: 'clay' }, /Choose/);
    fails(s, 0, { type: 'cabin', vertex: 'x' }, /can't build/);
    fails(s, 0, { type: 'nope' }, /Unknown/);
    fails(s, 0, { type: 'playCard', card: 'tale' }, /./);
  });
  test('lodges produce double and the frost stops production', () => {
    const s = ready(2);
    s.buildings = {}; s.trails = {};
    const hex = s.terrain.findIndex((t) => t !== 'barren');
    const kind = s.terrain[hex] as 'timber';
    s.tokens = s.tokens.map((_, i) => (i === hex ? 4 : null));
    s.buildings[g.hexes[hex].corners[0]] = { p: 0, kind: 'lodge' };
    s.buildings[g.hexes[hex].corners[2]] = { p: 1, kind: 'cabin' };
    s.phase = 'roll';
    const after = apply(s, 0, { type: 'roll' }, dice(1, 3));
    expect(after.players.map((p) => p.res[kind])).toEqual([2, 1]);
    s.frost = hex;
    expect(apply(s, 0, { type: 'roll' }, dice(1, 3)).players[0].res[kind]).toBe(0);
    // Too few left for two claimants: neither gets any.
    s.frost = (hex + 1) % 19;
    give(s, 0, { [kind]: 17 });
    expect(apply(s, 0, { type: 'roll' }, dice(1, 3)).bank[kind]).toBe(2);
  });
  test('a 7 makes big hands discard half before the frost moves', () => {
    let s = ready();
    give(s, 1, { timber: 9 });
    give(s, 2, { clay: 7 });
    s.phase = 'roll';
    s = apply(s, 0, { type: 'roll' }, dice(3, 4));
    expect(s.owed).toEqual({ 1: 4 });
    fails(s, 0, { type: 'frost', hex: 0 }, /can't move/);
    fails(s, 1, { type: 'discard', cards: bundle({ timber: 3 }) }, /exactly 4/);
    s = apply(s, 1, { type: 'discard', cards: bundle({ timber: 4 }) }, rng);
    expect(s.phase).toBe('frost');
    fails(s, 0, { type: 'frost', hex: s.frost }, /different/);
  });
  test('frost takes a card from the chosen neighbour', () => {
    let s = ready();
    s.buildings = {};
    const hex = s.frost === 9 ? 0 : 9;
    s.buildings[g.hexes[hex].corners[0]] = { p: 1, kind: 'cabin' };
    s.buildings[g.hexes[hex].corners[2]] = { p: 2, kind: 'cabin' };
    give(s, 1, { iron: 1 }); give(s, 2, { clay: 1 });
    s.phase = 'frost';
    s = apply(s, 0, { type: 'frost', hex }, rng);
    expect(s.phase).toBe('steal');
    s = apply(s, 0, { type: 'steal', player: 2 }, rng);
    expect(s.players[0].res.clay).toBe(1);
    expect(s.phase).toBe('main');
  });
});

describe('trading', () => {
  test('player trades need acceptance and both hands', () => {
    let s = ready();
    give(s, 0, { timber: 1 }); give(s, 1, { clay: 1 });
    s = apply(s, 0, { type: 'offer', give: bundle({ timber: 1 }), get: bundle({ clay: 1 }) }, rng);
    fails(s, 0, { type: 'confirm', player: 1 }, /hasn't accepted/);
    fails(s, 2, { type: 'reply', accept: true }, /don't have/);
    s = apply(s, 1, { type: 'reply', accept: true }, rng);
    s = apply(s, 0, { type: 'confirm', player: 1 }, rng);
    expect([s.players[0].res.clay, s.players[1].res.timber, s.offer]).toEqual([1, 1, null]);
  });
  test('harbors improve bank rates', () => {
    const s = ready();
    s.buildings = {};
    expect(bankRate(s, 0, 'iron')).toBe(4);
    const at = (kind: string) => g.edges[s.harbors.find((h) => h.kind === kind)!.edge].a;
    s.buildings[at('any')] = { p: 0, kind: 'cabin' };
    expect(bankRate(s, 0, 'iron')).toBe(3);
    s.buildings[at('iron')] = { p: 0, kind: 'cabin' };
    expect([bankRate(s, 0, 'iron'), bankRate(s, 0, 'clay'), bankRate(s, 1, 'iron')]).toEqual([2, 3, 4]);
  });
});

describe('cards', () => {
  test('cannot be played the turn they are bought, nor twice a turn', () => {
    let s = ready();
    give(s, 0, { fleece: 1, berries: 1, iron: 1 });
    s.deck.push('warden');
    s = apply(s, 0, { type: 'buyCard' }, rng);
    fails(s, 0, { type: 'playCard', card: 'warden' }, /next turn/);
    s.players[0].cards = ['market', 'harvest'];
    give(s, 1, { clay: 3 }); give(s, 2, { clay: 2 });
    s = apply(s, 0, { type: 'playCard', card: 'market', pick: 'clay' }, rng);
    expect(s.players[0].res.clay).toBe(5);
    fails(s, 0, { type: 'playCard', card: 'harvest', picks: ['clay', 'clay'] }, /one card/);
  });
  test('a warden before rolling returns to the roll; three earn the bonus', () => {
    let s = ready();
    s.phase = 'roll';
    s.players[0].cards = ['warden'];
    s.players[0].wardens = 2;
    s = apply(s, 0, { type: 'playCard', card: 'warden' }, rng);
    expect(s.warden).toEqual({ p: 0, count: 3 });
    s = apply(s, 0, { type: 'frost', hex: s.frost === 0 ? 1 : 0 }, rng);
    expect(s.phase).toBe('roll');
  });
  test('trailblazing gives two free trails', () => {
    let s = ready();
    s.players[0].cards = ['trailblazing'];
    s = apply(s, 0, { type: 'playCard', card: 'trailblazing' }, rng);
    for (let i = 0; i < 2; i++) s = apply(s, 0, { type: 'trail', edge: legalTrails(s, 0)[0] }, rng);
    fails(s, 0, { type: 'trail', edge: legalTrails(s, 0)[0] }, /resources/);
  });
});

describe('longest trail', () => {
  const ring = g.hexes[9].corners;
  const edge = (a: number, b: number) => g.vertices[a].edges.find((e) => g.vertices[b].edges.includes(e))!;
  test('counts loops and is cut by rival buildings', () => {
    const s = ready();
    s.buildings = {}; s.trails = {};
    ring.forEach((v, i) => (s.trails[edge(v, ring[(i + 1) % 6])] = 0));
    expect(trailLength(s, 0)).toBe(6);
    s.buildings[ring[0]] = { p: 1, kind: 'cabin' };
    expect(trailLength(s, 0)).toBe(6);
    s.buildings[ring[3]] = { p: 1, kind: 'cabin' };
    expect(trailLength(s, 0)).toBe(3);
  });
  test('building through a rival takes the bonus away', () => {
    let s = ready(2);
    s.buildings = {}; s.trails = {}; s.longest = { p: 1, length: 5 };
    for (let i = 0; i < 5; i++) s.trails[edge(ring[i], ring[i + 1])] = 1;
    const out = g.vertices[ring[2]].edges.find((e) => s.trails[e] === undefined)!;
    s.trails[out] = 0;
    give(s, 0, { timber: 1, clay: 1, fleece: 1, berries: 1 });
    expect(legalCabins(s, 0)).toContain(ring[2]);
    s = apply(s, 0, { type: 'cabin', vertex: ring[2] }, rng);
    expect(s.longest).toBeNull();
  });
});

test('views never leak rival hands, cards or the deck', () => {
  const s = ready();
  give(s, 1, { iron: 3 });
  s.players[1].cards = ['tale', 'market'];
  const v = viewFor(s, 0);
  expect('deck' in v).toBe(false);
  expect(Object.keys(v.players[1]).sort()).toEqual(['cardCount', 'color', 'id', 'name', 'points', 'resCount', 'trailLength', 'wardens']);
  expect([v.players[1].points, viewFor(s, 1).players[1].points]).toEqual([v.players[1].points, v.players[1].points + 1]);
});
