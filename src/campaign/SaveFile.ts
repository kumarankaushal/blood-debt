import { DISTRICTS, ECONOMY, SafehouseUpgrade, TERRITORIES } from '../data';

// Reading and writing the save in the browser's localStorage.
//
// Every save carries a version number. When a later update changes the shape of
// the save, raise SAVE_VERSION and add a step to MIGRATIONS, so players keep
// their progress instead of losing it.

export const SAVE_VERSION = 2;
const KEY = 'blood-debt-save';
const BACKUP_KEY = 'blood-debt-save-backup';

export interface SaveData {
  version: number;
  cash: number;
  lastTick: number;              // clock time (ms) up to which income has been paid
  owned: string[];               // territory ids
  stars: Record<string, number>; // best result per territory, kept even if a raid takes it
  levels: Record<string, number>; // unit id (or 'hero') -> level
  safehouse: Record<SafehouseUpgrade, number>;
  storage: number;               // storage level, 0 = the first
  crew: string[];                // unit ids chosen for battle
  raidIn: number;                // battles left until the next raid
  raid: string | null;           // territory under attack right now
}

export function newSave(now: number): SaveData {
  return {
    version: SAVE_VERSION,
    cash: ECONOMY.startCash,
    lastTick: now,
    owned: [],
    stars: {},
    levels: {},
    safehouse: { hp: 0, coins: 0, slot: 0 },
    storage: 0,
    crew: ['bat'],
    raidIn: ECONOMY.raid.everyMax,
    raid: null,
  };
}

// MIGRATIONS[1] turns a version 1 save into version 2, and so on.
const MIGRATIONS: Record<number, (old: Record<string, unknown>) => Record<string, unknown>> = {
  // Version 2: districts grew from 3 sub-areas to 10, and cash got a storage limit.
  // A district whose main area was taken stays finished; any other keeps places 1 to 3.
  1: (old) => {
    const owned = new Set(old.owned as string[]);
    const stars = { ...(old.stars as Record<string, number>) };
    let storage = 0;
    DISTRICTS.forEach((d, i) => {
      const places = TERRITORIES.filter((t) => t.district === d.id);
      const main = places.find((t) => t.isBoss)!;
      if (!stars[main.id]) return;
      storage = ECONOMY.storage.topLevelByDistrict[i];
      for (const t of places) {
        if (stars[t.id]) continue; // an old place: owned or lost, leave it as it was
        owned.add(t.id);
        stars[t.id] = 1;
      }
    });
    return { ...old, owned: [...owned], stars, storage, cash: Math.min(old.cash as number, ECONOMY.storage.capacity[storage]) };
  },
};

/** Loads the save, or starts a new one. A save it can't read is kept as a backup, never thrown away. */
export function readSave(now: number): SaveData {
  let text: string | null = null;
  try {
    text = localStorage.getItem(KEY);
  } catch {
    return newSave(now); // storage is blocked (some private windows): play without saving
  }
  if (!text) return newSave(now);
  try {
    let data = JSON.parse(text) as Record<string, unknown>;
    if (typeof data?.version !== 'number' || data.version > SAVE_VERSION) throw new Error('unknown save version');
    while ((data.version as number) < SAVE_VERSION) {
      const from = data.version as number;
      data = { ...MIGRATIONS[from](data), version: from + 1 };
    }
    const fresh = newSave(now);
    const d = { ...fresh, ...data } as SaveData; // anything missing gets its starting value
    d.safehouse = { ...fresh.safehouse, ...d.safehouse };
    if (!Number.isFinite(d.cash) || !Number.isFinite(d.lastTick) || !Array.isArray(d.owned) || !Array.isArray(d.crew)) throw new Error('damaged save');
    return d;
  } catch (e) {
    console.warn('Could not read the save, starting a new game. The old one is kept as a backup.', e);
    try {
      localStorage.setItem(BACKUP_KEY, text);
    } catch { /* nothing more we can do */ }
    return newSave(now);
  }
}

/** Returns false when the browser refuses to store it. */
export function writeSave(data: SaveData): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

/** Calls back when another tab of the game saves, so two open tabs don't overwrite each other. */
export function onSaveFromOtherTab(callback: () => void) {
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) callback();
  });
}
