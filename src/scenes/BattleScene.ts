import Phaser from 'phaser';
import { COLORS, FONT } from '../config';
import { BATTLE } from '../data';
import { createButton } from '../ui/Button';

// The battle scene. Phase 0 only draws the empty field: 3 lanes, the two
// bases and the HUD and deploy-bar areas. Phase 1 fills it with coins,
// unit cards, units, combat and the enemy.
export class BattleScene extends Phaser.Scene {
  constructor() {
    super('Battle');
  }

  create() {
    const { width, height } = this.scale;

    // HUD strip across the top
    this.add.rectangle(width / 2, 40, width - 24, 64, COLORS.panel);
    this.add.text(32, 26, `Coins ${BATTLE.startCoins}`, { fontFamily: FONT, fontSize: '24px', color: COLORS.gold });

    // Field area and lanes, sized from battle.json so a 4th lane is a data change
    const fieldTop = 90;
    const fieldBottom = height - 150;
    const laneGap = 12;
    const laneHeight = (fieldBottom - fieldTop - laneGap * (BATTLE.lanes - 1)) / BATTLE.lanes;
    const baseWidth = 110;
    const laneLeft = 24 + baseWidth + 10;
    const laneRight = width - 24 - baseWidth - 10;

    for (let i = 0; i < BATTLE.lanes; i++) {
      const y = fieldTop + i * (laneHeight + laneGap) + laneHeight / 2;
      this.add.rectangle((laneLeft + laneRight) / 2, y, laneRight - laneLeft, laneHeight, COLORS.lane);
      // dashed centre line
      for (let x = laneLeft + 10; x < laneRight - 20; x += 40) {
        this.add.rectangle(x + 10, y, 20, 2, COLORS.laneLine, 0.5);
      }
    }

    // Bases
    const fieldMid = (fieldTop + fieldBottom) / 2;
    this.add.rectangle(24 + baseWidth / 2, fieldMid, baseWidth, fieldBottom - fieldTop, COLORS.player);
    this.add.text(24 + baseWidth / 2, fieldMid, 'Safehouse', { fontFamily: FONT, fontSize: '18px', color: COLORS.text }).setOrigin(0.5);
    this.add.rectangle(width - 24 - baseWidth / 2, fieldMid, baseWidth, fieldBottom - fieldTop, COLORS.enemy);
    this.add.text(width - 24 - baseWidth / 2, fieldMid, 'Hideout', { fontFamily: FONT, fontSize: '18px', color: COLORS.text }).setOrigin(0.5);

    // Deploy bar placeholder
    this.add.rectangle(width / 2, height - 70, width - 24, 120, COLORS.panel);
    this.add
      .text(width / 2 - 120, height - 70, 'Unit cards arrive in Phase 1', { fontFamily: FONT, fontSize: '20px', color: COLORS.textMuted })
      .setOrigin(0.5);

    createButton(this, width - 140, height - 70, 'Back to menu', () => this.scene.start('Menu'), 220, 48);
  }
}
