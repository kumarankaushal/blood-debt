import Phaser from 'phaser';
import { COLORS, FONT } from '../config';
import { UnitDef } from '../data';

// One card in the deploy bar. Shows the unit's name, cost and key stats, dims
// when you can't afford it, and darkens from the top while it recharges.
export class UnitCard {
  static readonly W = 190;
  static readonly H = 100;

  readonly container: Phaser.GameObjects.Container;
  private readonly bg: Phaser.GameObjects.Rectangle;
  private readonly cooldownShade: Phaser.GameObjects.Rectangle;
  private readonly costText: Phaser.GameObjects.Text;

  constructor(
    scene: Phaser.Scene,
    x: number,
    y: number,
    readonly def: UnitDef,
    hotkey: number,
    onClick: () => void,
  ) {
    const { W, H } = UnitCard;
    this.bg = scene.add.rectangle(0, 0, W, H, COLORS.lane).setStrokeStyle(2, COLORS.player);

    const name = scene.add
      .text(0, -28, def.name, { fontFamily: FONT, fontSize: '19px', color: COLORS.text })
      .setOrigin(0.5);
    this.costText = scene.add
      .text(0, -3, `${def.cost} coins`, { fontFamily: FONT, fontSize: '18px', color: COLORS.gold })
      .setOrigin(0.5);
    const kind = def.range > 60 ? 'Ranged' : 'Melee';
    const stats = scene.add
      .text(0, 24, `HP ${def.hp}  ·  ${kind}`, { fontFamily: FONT, fontSize: '14px', color: COLORS.textMuted })
      .setOrigin(0.5);
    const key = scene.add
      .text(-W / 2 + 10, -H / 2 + 6, String(hotkey), { fontFamily: FONT, fontSize: '14px', color: COLORS.textMuted });

    // dark layer that covers the card from the bottom up while it recharges
    this.cooldownShade = scene.add.rectangle(0, H / 2, W, 0, 0x000000, 0.6).setOrigin(0.5, 1);

    this.container = scene.add.container(x, y, [this.bg, name, this.costText, stats, key, this.cooldownShade]);
    this.container.setSize(W, H);
    this.container.setInteractive({ useHandCursor: true });
    this.container.on('pointerdown', onClick);
  }

  setSelected(selected: boolean) {
    this.bg.setStrokeStyle(selected ? 4 : 2, selected ? 0xfac775 : COLORS.player);
  }

  /** Call every frame with the player's coins and this card's remaining cooldown. */
  refresh(coins: number, cooldownLeft: number) {
    const frac = cooldownLeft > 0 ? Math.min(1, cooldownLeft / this.def.cooldown) : 0;
    this.cooldownShade.setSize(UnitCard.W, UnitCard.H * frac);
    this.cooldownShade.setVisible(frac > 0);

    const affordable = coins >= this.def.cost;
    this.container.setAlpha(affordable ? 1 : 0.7);
    this.costText.setColor(affordable ? COLORS.gold : '#f09595');
  }
}
