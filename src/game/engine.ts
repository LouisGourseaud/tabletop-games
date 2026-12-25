import { geometry } from './geometry';
import { getMap } from './maps';
import {
  BANK_SIZE, COSTS, DECK, HAND_LIMIT, MIN_LONGEST, MIN_WARDENS, bankRate, bundle, covers,
  legalCabins, legalLodges, legalTrails, publicPoints, total, trailLength, truePoints,
} from './rules';
import type {
  Action, Bundle, Card, GameState, GameView, Harbor, MapTiles, Resource, Rng, Seat, Terrain,
} from './types';
import { CARDS, RESOURCES } from './types';

/** An illegal move. The message is safe to show to the player who tried it. */
export class RuleError extends Error {}

function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new RuleError(message);
}

export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function layTiles(mapId: string, rng: Rng): MapTiles {
  const map = getMap(mapId);
  const g = geometry(mapId);
  const terrain = shuffle(
    Object.entries(map.terrain).flatMap(([t, n]) => Array<Terrain>(n).fill(t as Terrain)), rng,
  );
  const busy = (t: number | null) => t === 6 || t === 8;
  let tokens: (number | null)[] = [];
  // Reshuffle until no two of the most frequent numbers touch.
  for (let attempt = 0; attempt < 5000; attempt++) {
    const pool = shuffle(map.tokens, rng);
    tokens = terrain.map((t) => (t === 'barren' ? null : pool.pop()!));
    if (g.hexes.every((h) => !busy(tokens[h.id]) || h.neighbors.every((n) => !busy(tokens[n])))) break;
  }
  const kinds = shuffle(map.harbors, rng);
  const offset = Math.floor(rng() * g.coast.length);
  const harbors: Harbor[] = kinds.map((kind, i) => ({
    kind,
    edge: g.coast[(offset + Math.floor((i * g.coast.length) / kinds.length)) % g.coast.length],
  }));
  return { terrain, tokens, harbors };
}

export function newGame(mapId: string, goal: number, seats: Seat[], rng: Rng): GameState {
  const tiles = layTiles(mapId, rng);
  const s: GameState = {
    mapId,
    goal,
    ...tiles,
    buildings: {},
    trails: {},
    frost: tiles.terrain.indexOf('barren'),
    phase: 'setupCabin',
    turn: 0,
    round: 0,
    setupStep: 0,
    setupVertex: null,
    dice: null,
    resume: 'main',
    owed: {},
    victims: [],
    freeTrails: 0,
    cardPlayed: false,
    longest: null,
    warden: null,
    offer: null,
    bank: bundle(Object.fromEntries(RESOURCES.map((r) => [r, BANK_SIZE]))),
    log: [],
    winner: null,
    players: shuffle(seats, rng).map(({ id, name, color }) => ({
      id, name, color, res: bundle(), cards: [], fresh: [], wardens: 0,
    })),
    deck: shuffle(CARDS.flatMap((c) => Array<Card>(DECK[c]).fill(c)), rng),
  };
  say(s, `${s.players[0].name} settles first.`);
  return s;
}

function say(s: GameState, line: string) {
  s.log.push(line);
  if (s.log.length > 60) s.log.shift();
}

export const describe = (b: Bundle) =>
  RESOURCES.filter((r) => b[r]).map((r) => `${b[r]} ${r}`).join(', ') || 'nothing';

function move(from: Bundle, to: Bundle, what: Bundle) {
  for (const r of RESOURCES) {
    from[r] -= what[r];
    to[r] += what[r];
  }
}

/** Actions arrive over the network, so shapes are checked, not trusted. */
function readBundle(raw: unknown): Bundle {
  check(raw && typeof raw === 'object', 'Invalid resources.');
  const out = bundle();
  for (const r of RESOURCES) {
    const n = (raw as Record<string, unknown>)[r];
    check(Number.isInteger(n) && (n as number) >= 0 && (n as number) <= BANK_SIZE, 'Invalid resources.');
    out[r] = n as number;
  }
  return out;
}

const readResource = (raw: unknown): Resource => {
  check(RESOURCES.includes(raw as Resource), 'Choose a resource.');
  return raw as Resource;
};

