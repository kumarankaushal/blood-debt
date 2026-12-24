import Phaser from 'phaser';
import { BossDef, UnitDef, unitById } from '../data';
import type { Unit } from '../units/Unit';

// Runs one boss: when he walks in, his special ability, and for the kingpin
// the three stages. Every ability has a wind-up with a warning on screen
// first, so the player always has a moment to react.
//
// All timing uses battle time (update(dt)), never real-time timers, so pausing
// or speeding up the battle keeps abilities in step with everything else.

/** What a boss is allowed to do to the battle. BattleScene provides it. */
export interface BattleApi {
  scene: Phaser.Scene;
  lanes: number;
  laneLeft: number;
  laneRight: number;
  laneHeight: number;
  laneY(lane: number): number;
  units(): Unit[];
  spawn(def: UnitDef, lane: number, x?: number): Unit;
  hurt(target: Unit, amount: number, kind: 'ranged' | 'splash' | 'melee', byDir: number): void;
  stun(target: Unit, seconds: number): void;
  tracer(x1: number, y1: number, x2: number, y2: number, color: number): void;
  explode(x: number, y: number, radius: number): void;
  announce(text: string, color?: string): void;
}

const RED = 0xe24b4a;
const BASE_UNIT = { cost: 200, cooldown: 0, unlock: '', strongVs: [], weakVs: [] };

export class BossFight {
  /** The boss himself, or null while he is not on the street. */
  unit: Unit | null = null;
  defeated = false;
  stage = 1; // only the kingpin goes past 1

  private readonly lane: number;
  private clock = 0;
  private warned = false;
  private abilityIn: number;
  private windup: { left: number; fire: () => void; marks: Phaser.GameObjects.GameObject[]; follow?: () => void } | null = null;
  private drag: { unit: Unit; t: number; fromX: number; toX: number; fromY: number; toY: number; line: Phaser.GameObjects.Rectangle } | null = null;
  private raging = false;

  // kingpin only
  private guards: Unit[] = [];
  private nest: Unit | null = null;

  constructor(readonly def: BossDef, private readonly api: BattleApi) {
    this.lane = Math.floor(Math.random() * api.lanes);
    this.abilityIn = (def.skill.every ?? 0) * 0.6;
  }

  private get kingpin() {
    return this.def.ability === 'three_stage';
  }

  // ------------------------------------------------------- for the boss bar

  /** 0 to 1: how much of the current stage is left. */
  get healthLeft(): number {
    if (this.defeated) return 0;
    if (this.kingpin && this.stage === 1) {
      if (!this.guards.length) return 1;
      return this.guards.reduce((s, g) => s + Math.max(0, g.hp), 0) / (this.guards.length * this.def.skill.guardHp);
    }
    if (this.kingpin && this.stage === 2) return this.nest ? Math.max(0, this.nest.hp / this.nest.maxHp) : 1;
    return this.unit ? Math.max(0, this.unit.hp / this.unit.maxHp) : 1;
  }

  get title(): string {
    if (!this.kingpin) return this.def.name;
    return `${this.def.name} · ${['Stage 1: Bodyguards', 'Stage 2: Sniper nest', 'Stage 3: Last stand'][this.stage - 1]}`;
  }

  get statusText(): string {
    if (this.defeated) return 'Defeated';
    if (this.clock < this.def.arriveAt) return `Arrives in ${Math.ceil(this.def.arriveAt - this.clock)}s`;
    if (this.kingpin && this.stage === 1) return `${this.guards.filter((g) => !g.dead).length} guards left`;
    if (this.windup) {
      return { rage: '', knife_volley: 'KNIVES!', chain_pull: 'HOOK!', mortar: 'MORTAR!', three_stage: this.stage === 2 ? 'SNIPER AIMING!' : 'CALLING HELP!' }[this.def.ability];
    }
    if (this.def.ability === 'rage') return this.raging ? 'ENRAGED' : `Rage at ${Math.round(this.def.skill.below * 100)}% HP`;
    const name = { rage: '', knife_volley: 'Knives', chain_pull: 'Hook', mortar: 'Mortar', three_stage: this.stage === 2 ? 'Next shot' : 'Reinforcements' }[this.def.ability];
    return `${name} in ${Math.max(0, Math.ceil(this.abilityIn))}s`;
  }

