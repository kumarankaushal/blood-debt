import Phaser from 'phaser';
import { COLORS, FONT } from '../config';
import { DIFFICULTY, DISTRICTS, ECONOMY, TERRITORIES, Territory, bossById, districtOf, territoryById, unitById } from '../data';
import { campaign } from '../campaign/Campaign';
import { createButton } from '../ui/Button';
import { addText, drawStars, money } from '../ui/widgets';
import { formatTime } from '../ui/format';

const PANEL_X = 872; // left edge of the details panel
const PANEL_W = 384;
const NODE_R = 21;

interface MapData {
  selected?: string;
  tools?: boolean; // test tools open
}

// The city map: 5 districts, 20 territories. Click one to see who holds it,
// then attack, defend it in a raid, or replay it for more stars.
// The scene only draws; every rule is in campaign/Campaign.ts. After any change
// it simply restarts itself and draws the new state.
export class MapScene extends Phaser.Scene {
  private selected!: Territory;
  private tools = false;
  private cashText!: Phaser.GameObjects.Text;

  constructor() {
    super('Map');
  }

  create(data?: MapData) {
    campaign.tick();
    this.tools = !!data?.tools;
    this.selected = data?.selected ? territoryById(data.selected) : this.defaultSelection();

    this.drawHeader();
    this.drawDistricts();
    this.drawLinks();
    TERRITORIES.forEach((t) => this.drawNode(t));
    this.drawPanel();
    this.drawFooter();
    if (campaign.away) this.showAway();

    // the cash counter keeps running while the map is open
    let seconds = 0;
    this.time.addEvent({
      delay: 1000,
      loop: true,
      callback: () => {
        campaign.tick();
        this.cashText.setText(`Cash ${money(campaign.cash)}`);
        if (++seconds % 20 === 0) campaign.autosave();
      },
    });
  }

  private refresh(selected = this.selected.id) {
    this.scene.restart({ selected, tools: this.tools } satisfies MapData);
  }

  /** What the player most likely wants next: the raid, else the first place he can take. */
  private defaultSelection(): Territory {
    return campaign.raid ?? TERRITORIES.find((t) => !campaign.owns(t.id) && !campaign.blockedReason(t)) ?? TERRITORIES[TERRITORIES.length - 1];
  }

  // ---------------------------------------------------------------- drawing

  private drawHeader() {
    this.add.rectangle(640, 44, 1232, 64, COLORS.panel);
    this.cashText = addText(this, 44, 44, `Cash ${money(campaign.cash)}`, 28, COLORS.gold).setOrigin(0, 0.5);
    addText(this, 290, 44, `+${campaign.incomePerMinute} per minute`, 18, COLORS.textMuted).setOrigin(0, 0.5);
    addText(this, 640, 44, 'City map', 28).setOrigin(0.5);
    addText(this, 1236, 44, `Territories ${campaign.ownedCount}/${TERRITORIES.length}   Stars ${campaign.totalStars}/${TERRITORIES.length * 3}`, 18, COLORS.textMuted).setOrigin(1, 0.5);
  }

  private drawDistricts() {
    for (const d of DISTRICTS) {
      const [x, y, w, h] = d.area;
      const places = TERRITORIES.filter((t) => t.district === d.id);
      const taken = places.filter((t) => campaign.owns(t.id)).length;
      const done = taken === places.length;
      this.add.rectangle(x, y, w, h, COLORS.panel).setOrigin(0).setStrokeStyle(2, done ? COLORS.player : COLORS.lane);
      addText(this, x + 12, y + 8, d.name, 17, done ? '#5dcaa5' : COLORS.gold);
      addText(this, x + w - 12, y + 10, `${taken}/${places.length}`, 14, COLORS.textMuted).setOrigin(1, 0);
    }
  }

  private drawLinks() {
    const g = this.add.graphics();
    for (const a of TERRITORIES) {
      for (const id of a.neighbours) {
        if (id < a.id) continue; // every link is listed on both ends: draw it once
        const b = territoryById(id);
        const mine = campaign.owns(a.id) && campaign.owns(b.id);
        g.lineStyle(4, mine ? COLORS.player : 0x5a566b, mine ? 1 : 0.7);
        g.lineBetween(a.x, a.y, b.x, b.y);
      }
    }
  }