/** Applies one player's action and returns the next state; the input is untouched. */
export function apply(state: GameState, p: number, action: Action, rng: Rng): GameState {
  const s = structuredClone(state);
  check(s.players[p], 'You are not in this game.');
  check(s.phase !== 'over', 'The game is over.');
  if (action.type === 'discard') discard(s, p, action.cards);
  else if (action.type === 'reply') reply(s, p, action.accept);
  else {
    check(s.turn === p, "It isn't your turn.");
    act(s, p, action, rng);
  }
  if (s.round > 0 && truePoints(s, s.turn) >= s.goal) {
    s.phase = 'over';
    s.winner = s.turn;
    s.offer = null;
    say(s, `${s.players[s.turn].name} wins with ${truePoints(s, s.turn)} points!`);
  }
  return s;
}

function act(s: GameState, p: number, a: Exclude<Action, { type: 'discard' | 'reply' }>, rng: Rng) {
  const me = s.players[p];
  const inMain = () => check(s.phase === 'main', s.phase === 'roll' ? 'Roll the dice first.' : "You can't do that right now.");
  const pay = (cost: Bundle) => {
    check(covers(me.res, cost), "You don't have the resources for that.");
    move(me.res, s.bank, cost);
  };

  switch (a.type) {
    case 'cabin': {
      const setup = s.phase === 'setupCabin';
      if (!setup) inMain();
      check(legalCabins(s, p).includes(a.vertex), "You can't build a cabin there.");
      if (!setup) pay(COSTS.cabin);
      s.buildings[a.vertex] = { p, kind: 'cabin' };
      say(s, `${me.name} built a cabin.`);
      if (setup) {
        if (s.setupStep >= s.players.length) {
          const gift = bundle();
          for (const h of geometry(s.mapId).vertices[a.vertex].hexes) {
            const t = s.terrain[h];
            if (t !== 'barren') gift[t]++;
          }
          move(s.bank, me.res, gift);
          say(s, `${me.name} starts with ${describe(gift)}.`);
        }
        s.setupVertex = a.vertex;
        s.phase = 'setupTrail';
      } else updateLongest(s);
      return;
    }
    case 'trail': {
      const setup = s.phase === 'setupTrail';
      const free = s.freeTrails > 0 && (s.phase === 'roll' || s.phase === 'main');
      if (!setup && !free) inMain();
      check(legalTrails(s, p).includes(a.edge), "You can't build a trail there.");
      if (!setup && !free) pay(COSTS.trail);
      s.trails[a.edge] = p;
      say(s, `${me.name} built a trail.`);
      if (setup) return nextSetup(s);
      if (free) {
        s.freeTrails--;
        if (!legalTrails(s, p).length) s.freeTrails = 0;
      }
      updateLongest(s);
      return;
    }
    case 'lodge':
      inMain();
      check(legalLodges(s, p).includes(a.vertex), "You can't build a lodge there.");
      pay(COSTS.lodge);
      s.buildings[a.vertex] = { p, kind: 'lodge' };
      say(s, `${me.name} turned a cabin into a lodge.`);
      return;
    case 'roll': {
      check(s.phase === 'roll', "You can't roll right now.");
      s.dice = [1 + Math.floor(rng() * 6), 1 + Math.floor(rng() * 6)];
      s.freeTrails = 0;
      const sum = s.dice[0] + s.dice[1];
      say(s, `${me.name} rolled ${sum}.`);
      if (sum !== 7) {
        s.phase = 'main';
        produce(s, sum);
        return;
      }
      s.resume = 'main';
      s.owed = {};
      s.players.forEach((pl, i) => {
        const n = total(pl.res);
        if (n > HAND_LIMIT) s.owed[i] = Math.floor(n / 2);
      });
      s.phase = Object.keys(s.owed).length ? 'discard' : 'frost';
      return;
    }
    case 'frost': {
      check(s.phase === 'frost', "You can't move the frost right now.");
      const hex = geometry(s.mapId).hexes[a.hex];
      check(hex && a.hex !== s.frost, 'Move the frost to a different hex.');
      s.frost = a.hex;
      say(s, `${me.name} moved the frost.`);
      const near = new Set(hex.corners.map((v) => s.buildings[v]?.p).filter((o) => o !== undefined && o !== p));
      s.victims = [...near].filter((o): o is number => total(s.players[o!].res) > 0);
      if (s.victims.length > 1) s.phase = 'steal';
      else {
        if (s.victims.length) steal(s, p, s.victims[0], rng);
        s.victims = [];
        s.phase = s.resume;
      }
      return;
    }
    case 'steal':
      check(s.phase === 'steal' && s.victims.includes(a.player), "You can't take from that player.");
      steal(s, p, a.player, rng);
      s.victims = [];
      s.phase = s.resume;
      return;
    case 'buyCard':
      inMain();
      check(s.deck.length, 'There are no cards left.');
      pay(COSTS.card);
      me.fresh.push(s.deck.pop()!);
      say(s, `${me.name} bought a hearth card.`);
      return;
    case 'playCard':
      return playCard(s, p, a);
    case 'bank': {
      inMain();
      const give = readResource(a.give);
      const get = readResource(a.get);
      check(give !== get, 'Choose two different resources.');
      check(s.bank[get] > 0, `The bank has no ${get} left.`);
      const rate = bankRate(s, p, give);
      check(me.res[give] >= rate, `You need ${rate} ${give} for that.`);
      move(me.res, s.bank, bundle({ [give]: rate }));
      move(s.bank, me.res, bundle({ [get]: 1 }));
      say(s, `${me.name} swapped ${rate} ${give} for 1 ${get} with the bank.`);
      return;
    }
    case 'offer': {
      inMain();
      const give = readBundle(a.give);
      const get = readBundle(a.get);
      check(total(give) && total(get), 'Both sides must give something.');
      check(RESOURCES.every((r) => !give[r] || !get[r]), "You can't trade a resource for itself.");
      check(covers(me.res, give), "You don't have what you're offering.");
      s.offer = { give, get, replies: {} };
      say(s, `${me.name} offers ${describe(give)} for ${describe(get)}.`);
      return;
    }
    case 'confirm': {
      inMain();
      check(s.offer && s.offer.replies[a.player] === 'yes', "That player hasn't accepted.");
      const other = s.players[a.player];
      const { give, get } = s.offer;
      check(covers(me.res, give) && covers(other.res, get), 'That trade is no longer possible.');
      move(me.res, other.res, give);
      move(other.res, me.res, get);
      s.offer = null;
      say(s, `${me.name} traded ${describe(give)} to ${other.name} for ${describe(get)}.`);
      return;
    }
    case 'cancelOffer':
      s.offer = null;
      return;
    case 'endTurn':
      inMain();
      me.cards.push(...me.fresh);
      me.fresh = [];
      s.offer = null;
      s.freeTrails = 0;
      s.cardPlayed = false;
      s.dice = null;
      s.turn = (p + 1) % s.players.length;
      if (s.turn === 0) s.round++;
      s.phase = 'roll';
      return;
    default:
      throw new RuleError('Unknown action.');
  }
}

