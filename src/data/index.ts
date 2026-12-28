// One place that loads every JSON file and gives it a TypeScript type.
// The rest of the game imports from here, never from the .json files directly,
// so a typo in a stat name is caught by the compiler.
import unitsJson from './units.json';
import bossesJson from './bosses.json';
import territoriesJson from './territories.json';
import battleJson from './battle.json';
import heroJson from './hero.json';
import difficultyJson from './difficulty.json';
import economyJson from './economy.json';
import stylesJson from './styles.json';
import mapsJson from './maps.json';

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
  unlock: string;      // 'start', or the boss id / territory id you must beat to get it

  short: string;       // short name for the counter hints on cards
  strongVs: string[];  // unit ids this unit deals extra damage to (from the design doc)
  weakVs: string[];    // unit ids this unit deals reduced damage to

  // Optional extras, only on the units that use them:
  minRange?: number;      // can't shoot targets closer than this (rocket)
  splashRadius?: number;  // blast radius (rocket) or size of the fire patch (molotov)
  splashFactor?: number;  // share of damage that splash victims take (rocket)
  burnSeconds?: number;   // how long the fire patch on the ground lasts (molotov); 'damage' is fire damage per second
  igniteSeconds?: number; // how long a unit hit by fire keeps burning (molotov)
  spreadSeconds?: number; // how long a unit that catches fire from a burning neighbour burns
  spreadRadius?: number;  // how close a unit must stand to a burning one to catch fire
  rangedResist?: number;  // multiplier on damage taken from ranged attackers (brute shield)
  ramCost?: number;       // HP the car loses for each unit it rams
  cleave?: number;        // melee hits also strike everyone else in reach for this share of damage (bosses)
  boss?: boolean;         // big, can't be blocked by friends, more units can surround him
  structure?: boolean;    // never moves or attacks by itself (the sniper nest)
}

export interface HeroDef extends UnitDef {
  downCooldown: number; // seconds before the hero can be redeployed after he falls
  rally: { cooldown: number; duration: number; attackSpeedMult: number };
}

export interface HeatConfig {
  perDamage: number; // heat gained per point of damage dealt, by either side
  warning: number;   // seconds of warning before the van drives
  vanDamage: number; // damage to every unit the van hits
  vanSpeed: number;  // pixels per second
}

// A boss is a unit with extra rules. Everything a unit has (hp, damage, range...)
// works the same way; 'skill' holds the numbers for his special ability.
export type BossAbility = 'rage' | 'knife_volley' | 'chain_pull' | 'mortar' | 'three_stage';

export interface BossDef extends UnitDef {
  chapter: number;
  district: string;
  ability: BossAbility;
  abilityText: string; // what he does, shown before the fight
  tip: string;         // how to beat him, shown after a defeat
  arriveAt: number;    // seconds into the battle before he walks in
  escort: { difficulty: DifficultyId; income: number }; // how his gang plays and earns
  skill: Record<string, number>;
}

export interface District {
  id: string;
  name: string;
  coinsPerMinute: number;     // income from each sub-area you own here
  bossCoinsPerMinute: number; // income from the main area
  boss: string;
  loot: number;       // coins for each new star earned here (a main area pays more, see bossLootFactor)
}

export interface Territory {
  id: string;
  name: string;        // the cover name players see
  business: string;    // what really goes on inside. Never shown on the map; the story can reveal it
  district: string;
  isBoss: boolean;     // the main area, after 10 sub-areas
  start?: boolean;     // can be attacked from the very beginning
  x: number;           // position on its district's screen
  y: number;
  difficulty: DifficultyId;
  style: StyleId;      // how this gang likes to fight
  level: number;       // the gang's unit level (1 to 5), same bonus per level as yours
  backup: number;      // units in each surprise attack and in the hideout's call for backup (0 = none)
  hideoutHp: number;
  enemies: string[];   // unit ids this gang uses
  income: number;      // this gang's coins per second (for a boss: his backup's income)
}

// A gang style bends the difficulty numbers, so two places next to each other play differently.
export type StyleId = 'mixed' | 'rush' | 'heavy' | 'guard';
export interface StyleDef {
  name: string;
  text: string;
  startCoins: number;   // extra coins at the start
  speed: number;        // multiplies its thinking time (lower = faster)
  pushBudget: number;   // these three multiply the difficulty's value
  defendAt: number;
  trickleEvery: number;
}

export type SafehouseUpgrade = 'hp' | 'coins' | 'slot';

// Permanent bonuses for every 5th place.
export type PerkKind = 'startCoins' | 'baseHp' | 'income' | 'heroReturn' | 'recharge';
export interface Perk { place: string; kind: PerkKind; value: number; text: string }

export interface EconomyConfig {
  startCash: number;
  offlineCapHours: number;
  crewSize: number;                // unit cards you can bring before the 'slot' upgrade
  battleCoinsPerTerritory: number; // extra coins per second in battle for each territory owned
  maxLevel: number;
  levelBonus: number;   // +10% HP and damage per level
  levelCosts: number[]; // price of level 2, 3, 4, 5, multiplied by the unit's costFactor
  costFactor: Record<string, number>;
  // How much cash you can hold. Each district you reach allows more storage levels.
  storage: { capacity: number[]; costs: number[]; topLevelByDistrict: number[] };
  safehouse: Record<SafehouseUpgrade, { name: string; text: string; perLevel: number; costs: number[]; needs?: string }>;
  perks: Perk[];
  bossLootFactor: number;
  stars: { baseShare: number; seconds: number; bossSeconds: number };
  raid: {
    everyMin: number; // battles between raids
    everyMax: number;
    minTerritories: number; // no raids until you own this many normal territories
    seconds: number;  // hold this long to win
    baseHp: number;   // a raided territory has only a small outpost, not your safehouse
    startCoins: number;
    incomeFactor: number; // share of that place's normal gang income
  };
}

