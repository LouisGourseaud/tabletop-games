import type { Action, GameView } from '../game/types';

export const COLORS = ['#c8553d', '#3f7cac', '#e0a83a', '#6a994e', '#8e6bbf', '#e8dcc4'] as const;

export interface Member {
  id: string;
  name: string;
  color: string;
  ready: boolean;
  connected: boolean;
  host: boolean;
}

/** Everything one member needs to draw the room. */
export interface RoomView {
  you: string;
  mapId: string;
  goal: number;
  members: Member[];
  /** Why the game can't start yet, or null. */
  problem: string | null;
  game: GameView | null;
}

export type ClientMessage =
  | { type: 'hello'; token: string; name: string }
  | { type: 'profile'; name?: string; color?: string }
  | { type: 'ready'; ready: boolean }
  | { type: 'action'; action: Action }
  | { type: 'leave' }
  | { type: 'pong' };

export type HostMessage =
  | { type: 'room'; room: RoomView }
  | { type: 'error'; message: string }
  | { type: 'rejected'; message: string }
  | { type: 'ping' };

/** A two-way link to one other browser. */
export interface Conn {
  send(message: unknown): void;
  close(): void;
  onMessage(fn: (message: unknown) => void): void;
  onClose(fn: () => void): void;
}