  private drawNode(t: Territory) {
    const mine = campaign.owns(t.id);
    const raided = campaign.raid?.id === t.id;
    const open = !mine && !campaign.blockedReason(t);
    const r = t.isBoss ? NODE_R + 5 : NODE_R;
    const fill = mine ? COLORS.player : open ? COLORS.enemy : 0x3a3646;

    if (t === this.selected) this.add.circle(t.x, t.y, r + 7).setStrokeStyle(3, 0xf1efe8);
    const node = this.add.circle(t.x, t.y, r, fill).setStrokeStyle(t.isBoss ? 4 : 2, t.isBoss ? 0xfac775 : 0xf1efe8, open || mine ? 1 : 0.35);
    node.setInteractive({ useHandCursor: true }).on('pointerdown', () => this.refresh(t.id));

    addText(this, t.x, t.y, raided ? '!' : t.isBoss ? 'BOSS' : mine ? 'YOU' : '', raided ? 26 : 12).setOrigin(0.5);
    // a panel-coloured patch behind the name and stars, so the streets don't run through them
    const name = addText(this, t.x, t.y + r + 14, t.name, 13, open || mine ? COLORS.text : COLORS.textMuted).setOrigin(0.5);
    name.setBackgroundColor('#211d2e').setPadding(3, 1, 3, 1);
    if (campaign.starsOf(t.id)) {
      this.add.rectangle(t.x, t.y - r - 12, 46, 15, COLORS.panel);
      drawStars(this, t.x, t.y - r - 12, campaign.starsOf(t.id), 6);
    }

    if (raided || (open && t === this.selected)) {
      const ring = this.add.circle(t.x, t.y, r + 3).setStrokeStyle(3, raided ? 0xe24b4a : 0xef9f27);
      this.tweens.add({ targets: ring, scale: 1.45, alpha: 0, duration: 1000, repeat: -1 });
    }
  }

  private drawPanel() {
    const t = this.selected;
    const d = districtOf(t);
    const x = PANEL_X + 20;
    const mine = campaign.owns(t.id);
    const raided = campaign.raid?.id === t.id;
    const limit = t.isBoss ? ECONOMY.stars.bossSeconds : ECONOMY.stars.seconds;

    this.add.rectangle(PANEL_X, 96, PANEL_W, 526, COLORS.panel).setOrigin(0).setStrokeStyle(2, raided ? 0xe24b4a : COLORS.lane);
    addText(this, x, 112, t.name, 26);
    addText(this, x, 146, `${d.name}  ·  ${mine ? 'Yours' : t.isBoss ? `Held by ${bossById(d.boss).name}` : 'Enemy gang'}`, 16, mine ? '#5dcaa5' : COLORS.textMuted);

    const row = (y: number, name: string, value: string, color: string = COLORS.text) => {
      addText(this, x, y, name, 14, COLORS.textMuted);
      addText(this, x, y + 19, value, 17, color, PANEL_W - 40);
    };
    row(184, 'Difficulty', `${t.isBoss ? 'Boss fight' : DIFFICULTY[t.difficulty].name}  ·  enemy level ${d.enemyLevel}`);
    row(234, 'Their units', t.enemies.map((id) => unitById(id).short).join(', '));
    row(304, 'Income', `+${d.coinsPerMinute} coins per minute`, COLORS.gold);

    addText(this, x, 354, `Stars  (${d.loot} coins for each new one)`, 14, COLORS.textMuted);
    drawStars(this, x + 42, 387, campaign.starsOf(t.id), 13);
    addText(this, x, 408, `1  Win\n2  Win with safehouse above ${ECONOMY.stars.baseShare * 100}%\n3  Win in under ${formatTime(limit)}\nEach condition gives 1 star.`, 14, COLORS.textMuted);

    const bx = PANEL_X + PANEL_W / 2;
    if (raided) {
      addText(this, bx, 512, `Raid! Hold out for ${ECONOMY.raid.seconds} seconds or lose this place.`, 14, '#f09595', PANEL_W - 40).setOrigin(0.5).setAlign('center');
      createButton(this, bx - 92, 576, 'Defend', () => this.fight(t, true), 170, 54, { accent: 0xe24b4a });
      createButton(this, bx + 92, 576, 'Give up', () => this.confirm(`Give up ${t.name}? You lose its income.`, () => {
        campaign.finishRaid(false);
        this.refresh();
      }), 170, 54);
      return;
    }
    const blocked = campaign.blockedReason(t);
    if (blocked) {
      addText(this, bx, 560, blocked, 16, '#f09595', PANEL_W - 40).setOrigin(0.5).setAlign('center');
      return;
    }
    createButton(this, bx, 576, mine ? 'Play again for stars' : 'Attack', () => this.fight(t, false), PANEL_W - 40, 54);
  }

