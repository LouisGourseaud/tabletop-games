import { useState } from 'react';
import { MIN_GOAL, maxGoal } from '../game/goal';
import { MAPS, getMap } from '../game/maps';
import { CODE_LENGTH, inviteLink } from '../net/code';
import { COLORS, type RoomView } from '../net/protocol';
import { hostControls, leave, setProfile, setReady, toast, type Session } from '../net/session';

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} copied.`);
  } catch {
    toast(`Your browser blocked copying. Show the code and copy it by hand.`);
  }
}

export function RoomCode({ code }: { code: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="room-code">
      <span className="code" aria-label={show ? `Room code ${code}` : 'Room code hidden'}>
        {show ? code : '•'.repeat(CODE_LENGTH)}
      </span>
      <button onClick={() => setShow(!show)} aria-pressed={show}>{show ? 'Hide' : 'Show'}</button>
      <button onClick={() => copy(code, 'Room code')}>Copy code</button>
      <button onClick={() => copy(inviteLink(code), 'Invite link')}>Copy link</button>
    </div>
  );
}

export function Lobby({ session, room }: { session: Session; room: RoomView }) {
  const hosting = session.role === 'host';
  const me = room.members.find((m) => m.id === room.you)!;
  const map = getMap(room.mapId);
  const max = maxGoal(room.mapId, Math.max(room.members.length, map.minPlayers));
  const taken = new Set(room.members.map((m) => m.color));

  return (
    <main className="center">
      <div className="card lobby">
        <p className="eyebrow">Emberwood</p>
        <h1>Waiting by the fire</h1>
        <RoomCode code={session.code} />
        {hosting && !session.online && <p className="notice">Opening the room to friends…</p>}
        <div className="split">
          <section>
            <h2>Players ({room.members.length}/{map.maxPlayers})</h2>
            <ul className="members">
              {room.members.map((m) => (
                <li key={m.id}>
                  <span className="dot" style={{ background: m.color }} />
                  <span className="grow">{m.name}{m.id === room.you && ' (you)'}</span>
                  <span className="muted">{m.host ? 'Host' : m.ready ? 'Ready' : 'Not ready'}</span>
                  {hosting && !m.host && <button className="small" onClick={() => hostControls.kick(m.id)} aria-label={`Remove ${m.name}`}>Remove</button>}
                </li>
              ))}
            </ul>
            <h2>Your color</h2>
            <div className="row">
              {COLORS.map((c, i) => (
                <button
                  key={c}
                  className="swatch"
                  style={{ background: c }}
                  aria-label={`Color ${i + 1}`}
                  aria-pressed={c === me.color}
                  disabled={taken.has(c) && c !== me.color}
                  onClick={() => setProfile({ color: c })}
                />
              ))}
            </div>
          </section>
          <section>
            <h2>Map</h2>
            {MAPS.map((m) => (
              <button key={m.id} className="map" aria-pressed={m.id === room.mapId} disabled={!hosting} onClick={() => hostControls.configure({ mapId: m.id })}>
                <strong>{m.name}</strong>
                <span>{m.description}</span>
                <span className="muted">{m.minPlayers}–{m.maxPlayers} players</span>
              </button>
            ))}
            <h2>Points to win</h2>
            <div className="row">
              <button disabled={!hosting || room.goal <= MIN_GOAL} aria-label="Lower goal" onClick={() => hostControls.configure({ goal: room.goal - 1 })}>−</button>
              <strong className="goal">{room.goal}</strong>
              <button disabled={!hosting || room.goal >= 20} aria-label="Raise goal" onClick={() => hostControls.configure({ goal: room.goal + 1 })}>+</button>
              <span className={room.goal > max ? 'bad' : 'muted'}>Max {max} for {Math.max(room.members.length, map.minPlayers)} players</span>
            </div>
          </section>
        </div>
        {room.problem && <p className="notice" role="status">{room.problem}</p>}
        <div className="row end">
          <button onClick={leave}>{hosting ? 'Close room' : 'Leave'}</button>
          {hosting ? (
            <button className="primary" disabled={!!room.problem} onClick={hostControls.start}>Start game</button>
          ) : (
            <button className="primary" onClick={() => setReady(!me.ready)}>{me.ready ? 'Not ready' : "I'm ready"}</button>
          )}
        </div>
      </div>
    </main>
  );
}
