import Phaser from 'phaser';
import { COLORS, FONT } from '../config';
import { DIFFICULTY, DISTRICTS, District, ECONOMY, MAPS, STYLES, TERRITORIES, Territory, UNITS, bossById, districtOf, incomeOf, lootOf, territoryById, unitById } from '../data';
import { campaign } from '../campaign/Campaign';
import { createButton } from '../ui/Button';
import { addText, drawStars, money } from '../ui/widgets';
import { formatTime } from '../ui/format';

// The map fills the whole screen; the bars lie over its top and bottom edges.
const RIGHT = 1280;
const TOP = 84;     // below the header and tabs
const BOTTOM = 626; // above the info bar

const GREEN = '#5dcaa5';
const RED = '#f09595';
const ORANGE = 0xef9f27;

const NODE_R = 21; // a sub-area
const PIN_R = 16;  // a sub-area's pin on a painted map
const MAIN = { w: 128, h: 118 }; // the main area at the end of the road

type State = 'yours' | 'raid' | 'open' | 'locked';

interface MapData {
  selected?: string;
  tools?: boolean; // test tools open
}

// The city map. It shows one district at a time: 10 sub-areas along one road,
// read from left to right, and the boss's main area at the end. Tabs at the top switch district.
// The scene only draws; every rule is in campaign/Campaign.ts. After any change
// it simply restarts itself and draws the new state.
export class MapScene extends Phaser.Scene {
  private selected!: Territory;
  private district!: District;
  private places: Territory[] = [];
  private tools = false;
  private pins = new Map<string, { x: number; y: number }>(); // where each place stands on screen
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

    if (MAPS[this.district.id]) {
      this.drawPaintedMap();
    } else {
      this.drawGround();
      this.drawRoad();
      this.places.forEach((t, i) => this.drawPlace(t, i));
    }
    this.drawHeader();
    this.drawTabs();
    this.drawInfo();
    this.drawTestTools();
    if (campaign.away) this.showAway();

