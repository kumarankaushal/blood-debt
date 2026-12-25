import {
  BATTLE, DISTRICTS, ECONOMY, HERO, HeroDef, SafehouseUpgrade, TERRITORIES, Territory, UNITS, UnitDef,
  atLevel, districtOf, territoryById, unitById,
} from '../data';
import { SaveData, newSave, onSaveFromOtherTab, readSave, writeSave } from './SaveFile';

// The player's whole campaign: what he owns, earns and has upgraded.
// Every rule of the map and economy lives here and nothing in this file draws
// anything, so the scenes only ask questions ("can I attack this?") and give
// orders ("buy this"). Each order saves straight away.

export interface BattleOutcome {
  stars: number;       // earned in this battle
  best: number;        // best ever here
  loot: number;        // coins paid out
  captured: boolean;   // newly taken (or retaken)
  lost: boolean;       // a raid took it
  unlocked: UnitDef[]; // new units
}

class Campaign {
  private data: SaveData;
  /** What was earned while the game was closed. The map shows it once, then clears it. */
  away: { coins: number; minutes: number; capped: boolean } | null = null;
  /** False when the browser refuses to save (the map shows a warning). */
  canSave = true;

  constructor() {
    this.data = readSave(Date.now());
    this.payAway();
    onSaveFromOtherTab(() => {
      this.data = readSave(Date.now());
    });
  }

  private save() {
    this.canSave = writeSave(this.data);
  }

  reset() {
    this.data = newSave(Date.now());
    this.away = null;
    this.save();
  }

  // ---------------------------------------------------------------- income

  get cash(): number {
    return Math.floor(this.data.cash);
  }

  get incomePerMinute(): number {
    return this.data.owned.reduce((sum, id) => sum + districtOf(territoryById(id)).coinsPerMinute, 0);
  }

  /**
   * Pays all income since the last time this ran. It works from the clock, not
   * from a running timer, so it doesn't matter if the game was on the map, in a
   * battle, or closed. One gap never pays more than 8 hours.
   */
  tick(now = Date.now()): { coins: number; minutes: number; capped: boolean } {
    const capMinutes = ECONOMY.offlineCapHours * 60;
    const passed = Math.max(0, (now - this.data.lastTick) / 60000); // a clock set backwards pays nothing
    const minutes = Math.min(passed, capMinutes);
    const coins = minutes * this.incomePerMinute;
    this.data.cash += coins;
    this.data.lastTick = now;
    return { coins, minutes: passed, capped: passed > capMinutes };
  }

  private payAway() {
    const r = this.tick();
    if (r.minutes >= 5 && r.coins >= 1) this.away = { ...r, coins: Math.floor(r.coins) };
    this.save();
  }

  /** Called every so often by the map while it is open. */
  autosave() {
    this.tick();
    this.save();
  }

  // ------------------------------------------------------------ territories

  owns(id: string): boolean {
    return this.data.owned.includes(id);
  }

  starsOf(id: string): number {
    return this.data.stars[id] ?? 0;
  }

  get ownedCount(): number {
    return this.data.owned.length;
  }

  get totalStars(): number {
    return Object.values(this.data.stars).reduce((a, b) => a + b, 0);
  }

  /** Why this territory can't be attacked, or null when it can. Owned ones can be replayed for stars. */
  blockedReason(t: Territory): string | null {
    if (this.data.raid) return `Deal with the raid on ${territoryById(this.data.raid).name} first`;
    if (this.owns(t.id)) return null;
    if (t.isBoss) {
      const left = TERRITORIES.filter((o) => o.district === t.district && !o.isBoss && !this.owns(o.id)).length;
      if (left) return `Take the rest of ${districtOf(t).name} first (${left} left)`;
    }
    if (!t.start && !t.neighbours.some((n) => this.owns(n))) {
      const before = TERRITORIES[TERRITORIES.indexOf(t) - 1];
      return `Take ${before.name} first`;
    }
    return null;
  }

  // ------------------------------------------------------------------ units

