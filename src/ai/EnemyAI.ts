import { DifficultyDef, UnitDef } from '../data';
import type { Side, Unit } from '../units/Unit';

// The enemy's brain. It plays by the player's rules: it earns coins, pays for
// units and waits for card recharges, and it only sees what is on the street.
//
// Every second or so it "thinks":
//   1. DEFEND  - is a lane in danger? Send the best counter to what is in it.
//   2. PUSH    - otherwise save coins for a combo (a tank in front, damage
//                behind) and send it down the player's weakest lane.
//   3. TRICKLE - while saving, send a cheap unit now and then.
// Difficulty only changes its income, thinking speed and how often it makes
// the right choice (see data/difficulty.json).

const COMBOS: string[][] = [
  ['machete', 'bat'],
  ['brute', 'pistol'],
  ['brute', 'molotov', 'pistol'],
  ['brute', 'gunner'],
  ['car', 'machete', 'bat'],
  ['brute', 'molotov', 'gunner'],
  ['brute', 'rocket'],
  ['brute', 'gunner', 'machete', 'pistol'],
];
const HERO_VALUE = 260; // the hero is free, but the AI must still take him seriously

interface LaneInfo {
  foes: Unit[];
  threat: number;  // value of the opponents here, higher the closer they are to our base
  own: number;     // value of our own units here
  closest: number; // 0 = opponents at their own base, 1 = at ours
}

export class EnemyAI {
  coins: number;
  /** What it is doing right now, in words. Shown in the tuning panel. */
  status = 'Getting ready';

  private thinkIn = 2;
  private trickleIn: number;
  private readonly recharge = new Map<string, number>();
  private plan: UnitDef[] | null = null;
  private queue: { def: UnitDef; lane: number }[] = [];
  private trickled = false; // only one cheap unit between pushes, or it never saves enough

  constructor(
    private readonly side: Side,
    private readonly deck: UnitDef[],
    private readonly cfg: DifficultyDef,
    private readonly lanes: number,
    private readonly field: { units: () => Unit[]; left: number; right: number },
    private readonly deploy: (def: UnitDef, lane: number) => void,
    private readonly income: () => number = () => cfg.coinsPerSecond,
  ) {
    this.coins = cfg.startCoins;
    this.trickleIn = cfg.trickleEvery / 2;
  }

  update(dt: number) {
    this.coins = Math.min(this.cfg.coinCap, this.coins + this.income() * dt);
    this.trickleIn -= dt;
    for (const [id, left] of this.recharge) this.recharge.set(id, left - dt);
    this.thinkIn -= dt;
    if (this.thinkIn > 0) return;
    this.thinkIn = this.cfg.spawnMin + Math.random() * (this.cfg.spawnMax - this.cfg.spawnMin);
    // the units of a push follow each other closely, so they arrive as a group
    if (this.queue.length) this.thinkIn = Math.min(this.thinkIn, 0.6);
    this.think();
  }

  private think() {
    const lanes = this.readField();

    // 1. defend the lane under the most pressure
    let worst = 0;
    const danger = lanes.map((l) => l.threat - l.own);
    danger.forEach((d, i) => {
      if (d > danger[worst]) worst = i;
    });
    if (danger[worst] > this.cfg.defendAt && this.defend(worst, lanes[worst])) return;

    // 2. send the rest of a push that has already started
    if (this.queue.length) {
      const next = this.queue[0];
      if (this.canBuy(next.def)) {
        this.queue.shift();
        this.status = `Pushing lane ${next.lane + 1}: ${next.def.name}`;
        this.buy(next.def, next.lane);
      }
      return;
    }

    // 3. save for the next push
    if (!this.plan) this.plan = this.pickPlan();
    const cost = this.plan.reduce((sum, d) => sum + d.cost, 0);
    if (this.coins >= cost) {
      const lane = this.pickPushLane(lanes);
      this.queue = this.plan.map((def) => ({ def, lane }));
      this.plan = null;
      this.trickled = false;
      this.status = `Starting a push on lane ${lane + 1}`;
      return;
    }
    this.status = `Saving for ${this.plan.map((d) => d.short).join(' + ')} (${Math.floor(this.coins)}/${cost})`;

    if (this.trickleIn <= 0 && !this.trickled) {
      this.trickleIn = this.cfg.trickleEvery;
      const cheap = this.deck.filter((d) => d.cost <= 120 && this.canBuy(d));
      if (cheap.length) {
        this.trickled = true;
        this.buy(this.random(cheap), Math.floor(Math.random() * this.lanes));
      }
    }
  }

  private readField(): LaneInfo[] {
    const width = this.field.right - this.field.left;
    const lanes: LaneInfo[] = Array.from({ length: this.lanes }, () => ({ foes: [], threat: 0, own: 0, closest: 0 }));
    for (const u of this.field.units()) {
      if (u.dead) continue;
      const lane = lanes[u.lane];
      const value = this.valueOf(u);
      if (u.side === this.side) {
        lane.own += value;
        continue;
      }
      const fromLeft = (u.x - this.field.left) / width;
      const progress = this.side === 'enemy' ? fromLeft : 1 - fromLeft;
      lane.foes.push(u);
      lane.threat += value * (0.6 + progress);
      lane.closest = Math.max(lane.closest, progress);
    }
    return lanes;
  }

