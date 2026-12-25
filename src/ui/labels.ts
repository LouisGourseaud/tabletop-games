import type { Card, Resource, Terrain } from '../game/types';

export const ICON: Record<Resource, string> = { timber: '🪵', clay: '🏺', fleece: '🧶', berries: '🫐', iron: '⛏️' };

export const GROUND: Record<Terrain, string> = {
  timber: '#2f5244', clay: '#9c5b41', fleece: '#8fa86a', berries: '#5d5483', iron: '#687480', barren: '#b9b2a2',
};

export const CARD_INFO: Record<Card, { name: string; text: string }> = {
  warden: { name: 'Warden', text: 'Move the frost and take a card from a neighbor of its new hex.' },
  tale: { name: 'Fireside Tale', text: 'Worth 1 point. Stays hidden until you win.' },
  trailblazing: { name: 'Trailblazing', text: 'Build 2 trails for free.' },
  harvest: { name: 'Good Harvest', text: 'Take any 2 resources from the bank.' },
  market: { name: 'Market Day', text: 'Name a resource. Everyone gives you all of theirs.' },
};
