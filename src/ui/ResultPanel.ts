import Phaser from 'phaser';
import { COLORS, FONT } from '../config';
import { createButton } from './Button';
import { drawStars } from './widgets';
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
  onRetry: (() => void) | undefined, // undefined hides the 'Play again' button
  onMenu: () => void,
  menuLabel = 'Menu',
  map?: { stars?: number; lines: string[] }, // extra results for battles from the city map
) {
  const { width, height } = scene.scale;
  const cx = width / 2;
  const cy = height / 2;

  scene.add.rectangle(cx, cy, width, height, 0x000000, 0.7).setDepth(2000).setInteractive();
  const panel = scene.add.rectangle(cx, cy, 560, 380, COLORS.panel).setStrokeStyle(2, COLORS.player).setDepth(2001);

  const { text, color } = TITLES[result];
  const say = (y: number, message: string, size: number, tint: string, wrap = 510) =>
    scene.add
      .text(cx, y, message, { fontFamily: FONT, fontSize: `${size}px`, color: tint, align: 'center', lineSpacing: 6, wordWrap: { width: wrap } })
      .setOrigin(0.5)
      .setDepth(2002);

  const buttons = (y: number) => {
    if (onRetry) createButton(scene, cx - 135, y, 'Play again', onRetry, 240, 54).setDepth(2002);
    createButton(scene, onRetry ? cx + 135 : cx, y, menuLabel, onMenu, 240, 54).setDepth(2002);
  };

  if (map) {
    panel.setSize(560, 440);
    say(cy - 178, text, 48, color);
    say(cy - 135, reason, 18, COLORS.textMuted);
    if (map.stars !== undefined && result === 'victory') drawStars(scene, cx, cy - 88, map.stars, 22, 2002);
    say(cy + 5, map.lines.join('\n'), 20, COLORS.gold);
    say(cy + 98, `Time ${formatTime(stats.time)}  ·  Deployed ${stats.deployed}  ·  Defeated ${stats.kills}  ·  Lost ${stats.lost}`, 15, COLORS.textMuted);
    buttons(cy + 160);
    return;
  }

  say(cy - 135, text, 56, color);
  say(cy - 85, reason, reason.length > 50 ? 16 : 20, COLORS.textMuted);
  const lines = [
    `Time  ${formatTime(stats.time)}`,
    `Units deployed  ${stats.deployed}`,
    `Enemies defeated  ${stats.kills}`,
    `Units lost  ${stats.lost}`,
  ];
  say(cy + 22, lines.join('\n'), 22, COLORS.text);
  buttons(cy + 135);
}