  isUnlocked(def: UnitDef): boolean {
    if (def.unlock === 'start') return true;
    // 'unlock' is a boss id or a territory id; beating it once is enough, even if it is lost later
    const boss = DISTRICTS.find((d) => d.boss === def.unlock);
    const id = boss ? TERRITORIES.find((t) => t.district === boss.id && t.isBoss)?.id : def.unlock;
    return !!id && this.starsOf(id) > 0;
  }

  get unlockedUnits(): UnitDef[] {
    return UNITS.filter((u) => this.isUnlocked(u));
  }

  get crewSize(): number {
    return ECONOMY.crewSize + this.data.safehouse.slot * ECONOMY.safehouse.slot.perLevel;
  }

  /** The chosen unit cards. Never empty, never longer than allowed, only unlocked units. */
  get crew(): string[] {
    const open = this.unlockedUnits.map((u) => u.id);
    const picked = this.data.crew.filter((id) => open.includes(id)).slice(0, this.crewSize);
    // while everything unlocked still fits there is nothing to choose: bring it all
    if (open.length <= this.crewSize) return open;
    return picked.length ? picked : open.slice(0, this.crewSize);
  }

  /** Is there a real choice to make before a battle? */
  get mustPickCrew(): boolean {
    return this.unlockedUnits.length > this.crewSize;
  }

  setCrew(ids: string[]) {
    this.data.crew = ids.slice(0, this.crewSize);
    this.save();
  }

  // --------------------------------------------------------------- upgrades

  levelOf(id: string): number {
    return this.data.levels[id] ?? 1;
  }

  /** Price of the next level, or null at the top level. */
  levelCost(id: string): number | null {
    const level = this.levelOf(id);
    if (level >= ECONOMY.maxLevel) return null;
    return Math.round(ECONOMY.levelCosts[level - 1] * (ECONOMY.costFactor[id] ?? 1));
  }

  buyLevel(id: string): boolean {
    const cost = this.levelCost(id);
    if (cost === null || !this.spend(cost)) return false;
    this.data.levels[id] = this.levelOf(id) + 1;
    this.save();
    return true;
  }

  safehouseLevel(kind: SafehouseUpgrade): number {
    return this.data.safehouse[kind];
  }

  safehouseCost(kind: SafehouseUpgrade): number | null {
    return ECONOMY.safehouse[kind].costs[this.data.safehouse[kind]] ?? null;
  }

  buySafehouse(kind: SafehouseUpgrade): boolean {
    const cost = this.safehouseCost(kind);
    if (cost === null || !this.spend(cost)) return false;
    this.data.safehouse[kind]++;
    this.save();
    return true;
  }

  private spend(cost: number): boolean {
    this.tick();
    if (this.data.cash < cost) return false;
    this.data.cash -= cost;
    return true;
  }

  /** Is there anything he can afford right now? (puts a mark on the Upgrades button) */
  get canUpgrade(): boolean {
    const prices = [
      ...['hero', ...this.unlockedUnits.map((u) => u.id)].map((id) => this.levelCost(id)),
      ...(Object.keys(ECONOMY.safehouse) as SafehouseUpgrade[]).map((k) => this.safehouseCost(k)),
    ];
    return prices.some((p) => p !== null && p <= this.cash);
  }

  // ------------------------------------------------- what he brings to battle

  get battleDeck(): UnitDef[] {
    return this.crew.map((id) => atLevel(unitById(id), this.levelOf(id)));
  }

  get battleHero(): HeroDef {
    return atLevel(HERO, this.levelOf('hero'));
  }

  get battleBaseHp(): number {
    return BATTLE.baseHp + this.data.safehouse.hp * ECONOMY.safehouse.hp.perLevel;
  }

  get battleCoinRate(): number {
    return BATTLE.coinsPerSecond + this.data.safehouse.coins * ECONOMY.safehouse.coins.perLevel + this.ownedCount * ECONOMY.battleCoinsPerTerritory;
  }

  // ---------------------------------------------------------------- results

