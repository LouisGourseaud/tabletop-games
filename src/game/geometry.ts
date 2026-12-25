import { getMap } from './maps';

export interface Hex { id: number; x: number; y: number; corners: number[]; neighbors: number[] }
export interface Vertex { id: number; x: number; y: number; hexes: number[]; edges: number[]; near: number[] }
export interface Edge { id: number; a: number; b: number; hexes: number[] }
export interface Geometry {
  hexes: Hex[];
  vertices: Vertex[];
  edges: Edge[];
  /** Shoreline edges, in order around the island. */
  coast: number[];
}

const cache = new Map<string, Geometry>();

/** Board layout in units of one hex radius, pointy side up. */
export function geometry(mapId: string): Geometry {
  let g = cache.get(mapId);
  if (!g) cache.set(mapId, (g = build(getMap(mapId).rows)));
  return g;
}

export function build(rows: number[]): Geometry {
  const hexes: Hex[] = [];
  const vertices: Vertex[] = [];
  const edges: Edge[] = [];
  const vertexAt = new Map<string, number>();
  const edgeAt = new Map<string, number>();

  rows.forEach((n, row) => {
    for (let i = 0; i < n; i++) {
      const id = hexes.length;
      const x = Math.sqrt(3) * (i - (n - 1) / 2);
      const y = 1.5 * (row - (rows.length - 1) / 2);
      const corners: number[] = [];
      for (let k = 0; k < 6; k++) {
        const angle = (Math.PI / 3) * k - Math.PI / 6;
        const vx = x + Math.cos(angle);
        const vy = y + Math.sin(angle);
        const key = `${Math.round(vx * 100)},${Math.round(vy * 100)}`;
        let v = vertexAt.get(key);
        if (v === undefined) {
          v = vertices.length;
          vertexAt.set(key, v);
          vertices.push({ id: v, x: vx, y: vy, hexes: [], edges: [], near: [] });
        }
        vertices[v].hexes.push(id);
        corners.push(v);
      }
      hexes.push({ id, x, y, corners, neighbors: [] });
      corners.forEach((a, k) => {
        const b = corners[(k + 1) % 6];
        const key = a < b ? `${a}-${b}` : `${b}-${a}`;
        let e = edgeAt.get(key);
        if (e === undefined) {
          e = edges.length;
          edgeAt.set(key, e);
          edges.push({ id: e, a, b, hexes: [] });
          vertices[a].edges.push(e);
          vertices[b].edges.push(e);
          vertices[a].near.push(b);
          vertices[b].near.push(a);
        }
        edges[e].hexes.push(id);
      });
    }
  });

  for (const { hexes: h } of edges) {
    if (h.length === 2) {
      hexes[h[0]].neighbors.push(h[1]);
      hexes[h[1]].neighbors.push(h[0]);
    }
  }
  return { hexes, vertices, edges, coast: walkCoast(vertices, edges) };
}

function walkCoast(vertices: Vertex[], edges: Edge[]): number[] {
  const isCoast = (e: number) => edges[e].hexes.length === 1;
  const first = edges.findIndex((e) => e.hexes.length === 1);
  const coast = [first];
  let at = edges[first].b;
  for (;;) {
    const last = coast[coast.length - 1];
    const next = vertices[at].edges.find((e) => e !== last && isCoast(e))!;
    if (next === first) return coast;
    coast.push(next);
    at = edges[next].a === at ? edges[next].b : edges[next].a;
  }
}
