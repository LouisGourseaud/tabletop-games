import { Peer, type DataConnection } from 'peerjs';
import type { Conn } from './protocol';

const peerId = (code: string) => `emberwood-room-${code}`;
const PING_EVERY = 5_000;
const DEAD_AFTER = 20_000;

/**
 * Wraps a PeerJS connection. The host pings and guests answer, because a crashed
 * or offline browser can otherwise look connected for a long time. Guests answer
 * from the message handler, which browsers don't slow down in background tabs.
 */
function wrap(dc: DataConnection, hosting: boolean): Conn {
  const onMessage: ((m: unknown) => void)[] = [];
  const onClose: (() => void)[] = [];
  let open = true;
  let heard = Date.now();
  const finish = () => {
    if (!open) return;
    open = false;
    clearInterval(timer);
    onClose.forEach((fn) => fn());
  };
  const conn: Conn = {
    send: (m) => {
      if (open && dc.open) dc.send(JSON.stringify(m));
    },
    close: () => {
      // Let a final message flush before the channel goes away.
      setTimeout(() => dc.close(), 200);
      finish();
    },
    onMessage: (fn) => void onMessage.push(fn),
    onClose: (fn) => void onClose.push(fn),
  };
  let checked = Date.now();
  const timer = setInterval(() => {
    const now = Date.now();
    // After sleep or throttling, give the other side a fresh chance to be heard.
    if (now - checked > PING_EVERY * 2) heard = now;
    checked = now;
    if (now - heard > DEAD_AFTER) {
      dc.close();
      finish();
    } else if (hosting) conn.send({ type: 'ping' });
  }, PING_EVERY);
  dc.on('data', (raw) => {
    heard = Date.now();
    let m: unknown;
    try {
      m = JSON.parse(String(raw));
    } catch {
      return;
    }
    const type = (m as { type?: unknown } | null)?.type;
    if (type === 'ping') conn.send({ type: 'pong' });
    else if (type !== 'pong' && open) onMessage.forEach((fn) => fn(m));
  });
  dc.on('close', finish);
  dc.on('error', finish);
  return conn;
}

/** Listens for guests under the room code, retrying until told to stop. */
export function hostPeer(code: string, on: { conn: (c: Conn) => void; online: (ok: boolean) => void }): () => void {
  let stopped = false;
  let peer: Peer;
  let retry: ReturnType<typeof setTimeout>;
  const start = () => {
    if (stopped) return;
    const p = (peer = new Peer(peerId(code)));
    p.on('open', () => on.online(true));
    p.on('connection', (dc) => {
      dc.on('open', () => on.conn(wrap(dc, true)));
    });
    // Losing the signalling server doesn't affect guests who are already connected.
    p.on('disconnected', () => {
      if (stopped || p.destroyed) return;
      on.online(false);
      again(() => (p.destroyed ? start() : p.reconnect()));
    });
    p.on('error', (e) => {
      if (stopped) return;
      // The old registration lingers briefly after a reload.
      if (e.type === 'unavailable-id' || p.destroyed) {
        on.online(false);
        p.destroy();
        again(start);
      }
    });
  };
  const again = (fn: () => void) => {
    clearTimeout(retry);
    retry = setTimeout(() => !stopped && fn(), 3_000);
  };
  start();
  return () => {
    stopped = true;
    clearTimeout(retry);
    // Give goodbye messages time to leave.
    setTimeout(() => peer.destroy(), 300);
  };
}

export type JoinFailure = 'not-found' | 'unreachable';

/** Makes one attempt to reach a room. */
export function joinPeer(code: string, on: { open: (c: Conn) => void; fail: (why: JoinFailure) => void }): () => void {
  const peer = new Peer();
  let settled = false;
  const fail = (why: JoinFailure) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    peer.destroy();
    on.fail(why);
  };
  const timer = setTimeout(() => fail('unreachable'), 20_000);
  peer.on('open', () => {
    if (settled) return;
    const dc = peer.connect(peerId(code), { reliable: true });
    dc.on('open', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      on.open(wrap(dc, false));
    });
    dc.on('error', () => fail('unreachable'));
  });
  peer.on('error', (e) => fail(e.type === 'peer-unavailable' ? 'not-found' : 'unreachable'));
  return () => {
    settled = true;
    clearTimeout(timer);
    setTimeout(() => peer.destroy(), 300);
  };
}
