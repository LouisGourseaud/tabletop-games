import { useEffect, useRef, useState } from 'react';
import { geometry } from '../game/geometry';
import { COSTS, LIMITS, bankRate, bundle, covers, legalCabins, legalLodges, legalTrails, pieces, total } from '../game/rules';
import { RESOURCES, type Bundle, type Card, type GameView, type Resource } from '../game/types';
import type { RoomView } from '../net/protocol';
import { act, hostControls, leave } from '../net/session';
import { Board, type Spots } from './Board';
import { CARD_INFO, ICON } from './labels';
import { RulesButton } from './Rules';

type Build = 'trail' | 'cabin' | 'lodge';

const list = (b: Bundle) =>
  RESOURCES.filter((r) => b[r]).map((r) => `${b[r]} ${ICON[r]}`).join('  ') || 'nothing';

function spotsFor(game: GameView, build: Build | null): Spots | null {
  if (game.turn !== game.me) return null;
  if (game.phase === 'setupCabin') return { kind: 'cabin', ids: legalCabins(game, game.me) };
  if (game.phase === 'setupTrail') return { kind: 'trail', ids: legalTrails(game, game.me) };
  if (game.phase === 'frost') return { kind: 'frost', ids: geometry(game.mapId).hexes.map((h) => h.id).filter((h) => h !== game.frost) };
  if (game.freeTrails && (game.phase === 'main' || game.phase === 'roll')) return { kind: 'trail', ids: legalTrails(game, game.me) };
  if (game.phase !== 'main' || !build) return null;
  const legal = { trail: legalTrails, cabin: legalCabins, lodge: legalLodges }[build];
  return { kind: build, ids: legal(game, game.me) };
}

function prompt(game: GameView): string {
  const mine = game.turn === game.me;
  const who = game.players[game.turn].name;
  switch (game.phase) {
    case 'setupCabin': return mine ? 'Place a cabin on a glowing corner.' : `${who} is placing a cabin.`;
    case 'setupTrail': return mine ? 'Place a trail next to your new cabin.' : `${who} is placing a trail.`;
    case 'roll': return mine ? (game.freeTrails ? `Place ${game.freeTrails} free trail(s), or roll.` : 'Your turn. Roll the dice.') : `${who} is about to roll.`;
    case 'discard': return game.owed[game.me] ? 'The cold bites: choose cards to lose.' : `Waiting for ${Object.keys(game.owed).map((p) => game.players[+p].name).join(', ')} to discard.`;
    case 'frost': return mine ? 'Move the frost to another hex.' : `${who} is moving the frost.`;
    case 'steal': return mine ? 'Choose who to take a card from.' : `${who} is choosing who to take from.`;
    case 'main': return mine ? (game.freeTrails ? `Place ${game.freeTrails} free trail(s).` : 'Build, trade, or end your turn.') : `${who} is taking their turn.`;
    case 'over': return `${game.players[game.winner!].name} wins!`;
  }
}

