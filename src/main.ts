import Phaser from 'phaser';
import { BATTLE, BOSSES, DIFFICULTY, UNITS, HERO, ECONOMY, DISTRICTS, TERRITORIES } from './data';
import { campaign } from './campaign/Campaign';
import { EnemyAI } from './ai/EnemyAI';
import { GAME_WIDTH, GAME_HEIGHT, COLORS } from './config';
import { BootScene } from './scenes/BootScene';
import { MenuScene } from './scenes/MenuScene';
import { BattleScene } from './scenes/BattleScene';
import { OpponentScene } from './scenes/OpponentScene';
import { MapScene } from './scenes/MapScene';
import { UpgradeScene } from './scenes/UpgradeScene';
import { CrewScene } from './scenes/CrewScene';
import { StoryScene } from './scenes/StoryScene';

// Entry point: creates the Phaser game and registers every scene.
// The first scene in the list (Boot) starts automatically.
const game = new Phaser.Game({
  type: Phaser.AUTO,           // WebGL when available, Canvas otherwise
  parent: 'game',
  backgroundColor: COLORS.background,
  width: GAME_WIDTH,
  height: GAME_HEIGHT,
  scale: {
    mode: Phaser.Scale.FIT,    // keep 16:9, fit any window size
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [BootScene, MenuScene, OpponentScene, BattleScene, MapScene, UpgradeScene, CrewScene, StoryScene],
});

// Open the game with ?debug in the address to reach the game object from the
// browser console (used by the automated tests; players never see this).
if (new URLSearchParams(location.search).has('debug')) {
  const w = window as unknown as { __game: Phaser.Game; __data: unknown };
  w.__game = game;
  w.__data = { BATTLE, BOSSES, DIFFICULTY, UNITS, HERO, ECONOMY, DISTRICTS, TERRITORIES, EnemyAI, campaign };
}
