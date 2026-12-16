import { EnemyConfig, UnitDef } from '../data';

// Phase 1 enemy: the simplest thing that makes a battle. It earns coins like
// the player does, and every few seconds buys a random unit it can afford and
// drops it in a random lane. Phase 3 replaces this with an AI that reads the
// field (defends the weakest lane, counters your strongest unit).
export class EnemySpawner {
  private coins: number;
  private timer: number;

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

    const affordable = this.deck.filter((d) => d.cost <= this.coins);
    if (affordable.length === 0) return; // keep waiting until it can buy something

    const def = affordable[Math.floor(Math.random() * affordable.length)];
    const lane = Math.floor(Math.random() * this.lanes);
    this.coins -= def.cost;
    this.timer = this.nextDelay();
    this.spawn(def, lane);
  }

  private nextDelay(): number {
    return this.cfg.spawnMin + Math.random() * (this.cfg.spawnMax - this.cfg.spawnMin);
  }
}
