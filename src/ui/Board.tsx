import type { KeyboardEvent } from 'react';
import { geometry } from '../game/geometry';
import type { GameView } from '../game/types';
import { GROUND, ICON } from './labels';

export interface Spots {
  kind: 'cabin' | 'trail' | 'lodge' | 'frost';
  ids: number[];
}

export function Board({ game, spots, onPick }: { game: GameView; spots: Spots | null; onPick: (id: number) => void }) {
  const g = geometry(game.mapId);
  const w = Math.max(...g.vertices.map((v) => Math.abs(v.x))) + 1.05;
  const h = Math.max(...g.vertices.map((v) => Math.abs(v.y))) + 0.95;
  const color = (p: number) => game.players[p].color;
  const pick = (id: number, label: string) => ({
    role: 'button',
    tabIndex: 0,
    'aria-label': label,
    onClick: () => onPick(id),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onPick(id);
      }
    },
  });
  const line = (e: number, shrink = 0.16) => {
    const a = g.vertices[g.edges[e].a];
    const b = g.vertices[g.edges[e].b];
    return {
      x1: a.x + (b.x - a.x) * shrink, y1: a.y + (b.y - a.y) * shrink,
      x2: b.x + (a.x - b.x) * shrink, y2: b.y + (a.y - b.y) * shrink,
    };
  };

  return (
    <svg className="board" viewBox={`${-w} ${-h} ${w * 2} ${h * 2}`} role="group" aria-label="Game board">
      {game.harbors.map(({ edge, kind }) => {
        const e = g.edges[edge];
        const [a, b, hex] = [g.vertices[e.a], g.vertices[e.b], g.hexes[e.hexes[0]]];
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const x = mx + (mx - hex.x) * 0.72;
        const y = my + (my - hex.y) * 0.72;
        return (
          <g key={edge} className="harbor">
            <title>{kind === 'any' ? 'Harbor: swap 3 of a kind for 1' : `Harbor: swap 2 ${kind} for 1`}</title>
            <line x1={a.x} y1={a.y} x2={x} y2={y} />
            <line x1={b.x} y1={b.y} x2={x} y2={y} />
            <rect x={x - 0.36} y={y - 0.21} width={0.72} height={0.42} rx={0.1} />
            <text x={x} y={y + 0.09} fontSize={0.25}>{kind === 'any' ? '3 : 1' : `2 ${ICON[kind]}`}</text>
          </g>
        );
      })}

      {g.hexes.map((hex) => {
        const t = game.terrain[hex.id];
        const n = game.tokens[hex.id];
        const frozen = game.frost === hex.id;
        return (
          <g key={hex.id}>
            <title>{t === 'barren' ? 'Barren: produces nothing' : `${t}, rolls on ${n}`}{frozen ? ' (frozen)' : ''}</title>
            <polygon className="hex" points={hex.corners.map((v) => `${g.vertices[v].x},${g.vertices[v].y}`).join(' ')} fill={GROUND[t]} />
            {t !== 'barren' && <text x={hex.x} y={hex.y - 0.3} fontSize={0.42}>{ICON[t]}</text>}
            {n !== null && (
              <g className={n === 6 || n === 8 ? 'token hot' : 'token'}>
                <rect x={hex.x - 0.27} y={hex.y - 0.07} width={0.54} height={0.56} rx={0.13} />
                <text x={hex.x} y={hex.y + 0.26} fontSize={0.32}>{n}</text>
                {Array.from({ length: 6 - Math.abs(7 - n) }, (_, i, c = 6 - Math.abs(7 - n)) => (
                  <circle key={i} cx={hex.x + (i - (c - 1) / 2) * 0.085} cy={hex.y + 0.38} r={0.03} />
                ))}
              </g>
            )}
            {frozen && <text className="frost" x={hex.x + (n === null ? 0 : 0.48)} y={hex.y + (n === null ? 0.2 : 0.32)} fontSize={0.5}>❄️</text>}
          </g>
        );
      })}

      {Object.entries(game.trails).map(([e, p]) => (
        <g key={e} className="trail">
          <line {...line(+e)} className="outline" />
          <line {...line(+e)} stroke={color(p)} />
        </g>
      ))}
      {Object.entries(game.buildings).map(([v, b]) => {
        const { x, y } = g.vertices[+v];
        return (
          <path key={v} className="building" fill={color(b.p)} transform={`translate(${x} ${y})`}
            d={b.kind === 'cabin' ? 'M-.17 .16V-.03L0-.2L.17-.03V.16Z' : 'M-.28 .2V-.08L-.12-.27L.04-.08H.04L.16-.2L.28-.08V.2Z'}>
            <title>{`${game.players[b.p].name}'s ${b.kind}`}</title>
          </path>
        );
      })}

      {spots?.ids.map((id) => {
        if (spots.kind === 'trail') return <line key={id} {...line(id, 0.22)} className="spot spot-line" {...pick(id, `Build trail ${id}`)} />;
        const at = spots.kind === 'frost' ? g.hexes[id] : g.vertices[id];
        return (
          <circle key={id} cx={at.x} cy={at.y} r={spots.kind === 'frost' ? 0.62 : spots.kind === 'lodge' ? 0.32 : 0.17} className="spot"
            {...pick(id, spots.kind === 'frost' ? `Move frost to hex ${id}` : `Build ${spots.kind} ${id}`)} />
        );
      })}
    </svg>
  );
}
