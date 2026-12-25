import type { Action } from '../game/types';
import { randomCode } from './code';
import { HostRoom, createRoom, type SavedRoom } from './hostRoom';
import { hostPeer, joinPeer } from './peer';
import type { ClientMessage, Conn, HostMessage, RoomView } from './protocol';

export interface Session {
  screen: 'home' | 'connecting' | 'room';
  role: 'host' | 'guest';
  code: string;
  room: RoomView | null;
  /** False while a guest has lost the host, or the host can't accept new guests. */
  online: boolean;
  /** Short-lived message about something that just failed. */
  toast: { id: number; text: string } | null;
  /** Shown on the home screen, e.g. why joining failed. */
  notice: string | null;
}

const HOST_KEY = 'emberwood.hosted';
const NAME_KEY = 'emberwood.name';
const TAB_KEY = 'emberwood.tab';
const tokenKey = (code: string) => `emberwood.seat.${code}`;

const idle: Session = { screen: 'home', role: 'guest', code: '', room: null, online: false, toast: null, notice: null };
let state = idle;
const subscribers = new Set<() => void>();
let teardown: () => void = () => {};
let send: (msg: ClientMessage) => void = () => {};
let room: HostRoom | null = null;

function set(change: Partial<Session>) {
  state = { ...state, ...change };
  subscribers.forEach((fn) => fn());
}

let toastId = 0;
export const toast = (text: string) => set({ toast: { id: ++toastId, text } });

export const store = {
  subscribe: (fn: () => void) => {
    subscribers.add(fn);
    return () => void subscribers.delete(fn);
  },
  get: () => state,
};

export const savedName = () => localStorage.getItem(NAME_KEY) ?? '';

export function savedRoom(): SavedRoom | null {
  try {
    const saved = JSON.parse(localStorage.getItem(HOST_KEY) ?? 'null') as SavedRoom | null;
    return saved?.version === 1 ? saved : null;
  } catch {
    return null;
  }
}

/** Remembers what this tab was doing, so a refresh returns to it. */
const rememberTab = (role: Session['role'], code: string) =>
  sessionStorage.setItem(TAB_KEY, JSON.stringify({ role, code }));

function goHome(notice: string | null) {
  teardown();
  teardown = () => {};
  send = () => {};
  room = null;
  sessionStorage.removeItem(TAB_KEY);
  state = idle;
  set({ notice });
}

function host(saved: SavedRoom) {
  const mine = new HostRoom(saved, {
    view: (view) => set({ room: view }),
    error: toast,
    save: (r) => localStorage.setItem(HOST_KEY, JSON.stringify(r)),
  });
  room = mine;
  send = (msg) => mine.handle('host', msg);
  rememberTab('host', saved.code);
  set({ ...idle, screen: 'room', role: 'host', code: saved.code });
  mine.open();
  const stop = hostPeer(saved.code, { conn: (c) => mine.accept(c), online: (online) => set({ online }) });
  teardown = () => {
    mine.close();
    stop();
  };
}

export function hostNew(name: string) {
  localStorage.setItem(NAME_KEY, name);
  host(createRoom(randomCode(), name));
}

export function hostResume() {
  const saved = savedRoom();
  if (saved) host(saved);
}

export function join(code: string, name: string) {
  localStorage.setItem(NAME_KEY, name);
  let token = localStorage.getItem(tokenKey(code));
  if (!token) localStorage.setItem(tokenKey(code), (token = crypto.randomUUID()));
  let conn: Conn | null = null;
  let cancel = () => {};
  let retry: ReturnType<typeof setTimeout>;
  let stopped = false;
  let joined = false;
  rememberTab('guest', code);
  set({ ...idle, screen: 'connecting', role: 'guest', code });

  const attempt = () => {
    if (stopped) return;
    cancel = joinPeer(code, {
      open: (c) => {
        conn = c;
        c.onMessage((raw) => {
          const msg = raw as HostMessage;
          if (stopped) return;
          if (msg.type === 'room') {
            joined = true;
            set({ screen: 'room', room: msg.room, online: true });
          } else if (msg.type === 'error') toast(msg.message);
          else if (msg.type === 'rejected') goHome(msg.message);
        });
        c.onClose(() => {
          conn = null;
          cancel();
          again();
        });
        c.send({ type: 'hello', token, name });
      },
      fail: (why) => {
        // Once seated, keep trying: the host may just be reloading.
        if (joined || why === 'unreachable' && state.room) again();
        else if (!stopped)
          goHome(
            why === 'not-found'
              ? 'No open room has that code. Check it, and make sure the host has the room open.'
              : "Couldn't connect to the room. Check your connection, or try another network: some block direct connections.",
          );
      },
    });
  };
  const again = () => {
    if (stopped) return;
    set({ online: false });
    clearTimeout(retry);
    retry = setTimeout(attempt, 2_000);
  };
  send = (msg) => (conn ? conn.send(msg) : toast('Reconnecting to the host…'));
  teardown = () => {
    stopped = true;
    clearTimeout(retry);
    conn?.close();
    cancel();
  };
  attempt();
}

export const act = (action: Action) => send({ type: 'action', action });
export const setProfile = (p: { name?: string; color?: string }) => {
  if (p.name) localStorage.setItem(NAME_KEY, p.name);
  send({ type: 'profile', ...p });
};
export const setReady = (ready: boolean) => send({ type: 'ready', ready });

export const hostControls = {
  configure: (c: { mapId?: string; goal?: number }) => room?.configure(c),
  kick: (id: string) => room?.kick(id),
  start: () => room?.start(),
  backToLobby: () => room?.backToLobby(),
};

/** Leaves the room. A host's game stays saved so it can be resumed. */
export function leave() {
  if (state.role === 'guest' && state.room && !state.room.game && state.online) send({ type: 'leave' });
  goHome(null);
}

/** Picks up where this tab left off, or returns an invite code from the link. */
export function boot(): string {
  const invite = /^#join=([A-Za-z0-9]+)/.exec(location.hash)?.[1] ?? '';
  // Keep the code out of the address bar so screen sharing doesn't show it.
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  addEventListener('pagehide', () => {
    // Tell the others right away instead of waiting for a timeout.
    if (state.role === 'guest') teardown();
  });
  if (invite) return invite;
  try {
    const tab = JSON.parse(sessionStorage.getItem(TAB_KEY) ?? 'null') as { role: string; code: string } | null;
    if (tab?.role === 'host' && savedRoom()?.code === tab.code) hostResume();
    else if (tab?.role === 'guest') join(tab.code, savedName());
  } catch {
    sessionStorage.removeItem(TAB_KEY);
  }
  return '';
}