export function Game({ room, game }: { room: RoomView; game: GameView }) {
  const [build, setBuild] = useState<Build | null>(null);
  const [trading, setTrading] = useState(false);
  const [picking, setPicking] = useState<'harvest' | 'market' | null>(null);
  const mine = game.turn === game.me;
  const main = mine && game.phase === 'main';
  const hosting = room.you === 'host';
  const spots = spotsFor(game, build);
  const left = pieces(game, game.me);

  useEffect(() => {
    if (main) return;
    setBuild(null);
    setTrading(false);
  }, [main]);
  useEffect(() => setPicking(null), [game.turn, game.phase]);

  const pick = (id: number) => {
    if (!spots) return;
    if (spots.kind === 'frost') act({ type: 'frost', hex: id });
    else if (spots.kind === 'trail') act({ type: 'trail', edge: id });
    else act({ type: spots.kind, vertex: id });
    setBuild(null);
  };
  const play = (card: Card) => {
    if (card === 'harvest' || card === 'market') setPicking(card);
    else if (card !== 'tale') act({ type: 'playCard', card });
  };
  const canPlay = mine && !game.cardPlayed && (game.phase === 'roll' || game.phase === 'main');
  const legal = { trail: legalTrails, cabin: legalCabins, lodge: legalLodges };

  return (
    <main className="game">
      <section className="table">
        <div className={mine ? 'prompt mine' : 'prompt'} role="status">
          {prompt(game)}
          {game.dice && <span className="dice" aria-label={`Rolled ${game.dice[0]} and ${game.dice[1]}`}><b>{game.dice[0]}</b><b>{game.dice[1]}</b></span>}
        </div>
        <Board game={game} spots={spots} onPick={pick} />
        <Dialogs game={game} picking={picking} close={() => setPicking(null)} />
      </section>

      <aside className="side">
        <div className="row">
          <span className="grow muted">First to {game.goal} points</span>
          <RulesButton />
          <button className="small" onClick={() => {
            if (confirm(hosting ? 'Leave? The game pauses for everyone until you resume it.' : 'Leave? You can rejoin with the same code in this browser.')) leave();
          }}>Leave</button>
        </div>
        <ul className="players">
          {game.players.map((p, i) => {
            const connected = room.members.find((m) => m.id === p.id)?.connected ?? false;
            return (
              <li key={p.id} className={i === game.turn ? 'active' : ''} style={{ borderColor: p.color }}>
                <div className="row">
                  <strong className="grow">{p.name}{i === game.me && ' (you)'}</strong>
                  {!connected && <span className="bad">Offline</span>}
                  <strong>{p.points} pts</strong>
                </div>
                <div className="stats">
                  <span>{p.resCount} resources</span>
                  <span>{p.cardCount} cards</span>
                  <span className={game.longest?.p === i ? 'gold' : ''}>Trail {p.trailLength}</span>
                  <span className={game.warden?.p === i ? 'gold' : ''}>Wardens {p.wardens}</span>
                </div>
              </li>
            );
          })}
        </ul>
        <OfferPanel game={game} />
        <Log lines={game.log} />
      </aside>

      <section className="hand">
        <div className="resources">
          {RESOURCES.map((r) => (
            <div key={r} className={game.hand[r] ? 'res' : 'res none'} title={r}>
              <span className="icon">{ICON[r]}</span><b>{game.hand[r]}</b><small>{r}</small>
            </div>
          ))}
        </div>
        <div className="cards">
          {[...new Set([...game.cards, ...game.fresh])].map((c) => {
            const playable = game.cards.includes(c) && c !== 'tale';
            const n = [...game.cards, ...game.fresh].filter((x) => x === c).length;
            return (
              <button key={c} className="hearth" disabled={!canPlay || !playable} title={CARD_INFO[c].text} onClick={() => play(c)}>
                {CARD_INFO[c].name}{n > 1 && ` ×${n}`}
                {!playable && c !== 'tale' && <small>next turn</small>}
              </button>
            );
          })}
        </div>
        <div className="actions">
          {mine && game.phase === 'roll' && <button className="primary" onClick={() => act({ type: 'roll' })}>Roll dice</button>}
          {main && !game.freeTrails && (
            <>
              {(['trail', 'cabin', 'lodge'] as const).map((b) => {
                const ok = covers(game.hand, COSTS[b]) && legal[b](game, game.me).length > 0;
                return (
                  <button key={b} disabled={!ok} aria-pressed={build === b} onClick={() => setBuild(build === b ? null : b)}>
                    <span className="cap">{b}</span> <small>{list(COSTS[b])}</small><small className="muted">{LIMITS[b] - left[b]} left</small>
                  </button>
                );
              })}
              <button disabled={!covers(game.hand, COSTS.card) || !game.deckCount} onClick={() => act({ type: 'buyCard' })}>
                Hearth card <small>{list(COSTS.card)}</small><small className="muted">{game.deckCount} left</small>
              </button>
              <button aria-pressed={trading} disabled={!total(game.hand)} onClick={() => setTrading(!trading)}>Trade</button>
            </>
          )}
          {main && <button className="primary" onClick={() => act({ type: 'endTurn' })}>End turn</button>}
        </div>
        {trading && main && <Trade game={game} close={() => setTrading(false)} />}
      </section>

      {game.phase === 'over' && (
        <div className="overlay">
          <div className="card narrow" role="dialog" aria-label="Game over">
            <h1>{game.winner === game.me ? 'You win!' : `${game.players[game.winner!].name} wins!`}</h1>
            <ol className="final">
              {[...game.players].sort((a, b) => b.points - a.points).map((p) => <li key={p.id}>{p.name}: {p.points} points</li>)}
            </ol>
            {hosting ? <button className="primary" onClick={hostControls.backToLobby}>Back to lobby</button> : <p className="muted">Waiting for the host to return to the lobby.</p>}
          </div>
        </div>
      )}
    </main>
  );
}