function playCard(s: GameState, p: number, a: Extract<Action, { type: 'playCard' }>) {
  const me = s.players[p];
  check(s.phase === 'roll' || s.phase === 'main', "You can't play a card right now.");
  check(!s.cardPlayed, 'You can only play one card per turn.');
  const i = me.cards.indexOf(a.card);
  check(i >= 0, me.fresh.includes(a.card) ? 'You can play that card from your next turn.' : "You don't have that card.");
  switch (a.card) {
    case 'warden':
      me.wardens++;
      if (me.wardens >= MIN_WARDENS && me.wardens > (s.warden?.count ?? 0)) s.warden = { p, count: me.wardens };
      s.resume = s.phase as 'roll' | 'main';
      s.phase = 'frost';
      say(s, `${me.name} sent out a warden.`);
      break;
    case 'trailblazing':
      check(legalTrails(s, p).length, 'You have nowhere to build a trail.');
      s.freeTrails = 2;
      say(s, `${me.name} played Trailblazing: 2 free trails.`);
      break;
    case 'harvest': {
      check(Array.isArray(a.picks) && a.picks.length === 2, 'Choose two resources.');
      const want = bundle();
      for (const r of a.picks) want[readResource(r)]++;
      check(covers(s.bank, want), "The bank doesn't have those.");
      move(s.bank, me.res, want);
      say(s, `${me.name} played Good Harvest: ${describe(want)}.`);
      break;
    }
    case 'market': {
      const r = readResource(a.pick);
      let taken = 0;
      s.players.forEach((other, o) => {
        if (o === p) return;
        taken += other.res[r];
        move(other.res, me.res, bundle({ [r]: other.res[r] }));
      });
      s.offer = null;
      say(s, `${me.name} played Market Day and collected ${taken} ${r}.`);
      break;
    }
    default:
      throw new RuleError("That card can't be played.");
  }
  me.cards.splice(i, 1);
  s.cardPlayed = true;
}

