import Phaser from 'phaser';
import { COLORS, FONT } from '../config';
import { addTitle, createButton } from '../ui/Button';

// Story panels. Phase 5 adds the real script and comic art; for now it
// shows placeholder panels that advance on click, to prove the flow works.
const PANELS = [
  'The docks, 15 years ago. Your father runs a small crew.',
  'Don Varadhan wants the docks. Your father says no.',
  'That night, Varadhan\'s men come. Your father falls.',
  'They come for you next. You run.',
];

export class StoryScene extends Phaser.Scene {
  private index = 0;
  private panelText!: Phaser.GameObjects.Text;

  constructor() {
    super('Story');
  }

  create() {
    this.index = 0;
    const { width, height } = this.scale;
    addTitle(this, 'Prologue');

    this.add.rectangle(width / 2, height / 2, 900, 300, COLORS.panel).setStrokeStyle(2, COLORS.enemy);
    this.panelText = this.add
      .text(width / 2, height / 2, '', {
        fontFamily: FONT,
        fontSize: '28px',
        color: COLORS.text,
        align: 'center',
        wordWrap: { width: 820 },
      })
      .setOrigin(0.5);
    this.showPanel();

    createButton(this, width / 2, height - 110, 'Next', () => this.next());
  }

  private showPanel() {
    this.panelText.setText(PANELS[this.index]);
  }

  private next() {
    this.index++;
    if (this.index >= PANELS.length) {
      this.scene.start('Menu');
      return;
    }
    this.showPanel();
  }
}
