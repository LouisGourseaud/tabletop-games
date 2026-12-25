import { useEffect, useState, useSyncExternalStore } from 'react';
import { leave, store } from '../net/session';
import { Game } from './Game';
import { Home } from './Home';
import { Lobby } from './Lobby';

export function App({ invite }: { invite: string }) {
  const s = useSyncExternalStore(store.subscribe, store.get);
  return (
    <>
      {s.screen === 'home' && <Home invite={invite} notice={s.notice} />}
      {s.screen === 'connecting' && (
        <main className="center">
          <div className="card narrow">
            <h1>Knocking on the door…</h1>
            <p className="muted">Connecting to the host. This can take a few seconds.</p>
            <button onClick={leave}>Cancel</button>
          </div>
        </main>
      )}
      {s.screen === 'room' && s.room && (
        <>
          {!s.online && s.role === 'guest' && (
            <div className="banner" role="status">Lost the host. The game is paused while we reconnect…</div>
          )}
          {s.room.game ? <Game room={s.room} game={s.room.game} /> : <Lobby session={s} room={s.room} />}
        </>
      )}
      <Toast toast={s.toast} />
    </>
  );
}

function Toast({ toast }: { toast: { id: number; text: string } | null }) {
  const [hidden, setHidden] = useState(0);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setHidden(toast.id), 4000);
    return () => clearTimeout(t);
  }, [toast]);
  return (
    <div className="toast-area" role="alert">
      {toast && toast.id !== hidden && <div className="toast">{toast.text}</div>}
    </div>
  );
}
