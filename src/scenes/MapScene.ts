import Phaser from 'phaser';
import { COLORS, FONT } from '../config';
import { DISTRICTS, BOSSES } from '../data';
import { addTitle, createButton } from '../ui/Button';

// City map. Phase 4 turns this into the real territory map; for now it lists
// the districts straight from territories.json to prove the data loads.
export class MapScene extends Phaser.Scene {
  constructor() {
    super('Map');
  }

  create() {
    const cx = this.scale.width / 2;
    addTitle(this, 'City map');

    DISTRICTS.forEach((d, i) => {
      const boss = BOSSES.find((b) => b.id === d.boss);
      const line = `${d.name}  ·  boss: ${boss?.name ?? '?'}  ·  +${d.coinsPerMinute} coins per minute`;
      this.add
        .text(cx, 180 + i * 60, line, { fontFamily: FONT, fontSize: '22px', color: COLORS.text })
        .setOrigin(0.5);
    });

    createButton(this, cx, 580, 'Back to menu', () => this.scene.start('Menu'));
  }
}