    // the cash counter keeps running while the map is open
    let seconds = 0;
    this.time.addEvent({
      delay: 1000,
      loop: true,
      callback: () => {
        campaign.tick();
        this.showCash();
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
    this.add.rectangle(640, 22, 1280, 44, COLORS.panel).setInteractive().setDepth(20);
    this.cashText = addText(this, 20, 22, '', 21, COLORS.gold).setOrigin(0, 0.5).setDepth(21);
    this.showCash();
    addText(this, 300, 22, `+${campaign.incomePerMinute} per minute`, 16, COLORS.textMuted).setOrigin(0, 0.5).setDepth(21);
    addText(this, 640, 22, `Places ${campaign.ownedCount}/${TERRITORIES.length}   Stars ${campaign.totalStars}/${TERRITORIES.length * 3}`, 16, COLORS.textMuted).setOrigin(0.5).setDepth(21);
    const button = (x: number, name: string, go: () => void, accent?: number) => createButton(this, x, 22, name, go, 120, 34, { fontSize: 17, accent }).setDepth(21);
    button(948, 'Upgrades', () => this.scene.start('Upgrade'), campaign.canUpgrade ? 0xfac775 : undefined);
    if (campaign.canUpgrade) this.add.circle(1004, 10, 5, 0xfac775).setDepth(22);
    button(1078, 'Crew', () => this.scene.start('Crew', {}));
    button(1208, 'Menu', () => this.scene.start('Menu'));
  }

  /** Cash against the storage limit. Turns red when full, because then all income is lost. */
  private showCash() {
    this.cashText.setText(`Cash ${money(campaign.cash)} / ${money(campaign.storageCap)}${campaign.storageFull ? '  FULL' : ''}`);
    this.cashText.setColor(campaign.storageFull ? RED : COLORS.gold);
  }

  /** One tab per district, in story order. Locked districts can be looked at too. */
  private drawTabs() {
    const w = 252;
    DISTRICTS.forEach((d, i) => {
      const list = TERRITORIES.filter((t) => t.district === d.id);
      const taken = list.filter((t) => campaign.owns(t.id)).length;
      const raided = list.some((t) => this.stateOf(t) === 'raid');
      const reached = i < campaign.districtsReached;
      const here = d === this.district;
      const x = 2 + w / 2 + i * (w + 4);
      const tab = this.add.rectangle(x, 64, w, 34, here ? COLORS.laneHover : COLORS.panel)
        .setStrokeStyle(here ? 3 : 1, raided ? 0xe24b4a : here ? 0xfac775 : COLORS.lane)
        .setDepth(20)
        .setInteractive({ useHandCursor: true });
      tab.on('pointerdown', () => this.refresh(this.bestPlace(list).id));
      const note = raided ? 'RAID!' : taken === list.length ? 'Done' : reached ? `${taken} of ${list.length}` : 'Locked';
      addText(this, x - w / 2 + 12, 64, `${i + 1}  ${d.name}`, 16, reached ? COLORS.text : COLORS.textMuted).setOrigin(0, 0.5).setDepth(21);
      addText(this, x + w / 2 - 12, 64, note, 14, raided ? RED : taken === list.length ? GREEN : COLORS.textMuted).setOrigin(1, 0.5).setDepth(21);
    });
  }

  // ---------------------------------------------------------- district screen

  /** Dark ground with faint blocks of houses, so it reads as a city and not as a diagram. */
  private drawGround() {
    this.add.rectangle(0, TOP, RIGHT, BOTTOM - TOP, 0x1a1724).setOrigin(0);
    // the same "random" houses every time a district is opened
    const rnd = new Phaser.Math.RandomDataGenerator([this.district.id]);
    const g = this.add.graphics();
    for (let x = 14; x < RIGHT - 50; x += 58) {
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
    addText(this, 16, TOP + 10, `District ${n}: ${this.district.name}`, 20, COLORS.gold).setBackgroundColor('#1a1724').setPadding(4, 2, 4, 2).setDepth(5);
  }

  // ------------------------------------------------------------- painted map

  /**
   * A district with its own picture (see data/maps.json). The picture already
   * shows the road and the buildings, so the game only adds what changes: light
   * on places, a green road where you rule, pins, names and stars.
   */
  private drawPaintedMap() {
    const art = MAPS[this.district.id]!;
    const k = 1280 / art.width; // picture pixels -> screen pixels
    this.add.image(640, 360, `map-${this.district.id}`).setDisplaySize(1280, 720);
    this.makeGlow();
    const g = this.add.graphics().setDepth(2);

    this.places.forEach((t, i) => {
      const { building, road } = art.places[t.id];
      const [bx, by, size] = building.map((n) => n * k);
      const pts = road.map(([x, y, seen = 1]) => ({ x: x * k, y: y * k, seen }));
      const pin = pts[pts.length - 1];
      const before = i > 0 ? this.pins.get(this.places[i - 1].id)! : pts[0];
      const path = [{ ...before, seen: 1 }, ...pts];
      this.pins.set(t.id, pin);
      const state = this.stateOf(t);

      // light: locked places lie in the dark, the next target glows, yours are green
      const glow = this.add.image(bx, by, 'glow').setDisplaySize(size * 3.4, size * 3).setDepth(1);
      if (state === 'locked') glow.setTint(0x05040a).setAlpha(0.72);
      else {
        glow.setTint({ yours: 0x1d9e75, open: ORANGE, raid: 0xe24b4a }[state]).setBlendMode(Phaser.BlendModes.ADD).setAlpha(state === 'yours' ? 0.22 : 0.55);
        if (state !== 'yours') this.tweens.add({ targets: glow, alpha: 0.2, duration: 800, yoyo: true, repeat: -1 });
      }

      if (state === 'yours' || state === 'raid') {
        g.lineStyle(8, 0x5dcaa5, 0.55);
        for (let p = 1; p < path.length; p++) if (path[p].seen) g.lineBetween(path[p - 1].x, path[p - 1].y, path[p].x, path[p].y);
      }
      if (state === 'open') this.marchAlong(path);

      // the whole building is clickable, not just the pin
      const zone = this.add.circle(bx, by, size, 0xffffff, 0.001).setDepth(3).setInteractive({ useHandCursor: true });
      this.drawPin(t, i, pin, state, zone);
    });

    const next = DISTRICTS[DISTRICTS.indexOf(this.district) + 1];
    if (next) this.nextDistrict(next, 430);
  }

  /** A soft round light, made once and tinted for each use. */
  private makeGlow() {
    if (this.textures.exists('glow')) return;
    const tex = this.textures.createCanvas('glow', 128, 128)!;
    const c = tex.getContext();
    const grad = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.6)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = grad;
    c.fillRect(0, 0, 128, 128);
    tex.refresh();
  }

  private drawPin(t: Territory, i: number, { x, y }: { x: number; y: number }, state: State, zone: Phaser.GameObjects.Arc) {
    const look = this.look(state);
    const r = t.isBoss ? PIN_R + 6 : PIN_R;
    if (state === 'open' || state === 'raid') {
      const ring = this.add.circle(x, y, r + 3).setStrokeStyle(4, look.edge).setDepth(6);
      this.tweens.add({ targets: ring, scale: 1.7, alpha: 0, duration: 1100, repeat: -1 });
    }
    if (t === this.selected) this.add.circle(x, y, r + 5).setStrokeStyle(3, 0xf1efe8).setDepth(6);
    const pin = this.add.circle(x, y, r, look.wall).setStrokeStyle(3, look.edge).setDepth(7).setInteractive({ useHandCursor: true });
    addText(this, x, y, state === 'raid' ? '!' : t.isBoss ? 'BOSS' : String(i + 1), t.isBoss && state !== 'raid' ? 12 : 16, state === 'locked' ? COLORS.textMuted : COLORS.text).setOrigin(0.5).setDepth(8);
    if (this.perkOf(t)) this.add.star(x + 13, y - 13, 4, 4, 9, campaign.starsOf(t.id) ? 0x5dcaa5 : 0xfac775).setDepth(8);

    // names of locked places only appear on hover, so the picture stays clean
    const name = addText(this, x, y + r + 5, t.name, 13, look.color).setOrigin(0.5, 0).setBackgroundColor('#14121ccc').setPadding(5, 2, 5, 2).setDepth(9);
    const always = state !== 'locked' || t === this.selected || t.isBoss;
    name.setVisible(always);
    if (campaign.starsOf(t.id)) {
      this.add.rectangle(x, y - r - 11, 46, 14, 0x14121c, 0.8).setDepth(7);
      drawStars(this, x, y - r - 11, campaign.starsOf(t.id), 6, 8);
    }
    for (const part of [pin, zone]) {
      part.on('pointerdown', () => this.refresh(t.id));
      part.on('pointerover', () => { name.setVisible(true).setDepth(12); pin.setScale(1.15); });
      part.on('pointerout', () => { name.setVisible(always).setDepth(9); pin.setScale(1); });
    }
  }

  /** Orange dots walking along a painted road, at the same speed however long it is. */
  private marchAlong(path: { x: number; y: number; seen: number }[]) {
    const at = [0];
    for (let p = 1; p < path.length; p++) at.push(at[p - 1] + Math.hypot(path[p].x - path[p - 1].x, path[p].y - path[p - 1].y));
    const total = at[at.length - 1];
    const count = Math.max(2, Math.round(total / 45));
    const dots = Array.from({ length: count }, () => this.add.circle(0, 0, 5, ORANGE).setStrokeStyle(2, 0x14121c).setDepth(5));
    const place = (walk: number) => dots.forEach((dot, n) => {
      const d = ((walk + n / count) % 1) * total;
      const p = Math.max(1, at.findIndex((a) => a >= d));
      const f = (d - at[p - 1]) / (at[p] - at[p - 1] || 1);
      dot.setPosition(path[p - 1].x + (path[p].x - path[p - 1].x) * f, path[p - 1].y + (path[p].y - path[p - 1].y) * f).setVisible(path[p].seen > 0);
    });
    place(0);
    this.tweens.addCounter({ from: 0, to: 1, duration: total * 22, repeat: -1, onUpdate: (tw) => place(tw.getValue() ?? 0) });
  }

  /** The way on to the next district, at the right edge. */
  private nextDistrict(next: District, y: number) {
    const open = campaign.owns(this.places[this.places.length - 1].id);
    const go = addText(this, RIGHT - 8, y, `${next.name} >`, 16, open ? COLORS.gold : COLORS.textMuted).setOrigin(1, 0.5);
    go.setBackgroundColor('#14121ccc').setPadding(8, 5, 8, 5).setDepth(9).setInteractive({ useHandCursor: true });
    go.on('pointerdown', () => this.refresh(this.bestPlace(TERRITORIES.filter((t) => t.district === next.id)).id));
  }

  // ---------------------------------------- drawn map (districts without a picture)

  /** One winding road: in from the left, through every place, and out to the next district. */
  private drawRoad() {
    const last = this.places[this.places.length - 1];
    const next = DISTRICTS[DISTRICTS.indexOf(this.district) + 1];
    const stops = [{ x: 0, y: this.places[0].y + 12 }, ...this.places.map((t) => ({ x: t.x, y: t.y }))];
    if (next) stops.push({ x: RIGHT, y: last.y - 20 });

    const points = stops.map((p) => new Phaser.Math.Vector2(p.x, p.y));
    const road = new Phaser.Curves.Spline(points);
    const legs = stops.length - 1;
    const leg = (i: number, steps = 30) => Array.from({ length: steps + 1 }, (_, k) => road.getPoint((i + k / steps) / legs));

    const g = this.add.graphics();
    for (let i = 0; i < legs; i++) g.lineStyle(24, 0x0f0d15).strokePoints(leg(i));
    for (let i = 0; i < legs; i++) {
      // a leg is lit once the place it comes from is yours
      const from = i === 0 ? null : this.places[i - 1];
      const to = this.places[i];
      const done = !from || campaign.owns(from.id);
      const mine = done && (!to || campaign.owns(to.id));
      g.lineStyle(16, mine ? 0x1f5f4c : 0x34303f).strokePoints(leg(i));
      // dashes along the middle of the road
      const pts = leg(i, 14);
      g.lineStyle(2, mine ? 0x5dcaa5 : 0x6a6578, mine ? 0.9 : 0.6);
      for (let k = 1; k < pts.length - 1; k += 2) g.lineBetween(pts[k].x, pts[k].y, pts[k + 1].x, pts[k + 1].y);

      if (to && this.stateOf(to) === 'open') this.marchTo(road, i / legs, (i + 1) / legs);
    }

    if (next) this.nextDistrict(next, last.y - 76);
  }

  /** Orange dots walking down the road show where to go next. */
  private marchTo(road: Phaser.Curves.Spline, from: number, to: number) {
    for (let i = 0; i < 3; i++) {
      const dot = this.add.circle(0, 0, 5, ORANGE);
      const walk = { t: 0 };
      const place = () => {
        const p = road.getPoint(from + (to - from) * walk.t);
        dot.setPosition(p.x, p.y);
      };
      walk.t = i / 3;
      place();
      this.tweens.addCounter({
        from: 0, to: 1, duration: 2400, repeat: -1,
        onUpdate: (tw) => {
          walk.t = ((tw.getValue() ?? 0) + i / 3) % 1;
          place();
        },
      });
    }
  }

  private look(state: State) {
    return {
      yours: { wall: 0x1b6b54, edge: 0x5dcaa5, light: 0xffe9a8, color: COLORS.text as string },
      raid: { wall: 0x6d2a2a, edge: 0xe24b4a, light: 0xffe9a8, color: RED },
      open: { wall: 0x8a3030, edge: ORANGE, light: 0xffc46b, color: COLORS.gold as string },
      locked: { wall: 0x34303f, edge: 0x5a566b, light: 0x4a4658, color: COLORS.textMuted as string },
    }[state];
  }

  /** A text on a patch of ground colour, so the road never runs through the letters. */
  private label(x: number, y: number, text: string, size: number, color: string, wrap = 0) {
    return addText(this, x, y, text, size, color, wrap).setOrigin(0.5, 0).setAlign('center').setLineSpacing(0).setBackgroundColor('#1a1724').setPadding(4, 1, 4, 1).setDepth(5);
  }

  private drawPlace(t: Territory, i: number) {
    const state = this.stateOf(t);
    const look = this.look(state);
    const { x, y } = t;
    const [w, h] = t.isBoss ? [MAIN.w, MAIN.h] : [NODE_R * 2, NODE_R * 2];
    const shape = (grow: number) => (t.isBoss ? this.add.rectangle(x, y, w + grow, h + grow) : this.add.circle(x, y, NODE_R + grow / 2)).setDepth(6);

    if (state === 'open' || state === 'raid') {
      const glow = shape(8).setStrokeStyle(4, look.edge);
      this.tweens.add({ targets: glow, scale: t.isBoss ? 1.12 : 1.5, alpha: 0, duration: 1100, repeat: -1 });
    }
    if (t === this.selected) shape(12).setStrokeStyle(3, 0xf1efe8);
    const body = shape(0).setFillStyle(look.wall).setStrokeStyle(3, look.edge).setInteractive({ useHandCursor: true });
    body.on('pointerdown', () => this.refresh(t.id));
    body.on('pointerover', () => body.setAlpha(0.8));
    body.on('pointerout', () => body.setAlpha(1));

    if (t.isBoss) {
      // the main area is a building: windows, a door and the boss's name on a sign
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 6; c++) this.add.rectangle(x - 48 + c * 19, y - 40 + r * 20, 9, 11, look.light, (r + c) % 3 ? 1 : 0.35).setDepth(6);
      }
      addText(this, x, y + 12, 'MAIN AREA', 13, COLORS.textMuted).setOrigin(0.5).setDepth(6);
      addText(this, x, y + 36, bossById(this.district.boss).short, 20).setOrigin(0.5).setBackgroundColor('#14121c').setPadding(8, 2, 8, 2).setDepth(6);
    } else {
      addText(this, x, y, state === 'raid' ? '!' : String(i + 1), 18, state === 'locked' ? COLORS.textMuted : COLORS.text).setOrigin(0.5).setDepth(6);
      // every 5th place carries a bonus: a gold gem on its corner until it is earned
      if (this.perkOf(t)) this.add.star(x + 17, y - 17, 4, 5, 10, campaign.starsOf(t.id) ? 0x5dcaa5 : 0xfac775).setDepth(7);
    }

    this.label(x, y + h / 2 + 5, t.name, t.isBoss ? 16 : 12, look.color, t.isBoss ? 0 : 92);
    if (campaign.starsOf(t.id)) {
      this.add.rectangle(x, y - h / 2 - 11, 46, 14, 0x1a1724).setDepth(5);
      drawStars(this, x, y - h / 2 - 11, campaign.starsOf(t.id), t.isBoss ? 8 : 6, 6);
    }
  }

