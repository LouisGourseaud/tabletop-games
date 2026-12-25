import { RuleError, apply, newGame, viewFor } from '../game/engine';
import { maxGoal, setupProblem } from '../game/goal';
import { MAPS, getMap } from '../game/maps';
import type { GameState, Rng } from '../game/types';
import type { ClientMessage, Conn, HostMessage, RoomView } from './protocol';
import { COLORS } from './protocol';

interface Seated {
  id: string;
  /** Secret that lets this browser reclaim the seat. Never sent to others. */
  token: string;
  name: string;
  color: string;
  ready: boolean;
}

export interface SavedRoom {
  version: 1;
  code: string;
  mapId: string;
  goal: number;
  members: Seated[];
  game: GameState | null;
}

const cryptoRng: Rng = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
const cleanName = (raw: unknown) =>
  (typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, 16) : '') || 'Guest';

export function createRoom(code: string, name: string): SavedRoom {
  const map = MAPS[0];
  const host = { id: 'host', token: '', name: cleanName(name), color: COLORS[0], ready: true };
  return { version: 1, code, mapId: map.id, goal: map.defaultGoal, members: [host], game: null };
}

/**
 * The authoritative room, living in the host's browser. Members send requests;
 * this checks them and sends everyone their own view. members[0] is the host.
 */
export class HostRoom {
  private conns = new Map<string, Conn>();

  constructor(
    private room: SavedRoom,
    private listeners: {
      view: (view: RoomView) => void;
      error: (message: string) => void;
      save: (room: SavedRoom) => void;
    },
    private rng: Rng = cryptoRng,
  ) {}

  /** Publishes the first view. Separate from the constructor so callers hold the room first. */
  open() {
    this.publish();
  }

  accept(conn: Conn) {
    let id: string | null = null;
    conn.onMessage((raw) => {
      if (!raw || typeof raw !== 'object') return;
      const msg = raw as ClientMessage;
      if (id === null) {
        if (msg.type === 'hello') id = this.join(conn, msg);
      } else if (this.conns.get(id) === conn) this.handle(id, msg);
    });
    conn.onClose(() => {
      // A stale connection must not knock out the one that replaced it.
      if (id === null || this.conns.get(id) !== conn) return;
      this.conns.delete(id);
      if (!this.room.game) this.removeMember(id);
      this.publish();
    });
  }

  private join(conn: Conn, msg: Extract<ClientMessage, { type: 'hello' }>): string | null {
    const reject = (message: string) => {
      this.send(conn, { type: 'rejected', message });
      return null;
    };
    if (typeof msg.token !== 'string' || msg.token.length < 16) return reject('That join request was invalid.');
    let member = this.room.members.find((m) => m.token === msg.token);
    if (!member) {
      if (this.room.game) return reject('This game has already started.');
      if (this.room.members.length >= getMap(this.room.mapId).maxPlayers) return reject('This room is full.');
      const taken = new Set(this.room.members.map((m) => m.color));
      member = {
        id: crypto.randomUUID(),
        token: msg.token,
        name: cleanName(msg.name),
        color: COLORS.find((c) => !taken.has(c))!,
        ready: false,
      };
      this.room.members.push(member);
      this.fitGoal();
    }
    const old = this.conns.get(member.id);
    this.conns.set(member.id, conn);
    if (old) {
      this.send(old, { type: 'rejected', message: 'You joined this room from another tab.' });
      old.close();
    }
    this.publish();
    return member.id;
  }

