import Phaser from 'phaser';
import { COLORS, FONT } from '../config';
import { UnitDef } from '../data';

export type Side = 'player' | 'enemy';

// Placeholder look for each unit: a coloured box with a letter and a weapon stub.
// Phase 6 replaces this whole file's drawing code with real sprites; the
// fighting logic lives in BattleScene and doesn't care how a unit looks.
interface Look {
  w: number;
  h: number;
  label: string;
}

const LOOKS: Record<string, Look> = {
  bat: { w: 22, h: 30, label: 'B' },
  machete: { w: 22, h: 30, label: 'M' },
  pistol: { w: 22, h: 32, label: 'P' },
  brute: { w: 36, h: 40, label: 'R' },
  molotov: { w: 22, h: 32, label: 'F' },
  gunner: { w: 30, h: 36, label: 'G' },
  rocket: { w: 28, h: 36, label: 'K' },
  car: { w: 56, h: 28, label: 'C' },
  hero: { w: 32, h: 42, label: 'H' },
  guard: { w: 34, h: 44, label: 'BG' },
  nest: { w: 60, h: 64, label: 'NEST' },
  kutty: { w: 52, h: 62, label: 'KU' },
  razor: { w: 42, h: 60, label: 'RZ' },
  chain: { w: 56, h: 64, label: 'CH' },
  major: { w: 50, h: 62, label: 'MJ' },
  varadhan: { w: 54, h: 68, label: 'DON' },
};

const HP_GREEN = 0x5dcaa5;
const HP_AMBER = 0xef9f27;
const HP_RED = 0xe24b4a;

export class Unit {
  readonly def: UnitDef;
  readonly side: Side;
  lane: number; // only Chain Selvam's hook ever changes this
  x: number; // position along the lane; y is only for looks
  hp: number;
  readonly maxHp: number;
  cooldown = 0; // seconds until this unit can attack again
  dead = false;
  burnLeft = 0; // seconds of burning left; fire damage is dealt by BattleScene while this is above 0
  burnDps = 0;
  burnTick = 0;
  burnFromSpread = false; // a spread fire is shorter and does not pass on to others
  burnSource: UnitDef | null = null;
  stunUntil = 0; // battle time until which this unit can't move or attack
  attackMult = 1; // multiplies the time between attacks (a raging boss: 0.5)
  speedMult = 1;
  engaged: Unit | null = null; // the enemy this melee unit is currently fighting
  rallyUntil = 0; // game time until which the hero's rally buff lasts
  readonly rammed = new Set<Unit>(); // units a charging car has already hit
  private rallied = false;
  private readonly baseStroke: number;

  private readonly view: Phaser.GameObjects.Container;
  private readonly body: Phaser.GameObjects.Rectangle;
  private readonly hpFill: Phaser.GameObjects.Rectangle;
  private readonly flame: Phaser.GameObjects.Ellipse;
  private readonly barW: number;
  private readonly barH = 5;
  private readonly look: Look;