  private perkOf(t: Territory) {
    return ECONOMY.perks.find((p) => p.place === t.id);
  }

  // ------------------------------------------------- info bar for the selection

  private drawInfo() {
    const t = this.selected;
    const d = this.district;
    const state = this.stateOf(t);
    const limit = t.isBoss ? ECONOMY.stars.bossSeconds : ECONOMY.stars.seconds;
    const y = BOTTOM;
    const say = (x: number, dy: number, text: string, size: number, color: string = COLORS.text, wrap = 0) => addText(this, x, y + dy, text, size, color, wrap).setDepth(21);

    this.add.rectangle(0, y, 1280, 720 - y, COLORS.panel).setOrigin(0).setInteractive().setDepth(20);
    this.add.rectangle(0, y, 1280, 3, state === 'raid' ? 0xe24b4a : COLORS.lane).setOrigin(0).setDepth(21);
    say(20, 11, t.name, 22);
    say(20, 41, `${t.isBoss ? `Boss fight: ${bossById(d.boss).name}` : `${DIFFICULTY[t.difficulty].name} fight`}  ·  enemy level ${t.level}  ·  earns ${incomeOf(t)} per minute`, 14, COLORS.textMuted);
    const bonus = this.bonusText(t);
    say(20, 64, bonus || `${STYLES[t.style].name}: ${STYLES[t.style].text.toLowerCase()}`, 14, bonus ? COLORS.gold : COLORS.textMuted);

    say(500, 12, 'Their units', 13, COLORS.textMuted);
    say(500, 32, t.enemies.map((id) => unitById(id).short).join(', '), 14, COLORS.text, 210);

    say(730, 12, `Stars (${lootOf(t)} coins each)`, 13, COLORS.textMuted);
    drawStars(this, 920, y + 20, campaign.starsOf(t.id), 8, 21);
    say(730, 32, `1. Win   2. Safehouse above ${ECONOMY.stars.baseShare * 100}%\n3. Win in under ${formatTime(limit)}`, 14, COLORS.textMuted);

    const bx = 1125;
    const by = y + 48;
    if (state === 'raid') {
      addText(this, bx, y + 16, `Hold out for ${ECONOMY.raid.seconds} seconds or lose it`, 14, RED).setOrigin(0.5).setDepth(21);
      createButton(this, bx - 72, y + 56, 'Defend', () => this.fight(t, true), 136, 48, { accent: 0xe24b4a }).setDepth(21);
      createButton(this, bx + 72, y + 56, 'Give up', () => this.confirm(`Give up ${t.name}? You lose its income.`, () => {
        campaign.finishRaid(false);
        this.refresh();
      }), 136, 48).setDepth(21);
      return;
    }
    const blocked = campaign.blockedReason(t);
    if (blocked) {
      addText(this, bx, by, blocked, 17, RED, 290).setOrigin(0.5).setAlign('center').setDepth(21);
      return;
    }
    const mine = state === 'yours';
    createButton(this, bx, by, mine ? 'Play again for stars' : 'Attack', () => this.fight(t, false), 280, 60, { accent: mine ? undefined : ORANGE }).setDepth(21);
  }

