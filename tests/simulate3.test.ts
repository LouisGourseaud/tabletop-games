import { expect, test } from 'vitest';
import { maxGoal } from '../src/game/goal';
import { truePoints } from '../src/game/rules';
import { simulate } from './bot';

test('3-player games finish at the highest allowed goal', () => {
  const goal = maxGoal('classic', 3);
  const rounds: number[] = [];
  let stalled = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const s = simulate(3, goal, seed);
    if (s.phase !== 'over') { stalled++; continue; }
    expect(truePoints(s, s.winner!)).toBeGreaterThanOrEqual(goal);
    rounds.push(s.round);
  }
  rounds.sort((a, b) => a - b);
  console.log('3 players, goal', goal, '- stalled', stalled, '/ 60, median rounds', rounds[rounds.length >> 1]);
  expect(stalled).toBeLessThanOrEqual(3);
}, 60_000);
