import Phaser from 'phaser';
import { COLORS, FONT } from '../config';
import { DIFFICULTY, DISTRICTS, District, ECONOMY, TERRITORIES, Territory, bossById, districtOf, territoryById, unitById } from '../data';
import { campaign } from '../campaign/Campaign';
import { createButton } from '../ui/Button';
import { addText, drawStars, money } from '../ui/widgets';
import { formatTime } from '../ui/format';

// The district screen, between the tabs and the info bar.
const LEFT = 24;
const RIGHT = 1256;
const TOP = 134;
const BOTTOM = 506;

const GREEN = '#5dcaa5';
const RED = '#f09595';
const ORANGE = 0xef9f27;

// Buildings grow along the road, so the boss is clearly the biggest target.
const SIZES = [
  { w: 84, h: 78 },
  { w: 106, h: 94 },
  { w: 126, h: 108 },
  { w: 158, h: 150 },
];

type State = 'yours' | 'raid' | 'open' | 'locked';

interface MapData {
  selected?: string;
  tools?: boolean; // test tools open
}

// The city map. It shows one district at a time: 4 places along one road, read
// from left to right, with the boss at the end. Tabs at the top switch district.
// The scene only draws; every rule is in campaign/Campaign.ts. After any change
// it simply restarts itself and draws the new state.
export class MapScene extends Phaser.Scene {
  private selected!: Territory;
  private district!: District;
  private places: Territory[] = [];
  private tools = false;
  private cashText!: Phaser.GameObjects.Text;

  constructor() {
    super('Map');
  }