  /** What taking this place gives besides coins: a bonus, a new unit, or both. */
  private bonusText(t: Territory): string {
    if (campaign.starsOf(t.id)) return '';
    const unit = UNITS.find((u) => u.unlock === t.id || (t.isBoss && u.unlock === this.district.boss));
    const parts = [unit ? `New unit: ${unit.name}` : '', this.perkOf(t)?.text ?? ''].filter(Boolean);
    return parts.length ? `Bonus: ${parts.join('. ')}` : '';
  }

  private drawTestTools() {
    // messages just under the tabs
    if (campaign.raid && this.selected.id !== campaign.raid.id) {
      const go = addText(this, 640, TOP + 18, `${campaign.raid.name} is under attack! Click to go there`, 16, RED).setOrigin(0.5);
      go.setBackgroundColor('#14121ce6').setPadding(10, 4, 10, 4).setDepth(20).setInteractive({ useHandCursor: true }).on('pointerdown', () => this.refresh(campaign.raid!.id));
    } else if (!campaign.canSave) {
      addText(this, 640, TOP + 18, 'This browser blocks saving: progress will be lost', 15, RED).setOrigin(0.5).setBackgroundColor('#14121ce6').setPadding(10, 4, 10, 4).setDepth(20);
    }

    // Test tools: jump ahead without playing 55 battles. Remove before launch (Phase 8).
    createButton(this, 1204, TOP + 18, this.tools ? 'Close tools' : 'Test tools (debug)', () => {
      this.tools = !this.tools;
      this.refresh();
    }, 144, 28, { fontSize: 14 }).setDepth(20);
    if (this.tools) this.drawTools();
  }

