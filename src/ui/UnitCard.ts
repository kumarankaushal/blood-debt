import Phaser from 'phaser';
import { COLORS, FONT } from '../config';
import { UnitDef, UNITS } from '../data';

const KIND_LABEL: Record<string, string> = {
  melee: 'Melee',
  ranged: 'Ranged',
  splash: 'Splash',
  fire: 'Fire',
  charge: 'Charge',
};

// One card in the deploy bar. Shows the unit's name, cost and key stats, dims
// when you can't afford it, and darkens from the bottom up while it recharges.
// The hero uses the same card but with its own labels (see refreshHero).
export class UnitCard {
  static readonly W = 124;
  static readonly H = 100;

  readonly container: Phaser.GameObjects.Container;
  private readonly bg: Phaser.GameObjects.Rectangle;
  private readonly cooldownShade: Phaser.GameObjects.Rectangle;
  private readonly costText: Phaser.GameObjects.Text;
  private readonly statText: Phaser.GameObjects.Text;
  private readonly accent: number;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    readonly def: UnitDef,
    hotkey: string,
    onClick: () => void,
    accent: number = COLORS.player,
    level?: number, // shown in city map battles only
  ) {
    const { W, H } = UnitCard;
    this.accent = accent;
    this.bg = scene.add.rectangle(0, 0, W, H, COLORS.lane).setStrokeStyle(2, accent);

    const name = scene.add
      .text(0, -34, def.name, { fontFamily: FONT, fontSize: '14px', color: COLORS.text })
      .setOrigin(0.5);
    this.costText = scene.add
      .text(0, -13, `${def.cost} coins`, { fontFamily: FONT, fontSize: '17px', color: COLORS.gold })
      .setOrigin(0.5);
    this.statText = scene.add
      .text(0, 5, level ? `Lv ${level} · HP ${def.hp}` : `HP ${def.hp} · ${KIND_LABEL[def.type] ?? def.type}`, {
        fontFamily: FONT,
        fontSize: '12px',
        color: COLORS.textMuted,
      })
      .setOrigin(0.5);
    const shortOf = (ids: string[]) => ids.map((id) => UNITS.find((u) => u.id === id)?.short ?? id).join(', ');
    const beats = scene.add
      .text(0, 24, def.strongVs.length ? `Beats ${shortOf(def.strongVs)}` : '', { fontFamily: FONT, fontSize: def.strongVs.length > 2 ? '9px' : '11px', color: '#5dcaa5' })
      .setOrigin(0.5);
    const loses = scene.add
      .text(0, 38, def.weakVs.length ? `Weak ${shortOf(def.weakVs)}` : '', { fontFamily: FONT, fontSize: '11px', color: '#f09595' })
      .setOrigin(0.5);
    const key = scene.add.text(-W / 2 + 6, -H / 2 + 4, hotkey, {
      fontFamily: FONT,
      fontSize: '12px',
      color: COLORS.textMuted,
    });

    // dark layer that covers the card from the bottom up while it recharges
    this.cooldownShade = scene.add.rectangle(0, H / 2, W, 0, 0x000000, 0.6).setOrigin(0.5, 1);

    this.container = scene.add.container(x, y, [this.bg, name, this.costText, this.statText, beats, loses, key, this.cooldownShade]);
    this.container.setSize(W, H);
    this.container.setInteractive({ useHandCursor: true });
    this.container.on('pointerdown', onClick);
  }

  setSelected(selected: boolean) {
    this.bg.setStrokeStyle(selected ? 4 : 2, selected ? 0xfac775 : this.accent);
  }

  /** Normal unit cards: call every frame with the player's coins and this card's remaining cooldown. */
  refresh(coins: number, cooldownLeft: number) {
    const frac = cooldownLeft > 0 ? Math.min(1, cooldownLeft / this.def.cooldown) : 0;
    this.setShade(frac);

    const affordable = coins >= this.def.cost;
    this.container.setAlpha(affordable ? 1 : 0.7);
    this.costText.setColor(affordable ? COLORS.gold : '#f09595');
  }

  /** Hero card: the labels change with the hero's state (ready, on the field, down). */
  refreshHero(costLabel: string, statLabel: string, usable: boolean, cooldownFrac: number) {
    this.costText.setText(costLabel);
    this.statText.setText(statLabel);
    this.setShade(cooldownFrac);
    this.container.setAlpha(usable ? 1 : 0.7);
    this.costText.setColor(usable ? COLORS.gold : '#f09595');
  }

  private setShade(frac: number) {
    this.cooldownShade.setSize(UnitCard.W, UnitCard.H * frac);
    this.cooldownShade.setVisible(frac > 0);
  }
}