// How the enemy side earns coins and how often it tries to deploy a unit.
export interface EnemyConfig {
  startCoins: number;
  coinsPerSecond: number;
  coinCap: number;
  spawnMin: number; // seconds between deploys, lower bound
  spawnMax: number; // seconds between deploys, upper bound
}

// A difficulty level is only numbers: how much the enemy earns and how well it plays.
export type DifficultyId = 'easy' | 'normal' | 'hard';

export interface DifficultyDef extends EnemyConfig {
  name: string;
  skill: number;        // 0 to 1: how often it makes the right choice instead of a random one
  defendAt: number;     // how much danger a lane needs before it reacts (lower = reacts sooner)
  pushBudget: number;   // most coins it saves up for one big push
  trickleEvery: number; // while saving, send one cheap unit this often so the street is never empty
  fillPush?: boolean;   // city map: spend the whole push budget, not just one combo
}

export interface BattleConfig {
  lanes: number;
  startCoins: number;
  coinsPerSecond: number;
  moveScale: number; // multiplies every unit's walking speed (lower = slower battles)
  coinCap: number;
  baseHp: number;
  timeLimitSeconds: number;
  bossTimeLimitSeconds: number;
  guardedBase: number; // share of damage the hideout takes while its boss is alive
  deck: string[]; // unit ids on the cards in a quick battle (Phase 4 replaces this with the player's crew)
  heat: HeatConfig;
  counter: { strong: number; weak: number }; // damage multipliers for strongVs / weakVs
  meleeFrontage: number; // how many melee units can attack one target at once; the rest wait behind
}

export const UNITS = unitsJson as UnitDef[];
export const BOSSES = bossesJson as unknown as BossDef[];
export const DIFFICULTY = difficultyJson as Record<DifficultyId, DifficultyDef>;
export const DISTRICTS = territoriesJson.districts as unknown as District[];
export const TERRITORIES = territoriesJson.territories as unknown as Territory[];
export const BATTLE = battleJson as BattleConfig;
export const HERO = heroJson as HeroDef;
export const ECONOMY = economyJson as EconomyConfig;
// A painted map for a district. All positions are pixels in the original picture,
// so they can be read straight from any image editor (or the map's position tool).
export interface MapArt {
  image: string; // file under public/
  width: number; // width of the original picture in pixels
  places: Record<string, {
    building: [number, number, number]; // middle of the building and its size (radius)
    road: number[][]; // road from the previous place to this one; the last point is where the pin stands
  }>;
}
export const MAPS = mapsJson as unknown as Record<string, MapArt | undefined>;
export const STYLES = stylesJson as Record<StyleId, StyleDef>;

export const unitById = (id: string): UnitDef => {
  const u = UNITS.find((x) => x.id === id);
  if (!u) throw new Error(`Unknown unit id: ${id}`);
  return u;
};

export const bossById = (id: string): BossDef => {
  const b = BOSSES.find((x) => x.id === id);
  if (!b) throw new Error(`Unknown boss id: ${id}`);
  return b;
};

export const territoryById = (id: string): Territory => {
  const t = TERRITORIES.find((x) => x.id === id);
  if (!t) throw new Error(`Unknown territory id: ${id}`);
  return t;
};

export const districtOf = (t: Territory): District => DISTRICTS.find((d) => d.id === t.district)!;

/** Coins per minute from one place. */
export const incomeOf = (t: Territory): number => (t.isBoss ? districtOf(t).bossCoinsPerMinute : districtOf(t).coinsPerMinute);

/** Coins for one new star at this place. */
export const lootOf = (t: Territory): number => districtOf(t).loot * (t.isBoss ? ECONOMY.bossLootFactor : 1);

/** The gang's numbers at one place: its difficulty, bent by its style, with its own income. */
export function gangOf(t: Territory): DifficultyDef {
  const d = DIFFICULTY[t.difficulty];
  const s = STYLES[t.style];
  return {
    ...d,
    startCoins: d.startCoins + s.startCoins,
    coinsPerSecond: t.income,
    spawnMin: d.spawnMin * s.speed,
    spawnMax: d.spawnMax * s.speed,
    pushBudget: d.pushBudget * s.pushBudget,
    defendAt: d.defendAt * s.defendAt,
    trickleEvery: d.trickleEvery * s.trickleEvery,
    fillPush: true,
  };
}

/** Who or where unlocks this unit, for the 'Locked' cards. */
export const unlockText = (def: UnitDef): string => {
  const boss = BOSSES.find((b) => b.id === def.unlock);
  return boss ? `Beat ${boss.name}` : `Take ${territoryById(def.unlock).name}`;
};

/** A copy of a unit (or boss) with its level bonus applied. Level 1 returns the original. */
export function atLevel<T extends UnitDef>(def: T, level: number): T {
  if (level <= 1) return def;
  const k = 1 + ECONOMY.levelBonus * (level - 1);
  const out: T = { ...def, hp: Math.round(def.hp * k), damage: +(def.damage * k).toFixed(1) };
  const skill = (def as Partial<BossDef>).skill;
  if (skill) {
    // a boss ability gets stronger too, but only its damage and HP numbers, never its timing
    (out as unknown as BossDef).skill = Object.fromEntries(
      Object.entries(skill).map(([key, v]) => [key, /(hp|damage)$/i.test(key) ? Math.round(v * k) : v]),
    );
  }
  return out;
}