  /**
   * For placing things on a painted map: shows the mouse position in picture
   * pixels. Each click adds a point to the list, which is copied to the clipboard
   * ready to paste into data/maps.json. Click Close tools to stop.
   */
  private startPositionTool() {
    const k = (MAPS[this.district.id]?.width ?? 1280) / 1280;
    const points: string[] = [];
    this.add.rectangle(640, 360, 1280, 720, 0x000000, 0.15).setInteractive({ cursor: 'crosshair' }).setDepth(60).on('pointerdown', (p: Phaser.Input.Pointer) => {
      points.push(`[${Math.round(p.x * k)}, ${Math.round(p.y * k)}]`);
      this.add.circle(p.x, p.y, 4, 0xffffff).setStrokeStyle(2, 0xe24b4a).setDepth(61);
      navigator.clipboard?.writeText(points.join(', ')).catch(() => {});
      show(p);
    });
    const text = addText(this, 640, TOP + 20, '', 16).setOrigin(0.5, 0).setAlign('center').setBackgroundColor('#14121cf2').setPadding(12, 6, 12, 6).setDepth(62);
    const show = (p: { x: number; y: number }) => text.setText(`x ${Math.round(p.x * k)}   y ${Math.round(p.y * k)}   ${points.length ? `${points.length} points copied` : 'click to add points'}\n${points.slice(-6).join(', ')}`);
    show({ x: 0, y: 0 });
    this.input.on('pointermove', show);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.input.off('pointermove', show));
    createButton(this, 1204, TOP + 18, 'Stop', () => this.refresh(), 144, 28, { fontSize: 14, accent: 0xe24b4a }).setDepth(63);
  }

  private drawTools() {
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
    if (MAPS[this.district.id]) tools.push(['Find positions', () => this.startPositionTool()]);
    tools.forEach(([name, run], i) => createButton(this, 1204, TOP + 50 + i * 32, name, run, 144, 28, { fontSize: 14, accent: ORANGE }).setDepth(20));
  }

  // --------------------------------------------------------------- actions

  private fight(t: Territory, raid: boolean) {
    // only stop at the crew screen when there is a real choice to make
    if (campaign.mustPickCrew) this.scene.start('Crew', { territory: t.id, raid });
    else this.scene.start('Battle', { mode: 'ai', territory: t.id, raid });
  }

  private showAway() {
    const { coins, minutes, capped, full } = campaign.away!;
    campaign.away = null;
    const h = Math.floor(minutes / 60);
    const m = Math.floor(minutes % 60);
    const time = `${h ? `${h} h ` : ''}${m} min`;
    this.popup(
      'While you were away',
      `Your territories earned ${money(coins)} coins in ${time}.${full ? `\nYour storage is full at ${money(campaign.storageCap)}. Spend some, or upgrade it.` : capped ? `\nIncome stops after ${ECONOMY.offlineCapHours} hours, so come back sooner.` : ''}`,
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