function Log({ lines }: { lines: string[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [lines]);
  return <div className="log" ref={ref}>{lines.map((l, i) => <p key={i}>{l}</p>)}</div>;
}

function Counter({ value, max, onChange, label }: { value: number; max: number; onChange: (n: number) => void; label: Resource }) {
  return (
    <div className="counter">
      <span title={label}>{ICON[label]}</span>
      <button className="small" aria-label={`Less ${label}`} disabled={value <= 0} onClick={() => onChange(value - 1)}>−</button>
      <b>{value}</b>
      <button className="small" aria-label={`More ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>+</button>
    </div>
  );
}

function Dialogs({ game, picking, close }: { game: GameView; picking: 'harvest' | 'market' | null; close: () => void }) {
  const owed = game.phase === 'discard' ? game.owed[game.me] : 0;
  if (owed) return <Discard key={game.log.length} game={game} owed={owed} />;
  if (game.phase === 'steal' && game.turn === game.me) {
    return (
      <div className="dialog card" role="dialog" aria-label="Take a card">
        <h2>Take a card from</h2>
        <div className="row">{game.victims.map((v) => <button key={v} onClick={() => act({ type: 'steal', player: v })}>{game.players[v].name} ({game.players[v].resCount})</button>)}</div>
      </div>
    );
  }
  if (picking) return <PickCard key={picking} kind={picking} close={close} />;
  return null;
}

function Discard({ game, owed }: { game: GameView; owed: number }) {
  const [cards, setCards] = useState(() => bundle());
  const n = total(cards);
  return (
    <div className="dialog card" role="dialog" aria-label="Discard">
      <h2>Lose {owed} cards ({n}/{owed})</h2>
      {RESOURCES.filter((r) => game.hand[r]).map((r) => (
        <Counter key={r} label={r} value={cards[r]} max={n < owed ? game.hand[r] : cards[r]} onChange={(v) => setCards({ ...cards, [r]: v })} />
      ))}
      <button className="primary" disabled={n !== owed} onClick={() => act({ type: 'discard', cards })}>Discard</button>
    </div>
  );
}

function PickCard({ kind, close }: { kind: 'harvest' | 'market'; close: () => void }) {
  const [first, setFirst] = useState<Resource | null>(null);
  const choose = (r: Resource) => {
    if (kind === 'market') act({ type: 'playCard', card: 'market', pick: r });
    else if (!first) return setFirst(r);
    else act({ type: 'playCard', card: 'harvest', picks: [first, r] });
    close();
  };
  return (
    <div className="dialog card" role="dialog" aria-label={CARD_INFO[kind].name}>
      <h2>{CARD_INFO[kind].name}</h2>
      <p>{kind === 'market' ? 'Which resource should everyone hand over?' : first ? `${ICON[first]} and…` : 'Choose the first resource.'}</p>
      <div className="row">{RESOURCES.map((r) => <button key={r} onClick={() => choose(r)}>{ICON[r]} {r}</button>)}</div>
      <button onClick={close}>Cancel</button>
    </div>
  );
}

function Trade({ game, close }: { game: GameView; close: () => void }) {
  const [give, setGive] = useState(() => bundle());
  const [get, setGet] = useState(() => bundle());
  const given = RESOURCES.filter((r) => give[r]);
  const wanted = RESOURCES.filter((r) => get[r]);
  const bankOk = given.length === 1 && wanted.length === 1 && get[wanted[0]] === 1
    && give[given[0]] === bankRate(game, game.me, given[0]) && game.bank[wanted[0]] > 0;
  return (
    <div className="trade card">
      <div className="split">
        <div>
          <h2>You give</h2>
          {RESOURCES.map((r) => <Counter key={r} label={r} value={give[r]} max={get[r] ? 0 : game.hand[r]} onChange={(v) => setGive({ ...give, [r]: v })} />)}
        </div>
        <div>
          <h2>You get</h2>
          {RESOURCES.map((r) => <Counter key={r} label={r} value={get[r]} max={give[r] ? 0 : 9} onChange={(v) => setGet({ ...get, [r]: v })} />)}
        </div>
      </div>
      <p className="muted">Bank rates for 1 card: {RESOURCES.map((r) => `${bankRate(game, game.me, r)} ${ICON[r]}`).join('   ')}</p>
      <div className="row end">
        <button onClick={close}>Close</button>
        <button disabled={!bankOk} onClick={() => { act({ type: 'bank', give: given[0], get: wanted[0] }); setGive(bundle()); setGet(bundle()); }}>Swap with bank</button>
        <button className="primary" disabled={!given.length || !wanted.length || !covers(game.hand, give)} onClick={() => { act({ type: 'offer', give, get }); close(); }}>Offer to players</button>
      </div>
    </div>
  );
}

function OfferPanel({ game }: { game: GameView }) {
  const offer = game.offer;
  if (!offer) return null;
  const mine = game.turn === game.me;
  const reply = offer.replies[game.me];
  return (
    <div className="offer" role="status">
      <strong>{mine ? 'Your offer' : `${game.players[game.turn].name} offers`}</strong>
      <p>{mine ? 'You give' : 'You get'} {list(offer.give)}<br />{mine ? 'You get' : 'You give'} {list(offer.get)}</p>
      {mine ? (
        <>
          {game.players.map((p, i) => i !== game.me && (
            <div className="row" key={p.id}>
              <span className="grow">{p.name}</span>
              {offer.replies[i] === 'yes'
                ? <button className="primary small" onClick={() => act({ type: 'confirm', player: i })}>Trade</button>
                : <span className="muted">{offer.replies[i] === 'no' ? 'Declined' : 'Thinking…'}</span>}
            </div>
          ))}
          <button className="small" onClick={() => act({ type: 'cancelOffer' })}>Withdraw</button>
        </>
      ) : (
        <div className="row">
          <button className="small primary" disabled={!covers(game.hand, offer.get) || reply === 'yes'} onClick={() => act({ type: 'reply', accept: true })}>{reply === 'yes' ? 'Accepted' : 'Accept'}</button>
          <button className="small" disabled={reply === 'no'} onClick={() => act({ type: 'reply', accept: false })}>{reply === 'no' ? 'Declined' : 'Decline'}</button>
        </div>
      )}
    </div>
  );
}