  private drawFooter() {
    const y = 672;
    createButton(this, 124, y, 'Menu', () => this.scene.start('Menu'), 200, 52);
    createButton(this, 344, y, 'Crew', () => this.scene.start('Crew', {}), 200, 52);
    createButton(this, 564, y, 'Upgrades', () => this.scene.start('Upgrade'), 200, 52, { accent: campaign.canUpgrade ? 0xfac775 : undefined });
    if (campaign.canUpgrade) this.add.circle(654, y - 20, 7, 0xfac775);

    if (campaign.raid) {
      addText(this, 690, y, `${campaign.raid.name} is under attack!`, 18, '#f09595').setOrigin(0, 0.5);
    } else if (!campaign.canSave) {
      addText(this, 690, y, 'This browser blocks saving: progress will be lost', 15, '#f09595', 200).setOrigin(0, 0.5);
    }

    // Test tools: jump ahead without playing 20 battles. Remove before launch (Phase 8).
    createButton(this, 1156, y, this.tools ? 'Close tools' : 'Test tools (debug)', () => {
      this.tools = !this.tools;
      this.refresh();
    }, 200, 40, { fontSize: 16 });
    if (this.tools) this.drawTools();
  }

  private drawTools() {
    const t = this.selected;
    const act = (fn: () => void) => () => {
      fn();
      this.refresh();
    };
    const tools: [string, () => void][] = [
      ['+1,000 cash', act(() => campaign.debug.addCash(1000))],
      ['Away for 1 hour', act(() => campaign.debug.skipHours(1))],
      ['Away for 10 hours', act(() => campaign.debug.skipHours(10))],
      ['Win selected', act(() => !campaign.raid && !campaign.owns(t.id) && campaign.debug.capture(t.id))],
      ['Start a raid', () => {
        campaign.debug.raidNow();
        this.refresh(campaign.raid?.id);
      }],
      ['Reset progress', () => this.confirm('Delete all progress and start over?', () => {
        campaign.reset();
        this.scene.restart({ tools: true } satisfies MapData);
      })],
    ];
    this.add.rectangle(1140, 262, 220, 296, 0x000000, 0.92).setStrokeStyle(2, 0xef9f27).setInteractive().setDepth(50);
    tools.forEach(([name, run], i) => createButton(this, 1140, 144 + i * 47, name, run, 200, 40, { fontSize: 16 }).setDepth(51));
  }

  // --------------------------------------------------------------- actions

  private fight(t: Territory, raid: boolean) {
    // only stop at the crew screen when there is a real choice to make
    if (campaign.mustPickCrew) this.scene.start('Crew', { territory: t.id, raid });
    else this.scene.start('Battle', { mode: 'ai', territory: t.id, raid });
  }

  private showAway() {
    const { coins, minutes, capped } = campaign.away!;
    campaign.away = null;
    const h = Math.floor(minutes / 60);
    const m = Math.floor(minutes % 60);
    const time = `${h ? `${h} h ` : ''}${m} min`;
    this.popup(
      'While you were away',
      `Your territories earned ${money(coins)} coins in ${time}.${capped ? `\nIncome stops after ${ECONOMY.offlineCapHours} hours, so come back sooner.` : ''}`,
      [['Collect', () => {}]],
    );
  }

  private confirm(question: string, yes: () => void) {
    this.popup('Are you sure?', question, [['Yes', yes], ['No', () => {}]]);
  }

  /** A message box over the map. The dark layer blocks clicks behind it. */
  private popup(title: string, body: string, buttons: [string, () => void][]) {
    const parts: Phaser.GameObjects.GameObject[] = [
      this.add.rectangle(640, 360, 1280, 720, 0x000000, 0.7).setInteractive().setDepth(100),
      this.add.rectangle(640, 350, 520, 250, COLORS.panel).setStrokeStyle(2, COLORS.player).setDepth(101),
      addText(this, 640, 270, title, 28).setOrigin(0.5).setDepth(102),
      this.add.text(640, 340, body, { fontFamily: FONT, fontSize: '18px', color: COLORS.textMuted, align: 'center', wordWrap: { width: 460 }, lineSpacing: 6 }).setOrigin(0.5).setDepth(102),
    ];
    buttons.forEach(([label, run], i) => {
      const x = 640 + (i - (buttons.length - 1) / 2) * 200;
      parts.push(createButton(this, x, 432, label, () => {
        parts.forEach((p) => p.destroy());
        run();
      }, 180, 50).setDepth(102));
    });
  }
}