  private valueOf(u: Unit): number {
    return (u.def.id === 'hero' ? HERO_VALUE : u.def.cost) * (u.hp / u.maxHp);
  }

  /** Returns true when this turn is used up: a unit was sent, or it is worth waiting for a better one. */
  private defend(laneIndex: number, lane: LaneInfo): boolean {
    const affordable = this.deck.filter((d) => this.canBuy(d));
    if (Math.random() > this.cfg.skill) {
      // a mistake: any unit will do
      if (!affordable.length) return false;
      this.status = `Defending lane ${laneIndex + 1} in a hurry`;
      this.buy(this.random(affordable), laneIndex);
      return true;
    }
    const best = this.bestAgainst(this.deck.filter((d) => this.ready(d)), lane);
    if (!best) return false;
    if (!this.canBuy(best)) {
      // the right answer is a few seconds away and they are still far: wait for it
      const wait = (best.cost - this.coins) / Math.max(0.1, this.income());
      if (wait < 5 && lane.closest < 0.55) {
        this.status = `Saving for ${best.name} to hold lane ${laneIndex + 1}`;
        return true;
      }
    }
    const pick = this.canBuy(best) ? best : this.bestAgainst(affordable, lane);
    if (!pick) return true; // broke: keep every coin for this lane
    const main = lane.foes.reduce((a, b) => (this.valueOf(b) > this.valueOf(a) ? b : a));
    this.status = `Defending lane ${laneIndex + 1}: ${pick.name} against ${main.def.name}`;
    this.buy(pick, laneIndex);
    return true;
  }

  private bestAgainst(options: UnitDef[], lane: LaneInfo): UnitDef | undefined {
    let best: UnitDef | undefined;
    let bestScore = -Infinity;
    for (const def of options) {
      const score = this.scoreAgainst(def, lane) + Math.random() * 0.15;
      if (score > bestScore) {
        bestScore = score;
        best = def;
      }
    }
    return best;
  }

  /** How good is this unit against what is in the lane? The strongest opponents count the most. */
  private scoreAgainst(def: UnitDef, lane: LaneInfo): number {
    let score = 0;
    let total = 0;
    for (const foe of lane.foes) {
      const w = this.valueOf(foe);
      total += w;
      if (def.strongVs.includes(foe.def.id)) score += w;
      if (def.weakVs.includes(foe.def.id)) score -= w;
      if (foe.def.strongVs.includes(def.id)) score -= w * 0.8;
      if (foe.def.weakVs.includes(def.id)) score += w * 0.6;
      if (foe.def.type === 'ranged' && def.rangedResist) score += w * 0.5;
    }
    score = total > 0 ? score / total : 0;
    if ((def.type === 'fire' || def.type === 'splash') && lane.foes.length >= 3) score += 0.5;
    // shooters need someone in front of them
    if (def.range > 100 && lane.own < 60) score -= 0.25;
    // don't answer a single Bat with a Rocket
    if (def.cost > lane.threat * 1.6) score -= 0.5;
    return score;
  }

  private pickPlan(): UnitDef[] {
    const plans = COMBOS.map((ids) => ids.map((id) => this.deck.find((d) => d.id === id)))
      .filter((p): p is UnitDef[] => p.every(Boolean))
      .map((p) => ({ p, cost: p.reduce((s, d) => s + d.cost, 0) }))
      .filter((x) => x.cost <= this.cfg.pushBudget);
    if (!this.cfg.fillPush && plans.length) return this.random(plans).p;
    // City map gangs spend their whole budget: start from a combo (if they know
    // one) and add more units until the money is planned, so a Heavy gang's push
    // really is bigger than a Rush gang's. Tanks stay in front, shooters behind.
    const push = plans.length ? [...this.random(plans).p] : [];
    let left = this.cfg.pushBudget - push.reduce((s, d) => s + d.cost, 0);
    while (push.length < 7) {
      const options = this.deck.filter((d) => d.cost <= left);
      if (!options.length) break;
      const extra = this.random(options);
      push.push(extra);
      left -= extra.cost;
    }
    return push.length ? push.sort((a, b) => a.range - b.range) : [this.deck[0]];
  }

  /** The lane where the opponent has the least, helped along by units we already have there. */
  private pickPushLane(lanes: LaneInfo[]): number {
    if (Math.random() > this.cfg.skill) return Math.floor(Math.random() * this.lanes);
    let best = 0;
    let bestScore = Infinity;
    lanes.forEach((l, i) => {
      const score = l.threat - l.own * 0.5 + Math.random() * 30;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    });
    return best;
  }

  private ready(def: UnitDef): boolean {
    return (this.recharge.get(def.id) ?? 0) <= 0;
  }

  private canBuy(def: UnitDef): boolean {
    return this.ready(def) && this.coins >= def.cost;
  }

  private buy(def: UnitDef, lane: number) {
    this.coins -= def.cost;
    this.recharge.set(def.id, def.cooldown);
    this.deploy(def, lane);
  }

  private random<T>(list: T[]): T {
    return list[Math.floor(Math.random() * list.length)];
  }
}
