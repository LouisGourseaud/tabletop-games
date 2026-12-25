import { useRef } from 'react';
import { CARDS } from '../game/types';
import { CARD_INFO } from './labels';

export function RulesButton() {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button className="small" onClick={() => ref.current?.showModal()}>Rules</button>
      <dialog ref={ref} className="card rules">
        <h1>How to play</h1>
        <p>Be the first to reach the points goal on your own turn. Cabins are worth 1 point and lodges 2.</p>
        <h2>Getting settled</h2>
        <p>Everyone places a cabin and a trail, then does it again in reverse order. Your second cabin gives you one resource from each hex it touches. Cabins always need at least two steps between them.</p>
        <h2>Your turn</h2>
        <p>Roll the dice. Hexes showing that number produce for every building on their corners: 1 for a cabin, 2 for a lodge. Then trade and build as much as you like.</p>
        <p>New trails must connect to your own network, and new cabins must sit on one of your trails.</p>
        <h2>Rolling a 7</h2>
        <p>Anyone with more than 7 resources loses half, rounded down. You then move the frost, which stops its hex producing, and take a random resource from a player beside it.</p>
        <h2>Trading</h2>
        <p>Offer any swap to the other players, then pick who to trade with. The bank gives 1 resource for 4 of a kind, or fewer if you've built on a harbor.</p>
        <h2>Bonuses</h2>
        <p>The longest unbroken trail (5 or more) and the most wardens played (3 or more) are worth 2 points each. Someone has to beat you to take them.</p>
        <h2>Hearth cards</h2>
        <p>Play one per turn, but not on the turn you buy it.</p>
        <ul>{CARDS.map((c) => <li key={c}><strong>{CARD_INFO[c].name}:</strong> {CARD_INFO[c].text}</li>)}</ul>
        <button className="primary" onClick={() => ref.current?.close()}>Close</button>
      </dialog>
    </>
  );
}
