export const RESOURCES = ['timber', 'clay', 'fleece', 'berries', 'iron'] as const;
export type Resource = (typeof RESOURCES)[number];
export type Bundle = Record<Resource, number>;
export type Terrain = Resource | 'barren';

export const CARDS = ['warden', 'tale', 'trailblazing', 'harvest', 'market'] as const;
export type Card = (typeof CARDS)[number];

export type HarborKind = Resource | 'any';
export interface Harbor {
  edge: number;
  kind: HarborKind;
}

export interface Seat {
  id: string;
  name: string;
  color: string;
}

export interface Player extends Seat {
  res: Bundle;
  /** Cards that may be played now. */
  cards: Card[];
  /** Cards bought this turn; they become playable next turn. */
  fresh: Card[];
  wardens: number;
}

export interface Building {
  p: number;
  kind: 'cabin' | 'lodge';
}

export interface Offer {
  give: Bundle;
  get: Bundle;
  /** Keyed by player index. */
  replies: Record<number, 'yes' | 'no'>;
}

export type Phase =
  | 'setupCabin'
  | 'setupTrail'
  | 'roll'
  | 'discard'
  | 'frost'
  | 'steal'
  | 'main'
  | 'over';

/** Everything about a game that all players may see. */
export interface PublicState {
  mapId: string;
  goal: number;
  terrain: Terrain[];
  tokens: (number | null)[];
  harbors: Harbor[];
  buildings: Record<number, Building>;
  trails: Record<number, number>;
  frost: number;
  phase: Phase;
  turn: number;
  round: number;
  setupStep: number;
  setupVertex: number | null;
  dice: [number, number] | null;
  /** Phase to return to once the frost has been resolved. */
  resume: 'roll' | 'main';
  owed: Record<number, number>;
  victims: number[];
  freeTrails: number;
  cardPlayed: boolean;
  longest: { p: number; length: number } | null;
  warden: { p: number; count: number } | null;
  offer: Offer | null;
  bank: Bundle;
  log: string[];
  winner: number | null;
}

export interface GameState extends PublicState {
  players: Player[];
  deck: Card[];
}

export interface PlayerView extends Seat {
  resCount: number;
  cardCount: number;
  wardens: number;
  trailLength: number;
  points: number;
}

/** What one player is sent: public state plus only their own hand. */
export interface GameView extends PublicState {
  me: number;
  hand: Bundle;
  cards: Card[];
  fresh: Card[];
  deckCount: number;
  players: PlayerView[];
}

export type Action =
  | { type: 'cabin'; vertex: number }
  | { type: 'trail'; edge: number }
  | { type: 'lodge'; vertex: number }
  | { type: 'roll' }
  | { type: 'discard'; cards: Bundle }
  | { type: 'frost'; hex: number }
  | { type: 'steal'; player: number }
  | { type: 'buyCard' }
  | { type: 'playCard'; card: 'warden' | 'trailblazing' }
  | { type: 'playCard'; card: 'harvest'; picks: [Resource, Resource] }
  | { type: 'playCard'; card: 'market'; pick: Resource }
  | { type: 'bank'; give: Resource; get: Resource }
  | { type: 'offer'; give: Bundle; get: Bundle }
  | { type: 'reply'; accept: boolean }
  | { type: 'confirm'; player: number }
  | { type: 'cancelOffer' }
  | { type: 'endTurn' };

export type Rng = () => number;
export type MapTiles = Pick<PublicState, 'terrain' | 'tokens' | 'harbors'>;
