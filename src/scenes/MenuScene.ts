import Phaser from 'phaser';
import { COLORS, FONT } from '../config';
import { addTitle, createButton } from '../ui/Button';

// Main menu: the hub that links to every other scene.
export class MenuScene extends Phaser.Scene {
  constructor() {
    super('Menu');
  }

  create() {
    const cx = this.scale.width / 2;
    addTitle(this, 'Blood Debt', 160);
    this.add
      .text(cx, 215, 'Take back the city', { fontFamily: FONT, fontSize: '20px', color: COLORS.textMuted })
      .setOrigin(0.5);

    createButton(this, cx, 330, 'Story', () => this.scene.start('Story'));
    createButton(this, cx, 405, 'City map', () => this.scene.start('Map'));
    createButton(this, cx, 480, 'Quick battle: vs AI', () => this.scene.start('Battle', { mode: 'ai' }));
    // debug tool for testing counters: you place units for both sides. Remove before launch.
    createButton(this, cx, 555, 'Quick battle: both sides (debug)', () => this.scene.start('Battle', { mode: 'self' }), 400, 48);

    this.add
      .text(cx, this.scale.height - 30, `Build ${__BUILD_ID__}`, {
        fontFamily: FONT,
        fontSize: '14px',
        color: COLORS.textMuted,
      })
      .setOrigin(0.5);
  }
}
