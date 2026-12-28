import Phaser from 'phaser';
import { COLORS, FONT } from '../config';
import { MAPS } from '../data';

// Boot runs first. Its job is to load every image and sound before the game
// starts, and to show a progress bar while it does. For now that is only the
// painted district maps; Phase 6 adds the rest.
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload() {
    const { width, height } = this.scale;
    const bar = this.add.rectangle(width / 2 - 200, height / 2, 0, 16, COLORS.player).setOrigin(0, 0.5);
    this.add.rectangle(width / 2, height / 2, 400, 16).setStrokeStyle(1, COLORS.player);
    this.add
      .text(width / 2, height / 2 - 40, 'Loading', { fontFamily: FONT, fontSize: '20px', color: COLORS.textMuted })
      .setOrigin(0.5);

    this.load.on('progress', (p: number) => bar.setSize(400 * p, 16));

    for (const [id, map] of Object.entries(MAPS)) this.load.image(`map-${id}`, map!.image);
    // Phase 6: this.load.spritesheet(...), this.load.audio(...)
  }

  create() {
    this.scene.start('Menu');
  }
}
