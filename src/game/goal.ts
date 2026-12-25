import { geometry } from './geometry';
import { getMap } from './maps';
import { LIMITS } from './rules';

export const MIN_GOAL = 3;

/**
 * Highest goal we allow for a map and player count.
 *
 * A cabin blocks its own corner and at most three neighbours, so however badly
 * everyone spaces themselves, a full board holds at least corners / 4 buildings,
 * and somebody owns at least an equal share of them. We count those as lodges
 * while pieces last, plus one of the two bonuses. Trails can still wall players
 * in, so this is a cautious estimate rather than a proof; tests back it up with
 * simulated games.
 */
export function maxGoal(mapId: string, players: number): number {
  const sites = Math.ceil(geometry(mapId).vertices.length / 4);
  const share = Math.ceil(sites / Math.max(1, players));
  const lodges = Math.min(share, LIMITS.lodge);
  const cabins = Math.min(share - lodges, LIMITS.cabin);
  return lodges * 2 + cabins + 2;
}

/** Why a game can't start with these settings, or null if it can. */
export function setupProblem(mapId: string, players: number, goal: number): string | null {
  const map = getMap(mapId);
  if (players < map.minPlayers) return `${map.name} needs at least ${map.minPlayers} players.`;
  if (players > map.maxPlayers) return `${map.name} fits at most ${map.maxPlayers} players.`;
  if (!Number.isInteger(goal) || goal < MIN_GOAL) return `The goal must be at least ${MIN_GOAL} points.`;
  const max = maxGoal(mapId, players);
  if (goal > max) return `${goal} points may be impossible with ${players} players on this map. Maximum: ${max}.`;
  return null;
}
