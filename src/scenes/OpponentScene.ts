import Phaser from 'phaser';
import { COLORS, FONT } from '../config';
import { BOSSES, DIFFICULTY, DifficultyId } from '../data';
import { addTitle, createButton } from '../ui/Button';

const BLURB: Record<DifficultyId, string> = {
  easy: 'Slow and careless',
  normal: 'Defends and counters',
  hard: 'Same income as you,\nrarely makes mistakes',
};

// Choose who to fight: a normal gang on one of 3 difficulty levels, or a boss.
// The real game is on the city map; this stays as "quick battle", always at level 1 with every unit.
export class OpponentScene extends Phaser.Scene {
  constructor() {
    super('Opponent');
  }

  create() {
    const cx = this.scale.width / 2;
    addTitle(this, 'Choose your opponent', 60);

    this.label(cx, 125, 'Street gang', 20, COLORS.gold);
    (Object.keys(DIFFICULTY) as DifficultyId[]).forEach((id, i) => {
      const x = cx + (i - 1) * 300;
      createButton(this, x, 175, DIFFICULTY[id].name, () => this.scene.start('Battle', { mode: 'ai', difficulty: id }));
      this.label(x, 226, BLURB[id], 14, COLORS.textMuted);
    });

    this.label(cx, 290, 'Bosses', 20, COLORS.gold);
    const w = 226;
    BOSSES.forEach((b, i) => {
      const x = cx + (i - (BOSSES.length - 1) / 2) * (w + 14);
      const bg = this.add.rectangle(x, 450, w, 270, COLORS.panel).setStrokeStyle(2, COLORS.enemy).setInteractive({ useHandCursor: true });
      bg.on('pointerover', () => bg.setFillStyle(COLORS.lane));
      bg.on('pointerout', () => bg.setFillStyle(COLORS.panel));
      bg.on('pointerdown', () => this.scene.start('Battle', { mode: 'ai', boss: b.id }));
      this.label(x, 340, `Chapter ${b.chapter}`, 14, COLORS.textMuted);
      this.label(x, 366, b.name, 22, COLORS.text);
      this.label(x, 455, b.abilityText, 15, COLORS.textMuted, w - 28);
      this.label(x, 560, 'Fight', 18, COLORS.gold);
    });

    createButton(this, cx, 650, 'Back to menu', () => this.scene.start('Menu'));
  }

  private label(x: number, y: number, text: string, size: number, color: string, wrap = 0) {
    this.add
      .text(x, y, text, { fontFamily: FONT, fontSize: `${size}px`, color, align: 'center', lineSpacing: 4, ...(wrap ? { wordWrap: { width: wrap } } : {}) })
      .setOrigin(0.5);
  }
}