  // ------------------------------------------------------------------ loop

  update(dt: number) {
    if (this.defeated) return;
    this.clock += dt;
    if (!this.warned && this.clock >= this.def.arriveAt - 3) {
      this.warned = true;
      this.api.announce(this.kingpin ? "The Don's bodyguards are coming!" : `${this.def.name} is coming: ${this.laneName(this.lane)} lane`);
    }
    if (this.clock < this.def.arriveAt) return;

    if (this.kingpin) this.updateKingpin(dt);
    else this.updateNormal(dt);
    this.updateDrag(dt);
  }

  /** Removes warnings from the screen when the battle ends mid-ability. */
  cleanUp() {
    this.windup?.marks.forEach((m) => m.destroy());
    this.windup = null;
    this.drag?.line.destroy();
    this.drag = null;
  }

  private updateNormal(dt: number) {
    if (!this.unit) this.unit = this.api.spawn(this.def, this.lane);
    if (this.unit.dead) return this.finish();

    if (this.def.ability === 'rage') {
      if (!this.raging && this.unit.hp <= this.unit.maxHp * this.def.skill.below) this.startRage(this.unit);
      return;
    }
    this.tickAbility(dt, this.def.skill.every, () => {
      if (this.def.ability === 'knife_volley') this.aimKnives();
      else if (this.def.ability === 'chain_pull') this.aimHook();
      else if (this.def.ability === 'mortar') this.aimMortar();
    });
  }

  private finish() {
    this.defeated = true;
    this.cleanUp();
  }

  /** Counts down to the next use, then runs the wind-up, then fires. */
  private tickAbility(dt: number, every: number, aim: () => void) {
    if (this.windup) {
      this.windup.left -= dt;
      this.windup.follow?.();
      if (this.windup.left > 0) return;
      const { fire, marks } = this.windup;
      marks.forEach((m) => m.destroy());
      this.windup = null;
      fire();
      return;
    }
    this.abilityIn -= dt;
    if (this.abilityIn > 0) return;
    aim(); // sets this.windup, or does nothing when there is no target
    this.abilityIn = this.windup ? every : 1;
  }

  // -------------------------------------------------------------- abilities

  /** Kutty: hits twice as fast and walks faster for the rest of the fight. */
  private startRage(boss: Unit) {
    this.raging = true;
    boss.attackMult = this.def.skill.attackTime;
    boss.speedMult = this.def.skill.speed;
    boss.setEnraged();
    this.api.announce('Kutty is ENRAGED! Finish him fast', '#f09595');
  }

  /** Razor: knives hit the front units in all 3 lanes. */
  private aimKnives() {
    if (!this.players().length) return;
    const { api } = this;
    const width = api.laneRight - api.laneLeft;
    const marks = this.eachLane((lane) =>
      this.pulse(api.scene.add.rectangle(api.laneLeft + width / 2, api.laneY(lane), width, 6, RED, 0.7)),
    );
    this.windup = {
      left: this.def.skill.windup,
      marks,
      fire: () => {
        this.eachLane((lane) => {
          this.flyKnives(lane);
          this.players(lane)
            .sort((a, b) => b.x - a.x)
            .slice(0, this.def.skill.targets)
            .forEach((u) => api.hurt(u, this.def.skill.damage, 'ranged', -1));
          return null;
        });
      },
    };
  }

  private flyKnives(lane: number) {
    const { scene, laneLeft, laneRight } = this.api;
    for (let i = 0; i < 3; i++) {
      const y = this.api.laneY(lane) + (i - 1) * 16;
      const knife = scene.add.triangle(laneRight - i * 40, y, 0, 4, 22, 0, 22, 8, 0xf1efe8).setDepth(960);
      scene.tweens.add({ targets: knife, x: laneLeft, duration: 420, onComplete: () => knife.destroy() });
    }
  }

