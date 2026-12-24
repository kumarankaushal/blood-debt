import Phaser from 'phaser';
import { COLORS, FONT } from '../config';
import { createButton } from './Button';
import { formatTime } from './format';

export type BattleResult = 'victory' | 'defeat' | 'draw';

export interface ResultStats {
  time: number;     // seconds the battle lasted
  deployed: number; // units the player deployed
  kills: number;    // enemy units destroyed
  lost: number;     // player units lost
}

const TITLES: Record<BattleResult, { text: string; color: string }> = {
  victory: { text: 'Victory', color: '#5dcaa5' },
  defeat: { text: 'Defeat', color: '#f09595' },
  draw: { text: 'Draw', color: '#fac775' },
};

// Full-screen overlay shown when a battle ends. The dark layer is interactive
// so clicks can't reach the lanes and cards underneath it.
export function showResultPanel(
  scene: Phaser.Scene,
  result: BattleResult,
  reason: string,
  stats: ResultStats,
  onRetry: () => void,
  onMenu: () => void,
  menuLabel = 'Menu',
) {
  const { width, height } = scene.scale;
  const cx = width / 2;
  const cy = height / 2;

  scene.add.rectangle(cx, cy, width, height, 0x000000, 0.7).setDepth(2000).setInteractive();
  scene.add.rectangle(cx, cy, 560, 380, COLORS.panel).setStrokeStyle(2, COLORS.player).setDepth(2001);

  const { text, color } = TITLES[result];
  scene.add.text(cx, cy - 135, text, { fontFamily: FONT, fontSize: '56px', color }).setOrigin(0.5).setDepth(2002);
  scene.add
    .text(cx, cy - 85, reason, { fontFamily: FONT, fontSize: reason.length > 50 ? '16px' : '20px', color: COLORS.textMuted, align: 'center', wordWrap: { width: 510 } })
    .setOrigin(0.5)
    .setDepth(2002);

  const lines = [
    `Time  ${formatTime(stats.time)}`,
    `Units deployed  ${stats.deployed}`,
    `Enemies defeated  ${stats.kills}`,
    `Units lost  ${stats.lost}`,
  ];
  scene.add
    .text(cx, cy + 22, lines.join('\n'), {
      fontFamily: FONT,
      fontSize: '22px',
      color: COLORS.text,
      align: 'center',
      lineSpacing: 8,
    })
    .setOrigin(0.5)
    .setDepth(2002);

  createButton(scene, cx - 135, cy + 135, 'Play again', onRetry, 240, 54).setDepth(2002);
  createButton(scene, cx + 135, cy + 135, menuLabel, onMenu, 240, 54).setDepth(2002);
}