  /** A request from any member; the host's own UI calls this with id "host". */
  handle(id: string, msg: ClientMessage) {
    const member = this.room.members.find((m) => m.id === id);
    if (!member) return;
    switch (msg.type) {
      case 'profile':
        if (this.room.game) return;
        if (msg.name !== undefined) member.name = cleanName(msg.name);
        if (msg.color !== undefined) {
          const free = COLORS.some((c) => c === msg.color) && !this.room.members.some((m) => m !== member && m.color === msg.color);
          if (!free) return this.fail(id, 'That color is taken.');
          member.color = msg.color;
        }
        break;
      case 'ready':
        member.ready = msg.ready === true;
        break;
      case 'leave': {
        if (id === 'host' || this.room.game) return;
        const conn = this.conns.get(id);
        this.conns.delete(id);
        this.removeMember(id);
        conn?.close();
        break;
      }
      case 'action': {
        const game = this.room.game;
        if (!game || !msg.action || typeof msg.action !== 'object') return;
        try {
          this.room.game = apply(game, game.players.findIndex((p) => p.id === id), msg.action, this.rng);
        } catch (e) {
          if (!(e instanceof RuleError)) console.error(e);
          return this.fail(id, e instanceof RuleError ? e.message : "That didn't work.");
        }
        break;
      }
      default:
        return;
    }
    this.publish();
  }

  // --- Host-only controls ---

  configure(change: { mapId?: string; goal?: number }) {
    if (this.room.game) return;
    if (change.mapId) {
      this.room.mapId = getMap(change.mapId).id;
      this.room.goal = getMap(change.mapId).defaultGoal;
      this.fitGoal();
    }
    if (change.goal !== undefined) this.room.goal = change.goal;
    this.publish();
  }

  kick(id: string) {
    if (id === 'host' || this.room.game) return;
    const conn = this.conns.get(id);
    this.conns.delete(id);
    this.removeMember(id);
    if (conn) {
      this.send(conn, { type: 'rejected', message: 'The host removed you from the room.' });
      conn.close();
    }
    this.publish();
  }

  start() {
    const problem = this.problem();
    if (this.room.game || problem) return this.listeners.error(problem ?? 'The game has already started.');
    this.room.game = newGame(this.room.mapId, this.room.goal, this.room.members, this.rng);
    this.publish();
  }

  /** Ends the current game and brings everyone still connected back to the lobby. */
  backToLobby() {
    this.room.game = null;
    this.room.members = this.room.members.filter((m) => m.id === 'host' || this.conns.has(m.id));
    for (const m of this.room.members) m.ready = m.id === 'host';
    this.publish();
  }

  /** Hangs up on everyone. Mid-game, guests keep retrying so the host can resume. */
  close() {
    const paused = this.room.game && this.room.game.phase !== 'over';
    for (const conn of this.conns.values()) {
      if (!paused) this.send(conn, { type: 'rejected', message: 'The host closed the room.' });
      conn.close();
    }
    this.conns.clear();
  }

  // --- Internals ---

  private removeMember(id: string) {
    this.room.members = this.room.members.filter((m) => m.id !== id);
  }

  /** Lowers a goal that only became too high because the player count or map changed. */
  private fitGoal() {
    this.room.goal = Math.min(this.room.goal, maxGoal(this.room.mapId, this.room.members.length));
  }

  private problem(): string | null {
    const { mapId, members, goal } = this.room;
    const setup = setupProblem(mapId, members.length, goal);
    if (setup) return setup;
    const waiting = members.filter((m) => !m.ready).map((m) => m.name);
    return waiting.length ? `Waiting for ${waiting.join(', ')} to be ready.` : null;
  }

  private viewOf(id: string): RoomView {
    const { game, mapId, goal, members } = this.room;
    return {
      you: id,
      mapId,
      goal,
      problem: this.problem(),
      members: members.map((m) => ({
        id: m.id, name: m.name, color: m.color, ready: m.ready,
        host: m.id === 'host', connected: m.id === 'host' || this.conns.has(m.id),
      })),
      game: game && viewFor(game, game.players.findIndex((p) => p.id === id)),
    };
  }

  private publish() {
    this.listeners.save(this.room);
    for (const [id, conn] of [...this.conns]) this.send(conn, { type: 'room', room: this.viewOf(id) });
    this.listeners.view(this.viewOf('host'));
  }

  private fail(id: string, message: string) {
    if (id === 'host') this.listeners.error(message);
    else {
      const conn = this.conns.get(id);
      if (conn) this.send(conn, { type: 'error', message });
    }
  }

  private send(conn: Conn, message: HostMessage) {
    conn.send(message);
  }
}
