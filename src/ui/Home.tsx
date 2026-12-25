import { useState } from 'react';
import { CODE_LENGTH, cleanCode } from '../net/code';
import { hostNew, hostResume, join, savedName, savedRoom } from '../net/session';

export function Home({ invite, notice }: { invite: string; notice: string | null }) {
  const [name, setName] = useState(savedName);
  const [code, setCode] = useState(cleanCode(invite));
  const [show, setShow] = useState(false);
  const [saved] = useState(savedRoom);
  const ready = name.trim().length > 0;

  const create = () => {
    if (saved?.game && saved.game.phase !== 'over' && !confirm('Creating a new room deletes your unfinished game. Continue?')) return;
    hostNew(name);
  };

  return (
    <main className="center">
      <div className="card home">
        <p className="eyebrow">Fireside Tabletop</p>
        <h1>Emberwood</h1>
        <p>Winter is coming down the valley. Gather, trade and build trails between your cabins before the frost settles in. For 2–4 players.</p>
        {notice && <p className="notice" role="alert">{notice}</p>}
        <label>
          Your name
          <input value={name} maxLength={16} autoFocus onChange={(e) => setName(e.target.value)} placeholder="Name" />
        </label>
        <div className="split">
          <section>
            <h2>Host a game</h2>
            <button className="primary" disabled={!ready} onClick={create}>Create room</button>
            {saved && (
              <button onClick={hostResume}>{saved.game ? 'Resume my game' : 'Reopen my last room'}</button>
            )}
          </section>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              join(code, name);
            }}
          >
            <h2>Join a friend</h2>
            <div className="row">
              <input
                aria-label="Room code"
                className="code-input"
                type={show ? 'text' : 'password'}
                autoComplete="off"
                value={code}
                onChange={(e) => setCode(cleanCode(e.target.value))}
                placeholder="Room code"
              />
              <button type="button" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>
            </div>
            <button className="primary" disabled={!ready || code.length !== CODE_LENGTH}>Join room</button>
          </form>
        </div>
      </div>
    </main>
  );
}
