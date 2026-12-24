import Phaser from 'phaser';
import { COLORS, FONT } from '../config';

// Small drawing helpers shared by the map, upgrade and crew screens.

const GOLD = 0xfac775;
const EMPTY = 0x4a4658;

/** Three stars in a row, the first `count` of them filled. */
export function drawStars(scene: Phaser.Scene, x: number, y: number, count: number, size: number, depth = 0): Phaser.GameObjects.Star[] {
  return [0, 1, 2].map((i) =>
    scene.add.star(x + (i - 1) * size * 2.3, y, 5, size * 0.45, size, i < count ? GOLD : EMPTY).setDepth(depth),
  );
}

export function addText(scene: Phaser.Scene, x: number, y: number, text: string, size: number, color: string = COLORS.text, wrap = 0): Phaser.GameObjects.Text {
  return scene.add.text(x, y, text, {
    fontFamily: FONT, fontSize: `${size}px`, color, lineSpacing: 4, ...(wrap ? { wordWrap: { width: wrap } } : {}),
  });
}

/** Level pips: one small block per level, filled up to the current one. */
export function drawLevel(scene: Phaser.Scene, x: number, y: number, level: number, max: number) {
  for (let i = 0; i < max; i++) scene.add.rectangle(x + i * 20, y, 16, 7, i < level ? GOLD : EMPTY).setOrigin(0, 0.5);
}

/** 12345 -> "12,345" */
export const money = (n: number): string => Math.floor(n).toLocaleString('en-US');
