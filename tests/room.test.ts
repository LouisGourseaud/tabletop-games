import { expect, test } from 'vitest';
import { HostRoom, createRoom, type SavedRoom } from '../src/net/hostRoom';
import type { ClientMessage, Conn, HostMessage, RoomView } from '../src/net/protocol';
import { seeded } from './bot';

/** An in-memory link: what the guest sees, and ways to talk or hang up. */
function guest(room: HostRoom, token: string, name = token.slice(0, 5)) {
  let deliver = (_: unknown) => {};
  let hangUp = () => {};
  const inbox: HostMessage[] = [];
  const conn: Conn = {
    send: (m) => void inbox.push(structuredClone(m) as HostMessage),
    close: () => hangUp(),
    onMessage: (fn) => (deliver = fn),
    onClose: (fn) => (hangUp = fn),
  };
  room.accept(conn);
  deliver({ type: 'hello', token, name });
  return {
    inbox,
    say: (m: ClientMessage) => deliver(m),
    raw: (m: unknown) => deliver(m),
    drop: () => hangUp(),
    last: () => inbox[inbox.length - 1],
    view: () => (inbox.filter((m) => m.type === 'room').pop() as { room: RoomView }).room,
  };
}
const ANA = 'ana-token-1234567890';
const BEN = 'ben-token-1234567890';

function open(saved = createRoom('ABC234', 'Hostess')) {
  const out = { view: null as RoomView | null, saved: null as SavedRoom | null, errors: [] as string[] };
  const room = new HostRoom(saved, {
    view: (v) => (out.view = v), error: (e) => out.errors.push(e), save: (r) => (out.saved = structuredClone(r)),
  }, seeded(1));
  room.open();
  return { room, out };
}

test('starting waits for players, readiness and a possible goal', () => {
  const { room, out } = open();
  room.start();
  expect(out.errors.pop()).toMatch(/at least 2/);
  const ana = guest(room, ANA);
  expect(out.view!.problem).toMatch(/Waiting for ana-t/);
  ana.say({ type: 'ready', ready: true });
  expect(out.view!.problem).toBeNull();
  room.configure({ goal: 14 });
  expect(out.view!.problem).toMatch(/Maximum: 13/);
  room.start();
  expect(out.view!.game).toBeNull();
  room.configure({ goal: 10 });
  room.start();
  expect(ana.view().game!.players).toHaveLength(2);
});

test('a dropped guest gets the same seat and hand back', () => {
  const { room, out } = open();
  const ana = guest(room, ANA);
  ana.say({ type: 'ready', ready: true });
  room.start();
  const before = ana.view();
  ana.drop();
  expect(out.view!.members[1].connected).toBe(false);
  const back = guest(room, ANA);
  expect(back.view().you).toBe(before.you);
  expect(back.view().game).toEqual(before.game);
  expect(guest(room, BEN).last()).toMatchObject({ type: 'rejected', message: expect.stringMatching(/already started/) });
});

test('a second tab replaces the first without dropping the seat', () => {
  const { room, out } = open();
  const first = guest(room, ANA);
  const second = guest(room, ANA);
  expect(first.last().type).toBe('rejected');
  expect(second.view().members).toHaveLength(2);
  first.drop();
  expect(out.view!.members[1].connected).toBe(true);
});

test('the host can reload and carry on', () => {
  const { room, out } = open();
  guest(room, ANA).say({ type: 'ready', ready: true });
  room.start();
  const game = out.view!.game;
  const again = open(JSON.parse(JSON.stringify(out.saved)));
  expect(again.out.view!.game).toEqual(game);
  expect(again.out.view!.members[1].connected).toBe(false);
  expect(guest(again.room, ANA).view().game).not.toBeNull();
});

test('rooms fill up, and secrets and host powers stay with the host', () => {
  const { room, out } = open();
  const ana = guest(room, ANA);
  guest(room, BEN);
  guest(room, 'cat-token-1234567890');
  expect(guest(room, 'dan-token-1234567890').last()).toMatchObject({ type: 'rejected', message: 'This room is full.' });
  expect(JSON.stringify(ana.inbox)).not.toContain('token-');
  ana.raw({ type: 'start' });
  ana.raw({ type: 'configure', goal: 3 });
  ana.raw(null);
  ana.say({ type: 'profile', color: out.view!.members[0].color });
  expect(ana.last()).toMatchObject({ type: 'error' });
  expect(out.view!.goal).toBe(10);
  expect(out.view!.game).toBeNull();
  room.kick(out.view!.members[1].id);
  expect(out.view!.members).toHaveLength(3);
});

test('closing a lobby sends guests home, but closing mid-game only pauses', () => {
  const { room } = open();
  const ana = guest(room, ANA);
  ana.say({ type: 'ready', ready: true });
  room.start();
  room.close();
  expect(ana.last().type).toBe('room');
  const lobby = open().room;
  const ben = guest(lobby, BEN);
  lobby.close();
  expect(ben.last().type).toBe('rejected');
});