  /** Win = 1 star, base above 50% = +1, fast = +1. */
  countStars(t: Territory, seconds: number, baseShare: number): number {
    const limit = t.isBoss ? ECONOMY.stars.bossSeconds : ECONOMY.stars.seconds;
    return 1 + (baseShare > ECONOMY.stars.baseShare ? 1 : 0) + (seconds < limit ? 1 : 0);
  }

  /** An attack ended. Pays loot, hands over the territory and counts down to the next raid. */
  finishAttack(id: string, won: boolean, seconds: number, baseShare: number): BattleOutcome {
    this.tick(); // pay the old income first, before the territory count changes
    const t = territoryById(id);
    const out: BattleOutcome = { stars: 0, best: this.starsOf(id), loot: 0, captured: false, lost: false, unlocked: [] };
    if (won) {
      const before = this.unlockedUnits;
      out.stars = this.countStars(t, seconds, baseShare);
      const gained = Math.max(0, out.stars - this.starsOf(id));
      out.loot = gained * districtOf(t).loot;
      out.best = Math.max(out.stars, this.starsOf(id));
      this.data.stars[id] = out.best;
      this.data.cash += out.loot;
      if (!this.owns(id)) {
        this.data.owned.push(id);
        out.captured = true;
      }
      out.unlocked = this.unlockedUnits.filter((u) => !before.includes(u));
      // a new unit joins the crew by itself while there is room
      for (const u of out.unlocked) if (this.data.crew.length < this.crewSize && !this.data.crew.includes(u.id)) this.data.crew.push(u.id);
    }
    this.countDownRaid(id);
    this.save();
    return out;
  }

  // ------------------------------------------------------------------ raids

  get raid(): Territory | null {
    return this.data.raid ? territoryById(this.data.raid) : null;
  }

  private countDownRaid(justFought: string) {
    // boss territories are never raided, so a beaten district can't close again
    const targets = this.data.owned.map(territoryById).filter((t) => !t.isBoss && t.id !== justFought);
    if (targets.length < ECONOMY.raid.minTerritories) return;
    if (--this.data.raidIn > 0) return;
    this.startRaid(targets);
  }

  /** The gang picks one of the weakest spots: the fewest stars. */
  private startRaid(targets: Territory[]) {
    const fewest = Math.min(...targets.map((t) => this.starsOf(t.id)));
    const weak = targets.filter((t) => this.starsOf(t.id) === fewest);
    this.data.raid = weak[Math.floor(Math.random() * weak.length)].id;
    const { everyMin, everyMax } = ECONOMY.raid;
    this.data.raidIn = everyMin + Math.floor(Math.random() * (everyMax - everyMin + 1));
  }

  /** The raid was fought, or he gave the territory up (held = false). */
  finishRaid(held: boolean): BattleOutcome {
    this.tick();
    const id = this.data.raid;
    const out: BattleOutcome = { stars: 0, best: id ? this.starsOf(id) : 0, loot: 0, captured: false, lost: false, unlocked: [] };
    if (!id) return out;
    if (held) {
      out.loot = districtOf(territoryById(id)).loot;
      this.data.cash += out.loot;
    } else {
      this.data.owned = this.data.owned.filter((o) => o !== id);
      out.lost = true;
    }
    this.data.raid = null;
    this.save();
    return out;
  }

  // -------------------------------------- test tools (remove before launch)

  debug = {
    addCash: (n: number) => {
      this.data.cash += n;
      this.save();
    },
    /** Pretend the game was closed for some hours. */
    skipHours: (h: number) => {
      this.data.lastTick -= h * 3600000;
      this.payAway();
    },
    capture: (id: string) => this.finishAttack(id, true, 999, 0),
    raidNow: (): boolean => {
      const targets = this.data.owned.map(territoryById).filter((t) => !t.isBoss);
      if (!targets.length || this.data.raid) return false;
      this.startRaid(targets);
      this.save();
      return true;
    },
  };
}

export const campaign = new Campaign();
