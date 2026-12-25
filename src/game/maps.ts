import type { HarborKind, Terrain } from './types';

export interface MapDef {
  id: string;
  name: string;
  description: string;
  /** Hexes per row; neighbouring rows must differ by exactly one. */
  rows: number[];
  terrain: Partial<Record<Terrain, number>>;
  /** One number per non-barren hex. */
  tokens: number[];
  harbors: HarborKind[];
  minPlayers: number;
  maxPlayers: number;
  defaultGoal: number;
}

export const MAPS: MapDef[] = [
  {
    id: 'classic',
    name: 'Classic Valley',
    description: '19 hexes in rows of 3-4-5-4-3. Terrain, numbers and harbors are shuffled every game.',
    rows: [3, 4, 5, 4, 3],
    terrain: { timber: 4, berries: 4, fleece: 4, clay: 3, iron: 3, barren: 1 },
    tokens: [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12],
    harbors: ['any', 'any', 'any', 'any', 'timber', 'clay', 'fleece', 'berries', 'iron'],
    minPlayers: 2,
    maxPlayers: 4,
    defaultGoal: 10,
  },
];

export function getMap(id: string): MapDef {
  const map = MAPS.find((m) => m.id === id);
  if (!map) throw new Error(`Unknown map: ${id}`);
  return map;
}
