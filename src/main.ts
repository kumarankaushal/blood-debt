import Phaser from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT, COLORS } from './config';
import { BootScene } from './scenes/BootScene';
import { MenuScene } from './scenes/MenuScene';
import { BattleScene } from './scenes/BattleScene';
import { MapScene } from './scenes/MapScene';
import { StoryScene } from './scenes/StoryScene';

// Entry point: creates the Phaser game and registers every scene.
// The first scene in the list (Boot) starts automatically.
new Phaser.Game({
  type: Phaser.AUTO,           // WebGL when available, Canvas otherwise
  parent: 'game',
  backgroundColor: COLORS.background,
  width: GAME_WIDTH,
  height: GAME_HEIGHT,
  scale: {
    mode: Phaser.Scale.FIT,    // keep 16:9, fit any window size
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [BootScene, MenuScene, BattleScene, MapScene, StoryScene],
});
