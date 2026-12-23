import { EnemyConfig, UnitDef } from '../data';

// Enemy AI, version 1.5. Still simple (Phase 3 makes it read the field), but it
// now uses the whole deck instead of dumping the cheapest random unit:
//  - it picks the NEXT unit it wants with weights, so rockets, gunners and
//    cars show up, not only bats;
//  - if that unit costs more than it has, it saves coins (up to a limit)
//    instead of buying something cheap, so big units actually reach the field;
//  - recently used units are less likely, so it mixes things up.
const WEIGHTS: Record<string, number> = {
  bat: 1.4,
  machete: 1.4,
  pistol: 2,
  brute: 2,
  molotov: 1.6,
  gunner: 2.2,
  rocket: 1.8,
  car: 1.2,
};
const MAX_SAVE_SECONDS = 10; // wait this long at most for something it can't afford yet

export class EnemySpawner {
  private coins: number;
  private timer: number;
  private wanted: UnitDef | null = null;
  private recent: string[] = [];

  constructor(
    private readonly deck: UnitDef[],
    private readonly cfg: EnemyConfig,
    private readonly lanes: number,
    private readonly spawn: (def: UnitDef, lane: number) => void,
  ) {
    this.coins = cfg.startCoins;
    this.timer = this.nextDelay();
  }

  update(dt: number) {
    this.coins = Math.min(this.cfg.coinCap, this.coins + this.cfg.coinsPerSecond * dt);
    this.timer -= dt;
    if (this.timer > 0) return;

    if (!this.wanted) this.wanted = this.pickWanted();
    const def = this.wanted;
    if (def.cost > this.coins) return; // saving up for it

    const lane = Math.floor(Math.random() * this.lanes);
    this.coins -= def.cost;
    this.recent.push(def.id);
    if (this.recent.length > 3) this.recent.shift();
    this.wanted = null;
    this.timer = this.nextDelay();
    this.spawn(def, lane);
  }

  /** Weighted pick; skips units it could not afford within MAX_SAVE_SECONDS of income. */
  private pickWanted(): UnitDef {
    const reach = this.coins + this.cfg.coinsPerSecond * MAX_SAVE_SECONDS;
    const options = this.deck.filter((d) => d.cost <= reach);
    const pool = options.length ? options : this.deck.slice(0, 1);
    const weights = pool.map((d) => (WEIGHTS[d.id] ?? 1) * (this.recent.includes(d.id) ? 0.35 : 1));
    let roll = Math.random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < pool.length; i++) {
      roll -= weights[i];
      if (roll <= 0) return pool[i];
    }
    return pool[pool.length - 1];
  }

  private nextDelay(): number {
    return this.cfg.spawnMin + Math.random() * (this.cfg.spawnMax - this.cfg.spawnMin);
  }
}