  /** Chain Selvam: hooks the front unit (his lane first, then any lane) and drags it to him. */
  private aimHook() {
    const boss = this.unit;
    if (!boss) return;
    const front = (list: Unit[]) => list.filter((u) => u.x < boss.x + 16).sort((a, b) => b.x - a.x)[0];
    const target = front(this.players(boss.lane)) ?? front(this.players());
    if (!target) return;
    const ring = this.pulse(this.api.scene.add.circle(target.x, target.viewY, 30).setStrokeStyle(4, RED));
    this.windup = {
      left: this.def.skill.windup,
      marks: [ring],
      follow: () => ring.setPosition(target.x, target.viewY).setVisible(!target.dead),
      fire: () => {
        // the front may have changed while he was swinging: a bait sent in time takes the hook
        const now = front(this.players(target.dead ? undefined : target.lane)) ?? target;
        if (now.dead || boss.dead) return;
        this.api.stun(now, 0.35 + this.def.skill.stun);
        const line = this.api.scene.add.rectangle(0, 0, 10, 4, 0xd3d1c7).setDepth(955);
        this.drag = { unit: now, t: 0, fromX: now.x, toX: boss.x - 34, fromY: now.viewY, toY: boss.viewY, line };
      },
    };
  }

  private updateDrag(dt: number) {
    const d = this.drag;
    if (!d) return;
    const boss = this.unit;
    d.t = Math.min(1, d.t + dt / 0.35);
    if (!d.unit.dead) {
      d.unit.x = Phaser.Math.Linear(d.fromX, d.toX, d.t);
      d.unit.setY(Phaser.Math.Linear(d.fromY, d.toY, d.t));
      d.unit.syncView();
    }
    if (boss) {
      const len = Phaser.Math.Distance.Between(boss.x, boss.viewY, d.unit.x, d.unit.viewY);
      d.line.setPosition((boss.x + d.unit.x) / 2, (boss.viewY + d.unit.viewY) / 2);
      d.line.setSize(Math.max(1, len), 4).setOrigin(0.5);
      d.line.setRotation(Phaser.Math.Angle.Between(d.unit.x, d.unit.viewY, boss.x, boss.viewY));
    }
    if (d.t < 1 && !d.unit.dead) return;
    d.line.destroy();
    this.drag = null;
    if (!d.unit.dead && boss && !boss.dead) {
      d.unit.lane = boss.lane;
      this.api.hurt(d.unit, this.def.skill.damage, 'melee', -1);
    }
  }

  /** Major: shells land on the biggest crowd in the player's strongest lane. */
  private aimMortar() {
    const { api } = this;
    const value = (l: number) => this.players(l).reduce((s, u) => s + this.worth(u), 0);
    let lane = 0;
    for (let l = 1; l < api.lanes; l++) if (value(l) > value(lane)) lane = l;
    const crowd = this.players(lane);
    if (!crowd.length) return;
    const { radius, shells, damage } = this.def.skill;
    const near = (x: number) => crowd.filter((u) => Math.abs(u.x - x) <= radius).length;
    const centre = crowd.reduce((a, b) => (near(b.x) > near(a.x) ? b : a)).x;
    // side by side: the middle shell on the crowd, the others where it would walk to or came from
    const spots = Array.from({ length: shells }, (_, i) =>
      Phaser.Math.Clamp(centre + (i - (shells - 1) / 2) * radius * 1.5, api.laneLeft, api.laneRight),
    );
    const y = api.laneY(lane);
    const marks = spots.map((x) =>
      this.pulse(api.scene.add.ellipse(x, y, radius * 2, api.laneHeight * 0.85, RED, 0.35).setStrokeStyle(3, RED)),
    );
    this.windup = {
      left: this.def.skill.windup,
      marks,
      fire: () => {
        const hit = new Set<Unit>();
        for (const x of spots) {
          api.explode(x, y, radius);
          for (const u of this.players(lane)) {
            if (hit.has(u) || Math.abs(u.x - x) > radius) continue;
            hit.add(u);
            api.hurt(u, damage, 'splash', -1);
          }
        }
      },
    };
  }

  // ---------------------------------------------------------------- kingpin