  create(data?: MapData) {
    campaign.tick();
    this.tools = !!data?.tools;
    this.selected = data?.selected ? territoryById(data.selected) : this.bestPlace(TERRITORIES);
    this.district = districtOf(this.selected);
    this.places = TERRITORIES.filter((t) => t.district === this.district.id);

    this.drawHeader();
    this.drawTabs();
    this.drawGround();
    this.drawRoad();
    this.places.forEach((t, i) => this.drawPlace(t, i));
    this.drawInfo();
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

  /** The place the player most likely wants: a raid, else the next one to take, else the first locked one, else the last. */
  private bestPlace(list: Territory[]): Territory {
    return (
      list.find((t) => this.stateOf(t) === 'raid') ??
      list.find((t) => this.stateOf(t) === 'open') ??
      list.find((t) => !campaign.owns(t.id)) ??
      list[list.length - 1]
    );
  }

  private stateOf(t: Territory): State {
    if (campaign.raid?.id === t.id) return 'raid';
    if (campaign.owns(t.id)) return 'yours';
    return campaign.blockedReason(t) ? 'locked' : 'open';
  }

  // ------------------------------------------------------------ top of screen

  private drawHeader() {
    this.add.rectangle(640, 40, 1232, 56, COLORS.panel);
    this.cashText = addText(this, 44, 40, `Cash ${money(campaign.cash)}`, 26, COLORS.gold).setOrigin(0, 0.5);
    addText(this, 270, 40, `+${campaign.incomePerMinute} per minute`, 17, COLORS.textMuted).setOrigin(0, 0.5);
    addText(this, 640, 40, 'City map', 26).setOrigin(0.5);
    addText(this, 1236, 40, `Places ${campaign.ownedCount}/${TERRITORIES.length}   Stars ${campaign.totalStars}/${TERRITORIES.length * 3}`, 17, COLORS.textMuted).setOrigin(1, 0.5);
  }

  /** One tab per district, in story order. Locked districts can be looked at too. */
  private drawTabs() {
    const w = 240;
    DISTRICTS.forEach((d, i) => {
      const list = TERRITORIES.filter((t) => t.district === d.id);
      const taken = list.filter((t) => campaign.owns(t.id)).length;
      const raided = list.some((t) => this.stateOf(t) === 'raid');
      const reached = taken > 0 || list.some((t) => this.stateOf(t) === 'open');
      const here = d === this.district;
      const x = LEFT + w / 2 + i * (w + 8);
      const tab = this.add.rectangle(x, 102, w, 40, here ? COLORS.laneHover : COLORS.panel)
        .setStrokeStyle(here ? 3 : 1, raided ? 0xe24b4a : here ? 0xfac775 : COLORS.lane)
        .setInteractive({ useHandCursor: true });
      tab.on('pointerdown', () => this.refresh(this.bestPlace(list).id));
      const note = raided ? 'RAID!' : taken === list.length ? 'Done' : reached ? `${taken} of ${list.length}` : 'Locked';
      addText(this, x - w / 2 + 12, 102, `${i + 1}  ${d.name}`, 17, reached ? COLORS.text : COLORS.textMuted).setOrigin(0, 0.5);
      addText(this, x + w / 2 - 12, 102, note, 14, raided ? RED : taken === list.length ? GREEN : COLORS.textMuted).setOrigin(1, 0.5);
    });
  }

  // ---------------------------------------------------------- district screen

  /** Dark ground with faint blocks of houses, so it reads as a city and not as a diagram. */
  private drawGround() {
    this.add.rectangle(LEFT, TOP, RIGHT - LEFT, BOTTOM - TOP, 0x1a1724).setOrigin(0).setStrokeStyle(2, COLORS.lane);
    // the same "random" houses every time a district is opened
    const rnd = new Phaser.Math.RandomDataGenerator([this.district.id]);
    const g = this.add.graphics();
    for (let x = LEFT + 14; x < RIGHT - 50; x += 58) {
      for (let y = TOP + 12; y < BOTTOM - 40; y += 52) {
        if (rnd.frac() < 0.3) continue;
        const w = rnd.between(24, 44);
        const h = rnd.between(20, 38);
        const px = x + rnd.between(0, 10);
        const py = y + rnd.between(0, 8);
        g.fillStyle(0x24202f).fillRect(px, py, w, h);
        if (rnd.frac() < 0.35) g.fillStyle(0xfac775, 0.16).fillRect(px + 6, py + 6, 5, 5);
      }
    }
    const n = DISTRICTS.indexOf(this.district) + 1;
    const title = addText(this, 605, BOTTOM - 22, `District ${n}: ${this.district.name}`, 22, COLORS.gold).setOrigin(0.5);
    title.setBackgroundColor('#1a1724').setPadding(10, 3, 10, 3);
  }

  /** One winding road: in from the left, through all 4 places, and out to the next district. */
  private drawRoad() {
    const last = this.places[this.places.length - 1];
    const next = DISTRICTS[DISTRICTS.indexOf(this.district) + 1];
    const stops = [{ x: LEFT, y: this.places[0].y + 30 }, ...this.places.map((t) => ({ x: t.x, y: t.y }))];
    if (next) stops.push({ x: RIGHT, y: last.y - 20 });

    // a bend halfway between every two stops keeps the road from looking ruled
    const points: Phaser.Math.Vector2[] = [];
    stops.forEach((s, i) => {
      points.push(new Phaser.Math.Vector2(s.x, s.y));
      const to = stops[i + 1];
      if (!to) return;
      const bend = i === 0 || to.x === RIGHT ? 0 : i % 2 ? -26 : 26;
      points.push(new Phaser.Math.Vector2((s.x + to.x) / 2, (s.y + to.y) / 2 + bend));
    });
    const road = new Phaser.Curves.Spline(points);
    const legs = stops.length - 1;
    const leg = (i: number, steps = 30) => Array.from({ length: steps + 1 }, (_, k) => road.getPoint((i + k / steps) / legs));

    const g = this.add.graphics();
    for (let i = 0; i < legs; i++) g.lineStyle(34, 0x0f0d15).strokePoints(leg(i));
    for (let i = 0; i < legs; i++) {
      // a leg is lit once the place it comes from is yours
      const from = i === 0 ? null : this.places[i - 1];
      const to = this.places[i];
      const done = !from || campaign.owns(from.id);
      const mine = done && (!to || campaign.owns(to.id));
      g.lineStyle(24, mine ? 0x1f5f4c : 0x34303f).strokePoints(leg(i));
      // dashes along the middle of the road
      const pts = leg(i, 28);
      g.lineStyle(3, mine ? 0x5dcaa5 : 0x6a6578, mine ? 0.9 : 0.6);
      for (let k = 1; k < pts.length - 1; k += 2) g.lineBetween(pts[k].x, pts[k].y, pts[k + 1].x, pts[k + 1].y);

      if (to && this.stateOf(to) === 'open') this.marchTo(road, i / legs, (i + 1) / legs);
    }

    if (next) {
      const open = campaign.owns(last.id);
      const go = addText(this, RIGHT - 8, last.y + 14, `${next.name} >`, 15, open ? COLORS.gold : COLORS.textMuted).setOrigin(1, 0);
      go.setBackgroundColor('#1a1724').setPadding(4, 2, 4, 2).setInteractive({ useHandCursor: true });
      go.on('pointerdown', () => this.refresh(this.bestPlace(TERRITORIES.filter((t) => t.district === next.id)).id));
    }
  }

  /** Orange dots walking down the road show where to go next. */
  private marchTo(road: Phaser.Curves.Spline, from: number, to: number) {
    for (let i = 0; i < 4; i++) {
      const dot = this.add.circle(0, 0, 6, ORANGE);
      const walk = { t: 0 };
      const place = () => {
        const p = road.getPoint(from + (to - from) * walk.t);
        dot.setPosition(p.x, p.y);
      };
      walk.t = i / 4;
      place();
      this.tweens.addCounter({
        from: 0, to: 1, duration: 3200, repeat: -1,
        onUpdate: (tw) => {
          walk.t = ((tw.getValue() ?? 0) + i / 4) % 1;
          place();
        },
      });
    }
  }

  /** One place: a building with its number, name, stars and state in words. */
  private drawPlace(t: Territory, i: number) {
    const { w, h } = SIZES[i];
    const state = this.stateOf(t);
    const { x, y } = t;
    const look = {
      yours: { wall: 0x1b6b54, edge: 0x5dcaa5, light: 0xffe9a8, note: 'Yours', color: GREEN },
      raid: { wall: 0x6d2a2a, edge: 0xe24b4a, light: 0xffe9a8, note: 'Under attack!', color: RED },
      open: { wall: 0x8a3030, edge: ORANGE, light: 0xffc46b, note: 'Attack now', color: COLORS.gold },
      locked: { wall: 0x34303f, edge: 0x5a566b, light: 0x4a4658, note: 'Locked', color: COLORS.textMuted },
    }[state];

    if (state === 'open' || state === 'raid') {
      const glow = this.add.rectangle(x, y, w + 14, h + 14).setStrokeStyle(4, look.edge);
      this.tweens.add({ targets: glow, scaleX: 1.14, scaleY: 1.14, alpha: 0, duration: 1100, repeat: -1 });
    }
    if (t === this.selected) this.add.rectangle(x, y, w + 14, h + 14).setStrokeStyle(3, 0xf1efe8);

    const body = this.add.rectangle(x, y, w, h, look.wall).setStrokeStyle(3, look.edge).setInteractive({ useHandCursor: true });
    body.on('pointerdown', () => this.refresh(t.id));
    body.on('pointerover', () => body.setAlpha(0.85));
    body.on('pointerout', () => body.setAlpha(1));

    // rows of windows, a door, and the number (or BOSS) on a sign
    const cols = i + 3;
    const rows = t.isBoss ? 3 : 2;
    const gap = w / (cols + 1);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) this.add.rectangle(x - w / 2 + gap * (c + 1), y - h / 2 + 16 + r * 20, 9, 11, look.light, (r + c + i) % 3 ? 1 : 0.35);
    }
    this.add.rectangle(x, y + h / 2 - 2, 30, 4, look.edge);
    const sign = addText(this, x, y + h / 2 - 22, t.isBoss ? `BOSS: ${bossById(this.district.boss).short}` : String(i + 1), t.isBoss ? 17 : 22).setOrigin(0.5);
    sign.setBackgroundColor('#14121c').setPadding(8, 2, 8, 2);

