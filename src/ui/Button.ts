import Phaser from 'phaser';
import { COLORS, FONT } from '../config';

// A simple clickable button: a rectangle with a label.
// Every menu reuses this instead of rebuilding the same hover/click code.
export function createButton(
  scene: Phaser.Scene,
  x: number,
  y: number,
  label: string,
  onClick: () => void,
  width = 260,
  height = 56,
): Phaser.GameObjects.Container {
  const bg = scene.add
    .rectangle(0, 0, width, height, COLORS.panel)
    .setStrokeStyle(2, COLORS.player);
  const text = scene.add
    .text(0, 0, label, { fontFamily: FONT, fontSize: '22px', color: COLORS.text })
    .setOrigin(0.5);

  const button = scene.add.container(x, y, [bg, text]);
  button.setSize(width, height);
  button.setInteractive({ useHandCursor: true });
  button.on('pointerover', () => bg.setFillStyle(COLORS.lane));
  button.on('pointerout', () => bg.setFillStyle(COLORS.panel));
  button.on('pointerdown', onClick);
  return button;
}

// Title text used at the top of each placeholder scene.
export function addTitle(scene: Phaser.Scene, text: string, y = 80): Phaser.GameObjects.Text {
  return scene.add
    .text(scene.scale.width / 2, y, text, { fontFamily: FONT, fontSize: '40px', color: COLORS.text })
    .setOrigin(0.5);
}