  private updateKingpin(dt: number) {
    const { skill } = this.def;
    if (this.stage === 1) {
      if (!this.guards.length) {
        const guard: UnitDef = {
          ...BASE_UNIT, id: 'guard', name: 'Bodyguard', short: 'Guard', type: 'melee', boss: true,
          hp: skill.guardHp, damage: skill.guardDamage, attackEvery: 0.9, range: 36, speed: 45, cleave: 0.4,
        };
        this.eachLane((lane) => {
          this.guards.push(this.api.spawn(guard, lane));
          return null;
        });
      }
      if (this.guards.every((g) => g.dead)) {
        this.stage = 2;
        this.abilityIn = skill.sniperEvery;
        this.api.announce('Sniper nest! He shoots your most expensive unit');
      }
      return;
    }
    if (this.stage === 2) {
      if (!this.nest) {
        const nest: UnitDef = {
          ...BASE_UNIT, id: 'nest', name: 'Sniper nest', short: 'Nest', type: 'ranged', boss: true, structure: true,
          hp: skill.nestHp, damage: 0, attackEvery: 1, range: 0, speed: 0,
        };
        this.nest = this.api.spawn(nest, this.lane, this.api.laneRight - 60);
      }
      if (this.nest.dead) {
        this.cancelWindup();
        this.stage = 3;
        this.abilityIn = skill.callEvery / 2;
        this.unit = this.api.spawn(this.def, this.lane);
        this.api.announce('Don Varadhan: "I will do it myself."', '#fac775');
        return;
      }
      this.tickAbility(dt, skill.sniperEvery, () => this.aimSniper(this.nest as Unit));
      return;
    }
    if (!this.unit || this.unit.dead) return this.finish();
    this.tickAbility(dt, skill.callEvery, () => this.aimReinforcements());
  }

  /** The laser follows the target, so the player sees who is about to be shot. */
  private aimSniper(nest: Unit) {
    const target = this.players().sort((a, b) => this.worth(b) - this.worth(a))[0];
    if (!target) return;
    const laser = this.api.scene.add.rectangle(0, 0, 10, 2, RED);
    const ring = this.api.scene.add.circle(0, 0, 26).setStrokeStyle(3, RED);
    const follow = () => {
      laser
        .setPosition((nest.x + target.x) / 2, (nest.viewY + target.viewY) / 2)
        .setSize(Phaser.Math.Distance.Between(nest.x, nest.viewY, target.x, target.viewY), 2)
        .setOrigin(0.5)
        .setRotation(Phaser.Math.Angle.Between(target.x, target.viewY, nest.x, nest.viewY));
      ring.setPosition(target.x, target.viewY);
    };
    follow();
    this.windup = {
      left: this.def.skill.windup,
      marks: [this.pulse(laser), this.pulse(ring)],
      follow,
      fire: () => {
        if (target.dead) return;
        this.api.tracer(nest.x, nest.viewY, target.x, target.viewY, 0xffffff);
        this.api.hurt(target, this.def.skill.sniperDamage, 'splash', -1);
      },
    };
  }

  private aimReinforcements() {
    const x = this.api.laneRight - 20;
    this.windup = {
      left: this.def.skill.windup,
      marks: this.eachLane((lane) => this.pulse(this.api.scene.add.rectangle(x, this.api.laneY(lane), 30, this.api.laneHeight, RED, 0.5))),
      fire: () => {
        this.eachLane((lane) => {
          this.api.spawn(unitById(lane === this.unit?.lane ? 'pistol' : 'bat'), lane);
          return null;
        });
      },
    };
  }

  // ---------------------------------------------------------------- helpers

  private cancelWindup() {
    this.windup?.marks.forEach((m) => m.destroy());
    this.windup = null;
  }

  private players(lane?: number): Unit[] {
    return this.api.units().filter((u) => !u.dead && u.side === 'player' && (lane === undefined || u.lane === lane));
  }

  private worth(u: Unit): number {
    return u.def.id === 'hero' ? 260 : u.def.cost;
  }

  private laneName(lane: number): string {
    return ['top', 'middle', 'bottom'][lane] ?? String(lane + 1);
  }

  private eachLane<T>(fn: (lane: number) => T | null): T[] {
    const out: T[] = [];
    for (let l = 0; l < this.api.lanes; l++) {
      const v = fn(l);
      if (v) out.push(v);
    }
    return out;
  }

  /** Blinking warning marker. */
  private pulse<T extends Phaser.GameObjects.GameObject & { setDepth(d: number): unknown }>(o: T): T {
    o.setDepth(850);
    this.api.scene.tweens.add({ targets: o, alpha: { from: 1, to: 0.35 }, duration: 180, yoyo: true, repeat: -1 });
    return o;
  }
}