    const patch = (text: Phaser.GameObjects.Text) => text.setOrigin(0.5).setBackgroundColor('#1a1724').setPadding(5, 1, 5, 1);
    patch(addText(this, x, y + h / 2 + 18, t.name, 16, state === 'locked' ? COLORS.textMuted : COLORS.text));
    patch(addText(this, x, y + h / 2 + 38, look.note, 14, look.color));
    if (campaign.starsOf(t.id)) {
      this.add.rectangle(x, y - h / 2 - 18, 72, 22, 0x1a1724);
      drawStars(this, x, y - h / 2 - 18, campaign.starsOf(t.id), 9);
    }
  }

  // ------------------------------------------------- info bar for the selection

  private drawInfo() {
    const t = this.selected;
    const d = this.district;
    const state = this.stateOf(t);
    const limit = t.isBoss ? ECONOMY.stars.bossSeconds : ECONOMY.stars.seconds;
    const y = 516;

    this.add.rectangle(LEFT, y, RIGHT - LEFT, 118, COLORS.panel).setOrigin(0).setStrokeStyle(2, state === 'raid' ? 0xe24b4a : COLORS.lane);
    addText(this, 44, y + 12, t.name, 24);
    addText(this, 44, y + 48, `${t.isBoss ? `Boss fight: ${bossById(d.boss).name}` : `${DIFFICULTY[t.difficulty].name} fight`}  ·  enemy level ${d.enemyLevel}`, 15, COLORS.textMuted);
    addText(this, 44, y + 74, `Earns ${d.coinsPerMinute} coins per minute`, 16, COLORS.gold);

    addText(this, 380, y + 14, 'Their units', 14, COLORS.textMuted);
    addText(this, 380, y + 36, t.enemies.map((id) => unitById(id).short).join(', '), 16, COLORS.text, 230);

    addText(this, 650, y + 14, `Stars (${d.loot} coins each)`, 14, COLORS.textMuted);
    drawStars(this, 850, y + 22, campaign.starsOf(t.id), 9);
    addText(this, 650, y + 38, `1. Win\n2. Keep safehouse above ${ECONOMY.stars.baseShare * 100}%\n3. Win in under ${formatTime(limit)}`, 15, COLORS.textMuted);

    const bx = 1090;
    const by = y + 59;
    if (state === 'raid') {
      addText(this, bx, y + 24, `Hold out for ${ECONOMY.raid.seconds} seconds or lose it`, 14, RED).setOrigin(0.5);
      createButton(this, bx - 76, y + 72, 'Defend', () => this.fight(t, true), 142, 54, { accent: 0xe24b4a });
      createButton(this, bx + 76, y + 72, 'Give up', () => this.confirm(`Give up ${t.name}? You lose its income.`, () => {
        campaign.finishRaid(false);
        this.refresh();
      }), 142, 54);
      return;
    }
    const blocked = campaign.blockedReason(t);
    if (blocked) {
      addText(this, bx, by, blocked, 17, RED, 290).setOrigin(0.5).setAlign('center');
      return;
    }
    const mine = state === 'yours';
    createButton(this, bx, by, mine ? 'Play again for stars' : 'Attack', () => this.fight(t, false), 294, 64, { accent: mine ? undefined : ORANGE });
  }

  private drawFooter() {
    const y = 676;
    createButton(this, 124, y, 'Menu', () => this.scene.start('Menu'), 200, 52);
    createButton(this, 344, y, 'Crew', () => this.scene.start('Crew', {}), 200, 52);
    createButton(this, 564, y, 'Upgrades', () => this.scene.start('Upgrade'), 200, 52, { accent: campaign.canUpgrade ? 0xfac775 : undefined });
    if (campaign.canUpgrade) this.add.circle(652, y - 16, 6, 0xfac775);

    if (!this.tools && campaign.raid) {
      const go = addText(this, 690, y, `${campaign.raid.name} is under attack!`, 18, RED).setOrigin(0, 0.5);
      go.setInteractive({ useHandCursor: true }).on('pointerdown', () => this.refresh(campaign.raid!.id));
    } else if (!this.tools && !campaign.canSave) {
      addText(this, 690, y, 'This browser blocks saving: progress will be lost', 15, RED, 260).setOrigin(0, 0.5);
    }

    // Test tools: jump ahead without playing 20 battles. Remove before launch (Phase 8).
    createButton(this, 1171, y, this.tools ? 'Close tools' : 'Test tools (debug)', () => {
      this.tools = !this.tools;
      this.refresh();
    }, 170, 40, { fontSize: 15 });
    if (this.tools) this.drawTools(y);
  }

  private drawTools(y: number) {
    const t = this.selected;
    const act = (fn: () => void) => () => {
      fn();
      this.refresh();
    };
    const tools: [string, () => void][] = [
      ['+1,000 cash', act(() => campaign.debug.addCash(1000))],
      ['Away 1 hour', act(() => campaign.debug.skipHours(1))],
      ['Away 10 hours', act(() => campaign.debug.skipHours(10))],
      // wins the selected place, then moves on to the next one
      ['Win selected', () => {
        if (!campaign.raid && !campaign.owns(t.id)) campaign.debug.capture(t.id);
        this.scene.restart({ tools: true } satisfies MapData);
      }],
      ['Start a raid', () => {
        campaign.debug.raidNow();
        this.refresh(campaign.raid?.id);
      }],
      ['Reset progress', () => this.confirm('Delete all progress and start over?', () => {
        campaign.reset();
        this.scene.restart({ tools: true } satisfies MapData);
      })],
    ];
    tools.forEach(([name, run], i) => createButton(this, 741 + (i % 3) * 132, y - 15 + Math.floor(i / 3) * 31, name, run, 126, 28, { fontSize: 14, accent: ORANGE }));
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