function discard(s: GameState, p: number, raw: unknown) {
  check(s.phase === 'discard' && s.owed[p], "You don't need to discard.");
  const cards = readBundle(raw);
  check(total(cards) === s.owed[p], `Choose exactly ${s.owed[p]} cards.`);
  check(covers(s.players[p].res, cards), "You don't have those cards.");
  move(s.players[p].res, s.bank, cards);
  delete s.owed[p];
  say(s, `${s.players[p].name} lost ${total(cards)} cards to the cold.`);
  if (!Object.keys(s.owed).length) s.phase = 'frost';
}

function reply(s: GameState, p: number, accept: unknown) {
  check(s.offer && p !== s.turn, 'There is no offer to answer.');
  if (accept === true) check(covers(s.players[p].res, s.offer.get), "You don't have what they're asking for.");
  s.offer.replies[p] = accept === true ? 'yes' : 'no';
}

function nextSetup(s: GameState) {
  const n = s.players.length;
  s.setupVertex = null;
  s.setupStep++;
  if (s.setupStep === n * 2) {
    s.turn = 0;
    s.round = 1;
    s.phase = 'roll';
    return;
  }
  // Snake order: first to last, then last to first.
  s.turn = s.setupStep < n ? s.setupStep : n * 2 - 1 - s.setupStep;
  s.phase = 'setupCabin';
}

function produce(s: GameState, sum: number) {
  const g = geometry(s.mapId);
  const due = s.players.map(() => bundle());
  g.hexes.forEach((h) => {
    const t = s.terrain[h.id];
    if (s.tokens[h.id] !== sum || h.id === s.frost || t === 'barren') return;
    for (const v of h.corners) {
      const b = s.buildings[v];
      if (b) due[b.p][t] += b.kind === 'lodge' ? 2 : 1;
    }
  });
  for (const r of RESOURCES) {
    const wanting = due.filter((d) => d[r]);
    if (wanting.reduce((n, d) => n + d[r], 0) <= s.bank[r]) continue;
    // Short supply: a lone claimant takes what's left, otherwise nobody gets any.
    const left = wanting.length === 1 ? s.bank[r] : 0;
    wanting.forEach((d) => (d[r] = left));
    say(s, `The bank ran short of ${r}.`);
  }
  due.forEach((d, i) => {
    if (!total(d)) return;
    move(s.bank, s.players[i].res, d);
    say(s, `${s.players[i].name} gathered ${describe(d)}.`);
  });
}

function steal(s: GameState, p: number, from: number, rng: Rng) {
  const victim = s.players[from];
  const cards = RESOURCES.flatMap((r) => Array<Resource>(victim.res[r]).fill(r));
  const r = cards[Math.floor(rng() * cards.length)];
  move(victim.res, s.players[p].res, bundle({ [r]: 1 }));
  say(s, `${s.players[p].name} took a card from ${victim.name}.`);
}

function updateLongest(s: GameState) {
  const lengths = s.players.map((_, i) => trailLength(s, i));
  const best = Math.max(...lengths);
  const before = s.longest?.p;
  const leaders = lengths.flatMap((n, i) => (n === best ? [i] : []));
  if (best < MIN_LONGEST) s.longest = null;
  else if (before !== undefined && leaders.includes(before)) s.longest = { p: before, length: best };
  else s.longest = leaders.length === 1 ? { p: leaders[0], length: best } : null;
  if (s.longest && s.longest.p !== before) say(s, `${s.players[s.longest.p].name} has the longest trail (${best}).`);
}

/** The game as player `p` may see it: no rival hands, no deck order. */
export function viewFor(state: GameState, p: number): GameView {
  const { players, deck, ...open } = state;
  const me = players[p];
  return {
    ...open,
    me: p,
    hand: me.res,
    cards: me.cards,
    fresh: me.fresh,
    deckCount: deck.length,
    players: players.map((pl, i) => ({
      id: pl.id,
      name: pl.name,
      color: pl.color,
      resCount: total(pl.res),
      cardCount: pl.cards.length + pl.fresh.length,
      wardens: pl.wardens,
      trailLength: trailLength(state, i),
      points: i === p || state.phase === 'over' ? truePoints(state, i) : publicPoints(state, i),
    })),
  };
}
