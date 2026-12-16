// One place that loads every JSON file and gives it a TypeScript type.
// The rest of the game imports from here, never from the .json files directly,
// so a typo in a stat name is caught by the compiler.
import unitsJson from './units.json';
import bossesJson from './bosses.json';
import territoriesJson from './territories.json';
import battleJson from './battle.json';

export type UnitType = 'melee' | 'ranged' | 'fire' | 'splash' | 'charge';

export interface UnitDef {
  id: string;
  name: string;
  cost: number;
  hp: number;
  damage: number;
  attackEvery: number; // seconds between attacks
  range: number;       // pixels
  speed: number;       // pixels per second
  cooldown: number;    // seconds before the card can be used again
  type: UnitType;
  unlock: string;      // 'start' or the boss id that unlocks it
}

export interface BossDef {
  id: string;
  name: string;
  chapter: number;
  district: string;
  hp: number;
  ability: string;
  abilityText: string;
}

export interface District {
  id: string;
  name: string;
  coinsPerMinute: number;
  boss: string;
}

export interface Territory {
  id: string;
  name: string;
  district: string;
  neighbours: string[];
  isBoss: boolean;
}

// How the enemy side earns coins and how often it tries to deploy a unit.
export interface EnemyConfig {
  startCoins: number;
  coinsPerSecond: number;
  coinCap: number;
  spawnMin: number; // seconds between deploys, lower bound
  spawnMax: number; // seconds between deploys, upper bound
}

export interface BattleConfig {
  lanes: number;
  startCoins: number;
  coinsPerSecond: number;
  coinCap: number;
  baseHp: number;
  timeLimitSeconds: number;
  deck: string[]; // unit ids on the cards in a quick battle (Phase 4 replaces this with the player's crew)
  enemy: EnemyConfig;
}

export const UNITS = unitsJson as UnitDef[];
export const BOSSES = bossesJson as BossDef[];
export const DISTRICTS = territoriesJson.districts as District[];
export const TERRITORIES = territoriesJson.territories as Territory[];
export const BATTLE = battleJson as BattleConfig;

export const unitById = (id: string): UnitDef => {
  const u = UNITS.find((x) => x.id === id);
  if (!u) throw new Error(`Unknown unit id: ${id}`);
  return u;
};