  constructor(scene: Phaser.Scene, def: UnitDef, side: Side, lane: number, x: number, y: number) {
    this.def = def;
    this.side = side;
    this.lane = lane;
    this.x = x;
    this.hp = def.hp;
    this.maxHp = def.hp;
    this.look = LOOKS[def.id] ?? { w: 22, h: 30, label: def.name.charAt(0) };
    this.baseStroke = def.id === 'hero' || def.boss ? 0xfac775 : 0xf1efe8;

    const { w, h, label } = this.look;
    const dir = this.dir;
    const longWeapon = def.range > 60;

    this.body = scene.add
      .rectangle(0, 0, w, h, side === 'player' ? COLORS.player : COLORS.enemy)
      .setStrokeStyle(this.baseStroke === 0xfac775 ? 3 : 2, this.baseStroke);
    const letter = scene.add
      .text(0, 0, label, { fontFamily: FONT, fontSize: '16px', color: '#ffffff' })
      .setOrigin(0.5);
    // a long grey stub for guns, a short thick one for melee weapons
    const weapon = scene.add.rectangle(
      dir * (w / 2 + (longWeapon ? 7 : 4)),
      2,
      longWeapon ? 16 : 6,
      longWeapon ? 5 : 18,
      0xd3d1c7,
    );

    this.barW = w + 6;
    const barY = -h / 2 - 9;
    const hpBack = scene.add.rectangle(0, barY, this.barW, this.barH, 0x000000, 0.6);
    this.hpFill = scene.add.rectangle(-this.barW / 2, barY, this.barW, this.barH, HP_GREEN).setOrigin(0, 0.5);

    // little flame above the unit while it burns (hidden otherwise)
    this.flame = scene.add.ellipse(0, -h / 2 - 20, 14, 18, 0xff7a1a).setVisible(false);
    this.view = scene.add.container(x, y, [weapon, this.body, letter, hpBack, this.hpFill, this.flame]);
    // units lower on the screen draw on top of units higher up
    this.view.setDepth(y);

    // small pop-in so a deploy is easy to notice
    this.view.setScale(0.3);
    scene.tweens.add({ targets: this.view, scale: 1, duration: 140, ease: 'Back.Out' });
  }

  /** +1 for the player (walks right), -1 for the enemy (walks left). */
  get dir(): number {
    return this.side === 'player' ? 1 : -1;
  }

  get viewX(): number {
    return this.x;
  }

  get viewY(): number {
    return this.view.y;
  }

  /** Gold outline while the hero's rally buff is active. */
  setRallied(on: boolean) {
    if (on === this.rallied) return;
    this.rallied = on;
    this.body.setStrokeStyle(on ? 4 : this.baseStroke === 0xfac775 ? 3 : 2, on ? 0xfac775 : this.baseStroke);
  }

  /** Kutty's rage: bright red body. */
  setEnraged() {
    this.body.setFillStyle(0xff3b30);
  }

  /** Orange flame and outline while burning. */
  setBurning(on: boolean) {
    this.flame.setVisible(on);
    if (!on) this.flame.setAlpha(1);
    this.body.setStrokeStyle(on ? 3 : this.baseStroke === 0xfac775 ? 3 : 2, on ? 0xff7a1a : this.baseStroke);
  }

  /** Called on every fire tick so the flame flickers. */
  flicker() {
    this.flame.setAlpha(this.flame.alpha === 1 ? 0.55 : 1).setScale(this.flame.alpha === 1 ? 1 : 0.8);
  }

  /** Move the unit up or down within its lane (looks only; fighting uses x). */
  setY(y: number) {
    this.view.y = y;
    this.view.setDepth(y);
  }

  /** Move the picture to match the logical position. */
  syncView() {
    this.view.x = this.x;
  }

  /** Returns true if this hit killed the unit. */
  takeDamage(scene: Phaser.Scene, amount: number): boolean {
    this.hp -= amount;
    const frac = Math.max(0, this.hp / this.maxHp);
    this.hpFill.setSize(this.barW * frac, this.barH);
    this.hpFill.setFillStyle(frac > 0.5 ? HP_GREEN : frac > 0.25 ? HP_AMBER : HP_RED);
    scene.tweens.add({ targets: this.body, alpha: { from: 0.3, to: 1 }, duration: 140 });
    if (this.hp <= 0 && !this.dead) {
      this.die(scene);
      return true;
    }
    return false;
  }

  private die(scene: Phaser.Scene) {
    this.dead = true;
    scene.tweens.add({
      targets: this.view,
      alpha: 0,
      y: this.view.y - 8,
      duration: 260,
      onComplete: () => this.view.destroy(),
    });
  }

  /** Remove instantly (used when a battle is restarted or left). */
  destroy() {
    this.dead = true;
    this.view.destroy();
  }
}
