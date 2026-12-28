import Phaser from 'phaser';
import { COLORS, FONT } from '../config';
import { BATTLE, BossDef, DIFFICULTY, DifficultyDef, DifficultyId, ECONOMY, HERO, HeroDef, Territory, UnitDef, atLevel, bossById, districtOf, gangOf, incomeOf, territoryById, unitById } from '../data';
import { campaign } from '../campaign/Campaign';
import { EnemyAI } from '../ai/EnemyAI';
import { BossFight } from '../ai/BossFight';
import { Unit, Side } from '../units/Unit';
import { createButton } from '../ui/Button';
import { UnitCard } from '../ui/UnitCard';
import { TuningPanel } from '../ui/TuningPanel';
import { BattleResult, showResultPanel } from '../ui/ResultPanel';
import { formatTime } from '../ui/format';

// The simulation runs in fixed steps of 1/30 s no matter how fast the screen
// refreshes, so a battle plays out the same on a 60 Hz laptop and a 144 Hz
// monitor, and fast units can never skip over an enemy between two frames.
const STEP = 1 / 30;
// How far "behind" a unit an enemy can still be targeted (units overlap a bit).
const BEHIND_MARGIN = 16;
// Fire patches hurt everything inside them every half second.
const FIRE_TICK = 0.5;

// What kind of hit it was. Decides the effect drawn and any damage modifier.
type DamageKind = 'melee' | 'ranged' | 'splash' | 'fire' | 'ram' | 'van';

interface Base {
  side: Side;
  hp: number;
  maxHp: number;
  front: number; // x where units stand to attack this base
  body: Phaser.GameObjects.Rectangle;
  barFill: Phaser.GameObjects.Rectangle;
  barW: number;
  hpText: Phaser.GameObjects.Text;
}

interface FireZone {
  side: Side; // who threw it; it only hurts the other side
  lane: number;
  x: number;
  radius: number;
  left: number;
  tick: number;
  dps: number;
  def: UnitDef; // the thrower's stats, for counter bonuses
  view: Phaser.GameObjects.Ellipse;
}

interface Van {
  lane: number;
  dir: number;
  warnLeft: number;
  driving: boolean;
  x: number;
  hit: Set<Unit>;
  warn: Phaser.GameObjects.GameObject[];
  view?: Phaser.GameObjects.Container;
}

/** What the menu passes in: who you fight. */
export interface BattleSetup {
  mode?: 'ai' | 'self';
  difficulty?: DifficultyId;
  boss?: string;
  territory?: string; // set when the battle is for a place on the city map
  raid?: boolean;     // you are defending that territory, not attacking it
}

type Action = { unit: Unit } | { base: Base } | { wait: true };

export class BattleScene extends Phaser.Scene {
  /** 1 = normal. Only the automated tests change this. */
  simSpeed = 1;

  private deck: UnitDef[] = [];
  private cards: UnitCard[] = [];
  private heroCard!: UnitCard;
  private cooldowns: number[] = [];
  private selected = 0; // index into the deck; deck.length means "the hero"

  private units: Unit[] = [];
  private fireZones: FireZone[] = [];
  private van: Van | null = null;
  private playerBase!: Base;
  private enemyBase!: Base;
  private ai!: EnemyAI;
  private setup: BattleSetup = {};
  private territory: Territory | null = null; // null in quick battles
  private raid = false;
  private hero: HeroDef = HERO;
  private coinRate = 0;
  private backup = 0;       // units per surprise attack (city map only)
  private backupCalls = 0;  // how often the hideout has called for help: at 60% and at 25% HP
  private nextAssault = 0;
  private assault: { lane: number; left: number; view: Phaser.GameObjects.Rectangle } | null = null;
  private enemyDeck: UnitDef[] = [];
  private enemyCfg!: DifficultyDef;
  private boss: BossFight | null = null;
  private banner?: Phaser.GameObjects.Text;
  private bossBar?: { fill: Phaser.GameObjects.Rectangle; w: number; title: Phaser.GameObjects.Text; status: Phaser.GameObjects.Text };
  private tuning?: TuningPanel;

  private attackerCount = new Map<Unit, number>(); // how many melee units are fighting each unit right now
  private heroUnit: Unit | null = null;
  private heroDownLeft = 0;
  private rallyCd = 0;

  private coins = 0;
  private enemyCoins = 0; // only used in the 'play both sides' debug mode
  private enemyCooldowns: number[] = [];
  private mode: 'ai' | 'self' = 'ai';
  private side: Side = 'player'; // which side the mouse and keys control right now
  private sideButtonText?: Phaser.GameObjects.Text;
  private numberPool: Phaser.GameObjects.Text[] = []; // reused floating damage numbers
  private heat = 0;
  private elapsed = 0;
  private acc = 0;
  private running = true;
  private stats = { deployed: 0, kills: 0, lost: 0 };

  private coinText!: Phaser.GameObjects.Text;
  private timerText!: Phaser.GameObjects.Text;
  private hintText!: Phaser.GameObjects.Text;
  private heatFill!: Phaser.GameObjects.Rectangle;
  private hintTimer?: Phaser.Time.TimerEvent;

  // field layout, filled in create()
  private fieldTop = 90;
  private laneHeight = 0;
  private laneGap = 12;
  private laneLeft = 0;
  private laneRight = 0;
  private readonly heatBarW = 140;

  constructor() {
    super('Battle');
  }

  create(data?: BattleSetup) {
    this.setup = { mode: data?.mode, difficulty: data?.difficulty, boss: data?.boss, territory: data?.territory, raid: data?.raid };
    // A battle from the city map uses the player's crew, levels and safehouse, and
    // the gang listed for that territory. A quick battle is always level 1 with every unit.
    const t = data?.territory ? territoryById(data.territory) : null;
    const district = t ? districtOf(t) : null;
    this.territory = t;
    this.raid = !!t && !!data?.raid;
    // raiders come from the district he is fighting in now, so an old place is still a real fight
    const enemyLevel = this.raid ? Math.max(t!.level, campaign.districtsReached) : t?.level ?? 1;
    const bossId = t ? (t.isBoss && !this.raid ? district!.boss : undefined) : data?.boss;
    const bossDef = bossId ? atLevel(bossById(bossId), enemyLevel) : null;
    // a boss brings his own gang: it plays on his difficulty but earns his own (lower) income
    this.enemyCfg = bossDef
      ? { ...DIFFICULTY[bossDef.escort.difficulty], coinsPerSecond: t?.income ?? bossDef.escort.income }
      : t
        ? gangOf(t)
        : DIFFICULTY[data?.difficulty ?? 'normal'];
    if (this.raid) this.enemyCfg = { ...gangOf(t!), startCoins: ECONOMY.raid.startCoins, coinsPerSecond: t!.income * ECONOMY.raid.incomeFactor };
    this.backup = bossDef ? 0 : t?.backup ?? 0;
    this.backupCalls = 0;
    this.nextAssault = this.raid ? 35 : 55;
    this.assault = null;
    const enemyDeck = (t?.enemies ?? BATTLE.deck).map((id) => atLevel(unitById(id), enemyLevel));
    this.enemyDeck = enemyDeck;
    this.hero = t ? campaign.battleHero : HERO;
    this.coinRate = t ? campaign.battleCoinRate : BATTLE.coinsPerSecond;
    this.fieldTop = bossDef ? 128 : 90; // make room for the boss bar
    this.mode = data?.mode === 'self' ? 'self' : 'ai';
    this.side = 'player';
    this.numberPool = [];
    // scene.restart() runs create() again but keeps the object, so reset everything here
    this.units = [];
    this.cards = [];
    this.fireZones = [];
    this.van = null;
    this.heroUnit = null;
    this.heroDownLeft = 0;
    this.rallyCd = 0;
    // debug mode: both sides start full so counters can be tried straight away
    this.coins = this.mode === 'self' ? BATTLE.coinCap : BATTLE.startCoins + (t ? campaign.perk('startCoins') : 0);
    this.enemyCoins = this.coins;
    this.heat = 0;
    this.elapsed = 0;
    this.acc = 0;
    this.running = true;
    this.selected = 0;
    this.stats = { deployed: 0, kills: 0, lost: 0 };
    this.deck = t ? campaign.battleDeck : BATTLE.deck.map(unitById);
    this.cooldowns = this.deck.map(() => 0);
    this.enemyCooldowns = this.deck.map(() => 0);

    const { width, height } = this.scale;
    const fieldBottom = height - 150;
    const baseWidth = 110;
    this.laneGap = 12;
    this.laneHeight = (fieldBottom - this.fieldTop - this.laneGap * (BATTLE.lanes - 1)) / BATTLE.lanes;
    this.laneLeft = 24 + baseWidth + 10;
    this.laneRight = width - 24 - baseWidth - 10;

    this.buildHud(width);
    this.buildLanes();
    this.playerBase = this.buildBase('player', 24 + baseWidth / 2, baseWidth, fieldBottom, this.laneLeft, this.raid ? ECONOMY.raid.baseHp : t ? campaign.battleBaseHp : BATTLE.baseHp);
    this.enemyBase = this.buildBase('enemy', width - 24 - baseWidth / 2, baseWidth, fieldBottom, this.laneRight, t?.hideoutHp ?? BATTLE.baseHp);
    this.buildDeployBar(width, height);

    this.ai = new EnemyAI(
      'enemy',
      enemyDeck,
      this.enemyCfg,
      BATTLE.lanes,
      { units: () => this.units, left: this.laneLeft, right: this.laneRight },
      (def, lane) => this.spawnUnit(def, 'enemy', lane),
    );
    this.bossBar = undefined;
    this.boss = bossDef ? this.createBoss(bossDef, width) : null;

    // keys 1-8 pick a unit card, 9 the hero, F2 the tuning panel
    const kb = this.input.keyboard;
    if (kb) {
      ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT'].forEach((name, i) => {
        kb.on(`keydown-${name}`, () => i < this.deck.length && this.selectCard(i));
      });
      kb.on('keydown-NINE', () => this.onHeroCard());
      kb.on('keydown-F2', () => this.tuning?.toggle());
      if (this.mode === 'self') kb.on('keydown-TAB', (e: KeyboardEvent) => { e.preventDefault(); this.toggleSide(); });
    }
    const wasVisible = this.tuning?.visible ?? false;
    this.tuning?.destroy();
    this.tuning = new TuningPanel(this.enemyCfg);
    if (wasVisible) this.tuning.toggle();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      kb?.removeAllListeners();
      this.tuning?.destroy();
      this.tuning = undefined;
    });

    this.selectCard(0);
    this.refreshHud();
    if (this.raid) this.announce(`Hold ${t!.name} for ${ECONOMY.raid.seconds} seconds!`);
  }

  // ------------------------------------------------------------------ boss

  private createBoss(def: BossDef, width: number): BossFight {
    // bar between the HUD and the field: name, health, next ability
    const y = 100;
    const w = 440;
    this.add.rectangle(width / 2, y, width - 24, 44, COLORS.panel);
    const title = this.add.text(32, y, '', { fontFamily: FONT, fontSize: '18px', color: COLORS.gold }).setOrigin(0, 0.5);
    this.add.rectangle(width / 2 + 60, y, w, 18, 0x000000, 0.6);
    const fill = this.add.rectangle(width / 2 + 60 - w / 2, y, w, 18, 0xe24b4a).setOrigin(0, 0.5);
    const status = this.add.text(width - 32, y, '', { fontFamily: FONT, fontSize: '18px', color: COLORS.text }).setOrigin(1, 0.5);
    this.bossBar = { fill, w, title, status };

    return new BossFight(def, {
      scene: this,
      lanes: BATTLE.lanes,
      laneLeft: this.laneLeft,
      laneRight: this.laneRight,
      laneHeight: this.laneHeight,
      laneY: (lane) => this.laneY(lane),
      units: () => this.units,
      spawn: (d, lane, x) => {
        const u = this.spawnUnit(d, 'enemy', lane);
        if (x !== undefined) {
          u.x = x;
          u.syncView();
        }
        return u;
      },
      hurt: (target, amount, kind, dir) => this.dealDamage(target, amount, kind, dir),
      stun: (target, seconds) => {
        target.stunUntil = this.elapsed + seconds;
        target.engaged = null;
      },
      tracer: (x1, y1, x2, y2, color) => this.tracer(x1, y1, x2, y2, color),
      explode: (x, y2, r) => this.explode(x, y2, r),
      announce: (text, color) => this.announce(text, color),
    });
  }

  /** Big message over the field. */
  private announce(message: string, color = '#ffffff') {
    if (this.banner?.active) this.banner.destroy(); // one message at a time
    const t = this.add
      .text((this.laneLeft + this.laneRight) / 2, this.fieldTop + 40, message, {
        fontFamily: FONT, fontSize: '30px', fontStyle: 'bold', color, stroke: '#000000', strokeThickness: 6,
      })
      .setOrigin(0.5)
      .setDepth(1600);
    this.banner = t;
    this.tweens.add({ targets: t, alpha: 0, delay: 2000, duration: 500, onComplete: () => t.destroy() });
  }

  // ---------------------------------------------------------------- layout

  private buildHud(width: number) {
    this.add.rectangle(width / 2, 40, width - 24, 64, COLORS.panel);
    this.coinText = this.add.text(32, 24, '', { fontFamily: FONT, fontSize: '26px', color: COLORS.gold });
    if (this.mode === 'self') {
      // debug mode: one button switches which side you are controlling (also the Tab key)
      const b = createButton(this, 310, 40, 'Side: YOU', () => this.toggleSide(), 130, 40);
      this.sideButtonText = b.list[1] as Phaser.GameObjects.Text;
      this.sideButtonText.setFontSize(18);
    } else {
      this.add.text(250, 31, `+${+this.coinRate.toFixed(1)} per second`, {
        fontFamily: FONT,
        fontSize: '16px',
        color: COLORS.textMuted,
      });
    }

    // heat meter: fills as both sides fight; at 100% a police van drives down a lane
    this.add.text(380, 31, 'HEAT', { fontFamily: FONT, fontSize: '16px', color: COLORS.textMuted });
    this.add.rectangle(440 + this.heatBarW / 2, 40, this.heatBarW, 14, 0x000000, 0.6);
    this.heatFill = this.add.rectangle(440, 40, 0, 14, 0x3b8bd4).setOrigin(0, 0.5);

    if (this.mode === 'ai') {
      const who = this.territory ? this.territory.name : this.setup.boss ? 'Boss fight' : this.enemyCfg.name;
      this.add.text(width / 2 + 40, 62, who, { fontFamily: FONT, fontSize: '12px', color: COLORS.textMuted }).setOrigin(0.5);
    }
    this.timerText = this.add
      .text(width / 2 + 40, 34, '', { fontFamily: FONT, fontSize: '30px', color: COLORS.text })
      .setOrigin(0.5);

    // the tuning panel edits level 1 stats, so it is only offered in quick battles
    if (!this.territory) createButton(this, 1100, 40, 'Tune', () => this.tuning?.toggle(), 80, 40);
    // leaving a map battle early changes nothing; a raid stays waiting on the map
    createButton(this, 1195, 40, this.territory ? 'Map' : 'Menu', () => this.scene.start(this.territory ? 'Map' : 'Menu', {}), 110, 40);
  }

  private laneY(lane: number): number {
    return this.fieldTop + lane * (this.laneHeight + this.laneGap) + this.laneHeight / 2;
  }

  private buildLanes() {
    const cx = (this.laneLeft + this.laneRight) / 2;
    const w = this.laneRight - this.laneLeft;
    for (let i = 0; i < BATTLE.lanes; i++) {
      const y = this.laneY(i);
      const lane = this.add.rectangle(cx, y, w, this.laneHeight, COLORS.lane).setInteractive({
        // the click area also covers the thin gap to the next lane, so no click is lost there
        hitArea: new Phaser.Geom.Rectangle(0, -this.laneGap / 2, w, this.laneHeight + this.laneGap),
        hitAreaCallback: Phaser.Geom.Rectangle.Contains,
        useHandCursor: true,
      });
      lane.on('pointerdown', () => this.onLaneClick(i));
      lane.on('pointerover', () => lane.setFillStyle(COLORS.laneHover));
      lane.on('pointerout', () => lane.setFillStyle(COLORS.lane));
      for (let x = this.laneLeft + 10; x < this.laneRight - 20; x += 40) {
        this.add.rectangle(x + 10, y, 20, 2, COLORS.laneLine, 0.5);
      }
    }
  }

  private buildBase(side: Side, cx: number, w: number, fieldBottom: number, front: number, maxHp: number): Base {
    const h = fieldBottom - this.fieldTop;
    const cy = this.fieldTop + h / 2;
    const body = this.add.rectangle(cx, cy, w, h, side === 'player' ? COLORS.player : COLORS.enemy);
    this.add
      .text(cx, cy, side === 'enemy' ? 'Hideout' : this.raid ? 'Outpost' : 'Safehouse', {
        fontFamily: FONT,
        fontSize: '18px',
        color: COLORS.text,
      })
      .setOrigin(0.5);

    const barW = w - 20;
    const barY = this.fieldTop + 20;
    this.add.rectangle(cx, barY, barW, 12, 0x000000, 0.55);
    const barFill = this.add.rectangle(cx - barW / 2, barY, barW, 12, 0xf1efe8).setOrigin(0, 0.5);
    const hpText = this.add
      .text(cx, barY + 22, String(maxHp), { fontFamily: FONT, fontSize: '16px', color: COLORS.text })
      .setOrigin(0.5);

    return { side, hp: maxHp, maxHp, front, body, barFill, barW, hpText };
  }

  private buildDeployBar(width: number, height: number) {
    const barY = height - 70;
    this.add.rectangle(width / 2, barY, width - 24, 120, COLORS.panel);

    const step = UnitCard.W + 6;
    const startX = 24 + UnitCard.W / 2 + 6;
    this.deck.forEach((def, i) => {
      const level = this.territory ? campaign.levelOf(def.id) : undefined;
      const card = new UnitCard(this, startX + i * step, barY, def, String(i + 1), () => this.selectCard(i), COLORS.player, level);
      this.cards.push(card);
    });
    // the hero is the last card
    this.heroCard = new UnitCard(
      this,
      startX + this.deck.length * step,
      barY,
      this.hero,
      '9',
      () => this.onHeroCard(),
      0xfac775,
    );

    this.hintText = this.add
      .text(880, 40, '', { fontFamily: FONT, fontSize: '14px', color: COLORS.textMuted, align: 'center' })
      .setOrigin(0.5);
    this.setDefaultHint();
  }

  // ------------------------------------------------------------ interaction

  private setDefaultHint() {
    this.hintText.setColor(COLORS.textMuted);
    this.hintText.setText(
      this.mode === 'self'
        ? 'DEBUG: you control both sides\nTab switches side · keys 1-8 units, then click a lane'
        : `${this.deck.length > 1 ? `Keys 1-${this.deck.length} units` : 'Key 1 unit'}, 9 hero\nPick a card, then click a lane`,
    );
  }

  private notice(message: string) {
    this.hintText.setColor('#f09595');
    this.hintText.setText(message);
    this.hintTimer?.remove(false);
    this.hintTimer = this.time.delayedCall(1200, () => this.setDefaultHint());
  }

  /** Debug mode only: switch between controlling your side and the enemy's. */
  private toggleSide() {
    if (this.mode !== 'self') return;
    this.side = this.side === 'player' ? 'enemy' : 'player';
    this.sideButtonText?.setText(this.side === 'player' ? 'Side: YOU' : 'Side: ENEMY');
    this.sideButtonText?.setColor(this.side === 'player' ? COLORS.text : '#f09595');
    if (this.selected === this.deck.length && this.side === 'enemy') this.selectCard(0);
  }

  private selectCard(index: number) {
    if (index < 0 || index > this.deck.length) return;
    this.selected = index;
    this.cards.forEach((c, i) => c.setSelected(i === index));
    this.heroCard?.setSelected(index === this.deck.length);
  }

  private onLaneClick(lane: number) {
    if (this.selected === this.deck.length && this.side === 'enemy') return this.notice('The hero is on your side only');
    const id = this.selected === this.deck.length ? 'hero' : this.deck[this.selected].id;
    this.deploy(id, lane);
  }

  /** Clicking the hero card: rally if he's on the field, otherwise pick him to deploy. */
  private onHeroCard() {
    if (this.side === 'enemy') return this.notice('The hero is on your side only');
    if (this.heroUnit && !this.heroUnit.dead) this.rally();
    else this.selectCard(this.deck.length);
  }

  /** Player deploys a unit. Returns false (and says why) if it isn't allowed. */
  deploy(unitId: string, lane: number, side: Side = this.side): boolean {
    if (!this.running) return false;
    if (lane < 0 || lane >= BATTLE.lanes) return false;
    if (unitId === 'hero') return side === 'player' && this.deployHero(lane);

    const index = this.deck.findIndex((d) => d.id === unitId);
    if (index < 0) return false;
    const def = this.deck[index];

    const mine = side === 'player';
    const cds = mine ? this.cooldowns : this.enemyCooldowns;
    if (cds[index] > 0) {
      this.notice(`${def.name} is recharging`);
      return false;
    }
    if ((mine ? this.coins : this.enemyCoins) < def.cost) {
      this.notice(`Need ${def.cost} coins`);
      return false;
    }
    if (mine) this.coins -= def.cost;
    else this.enemyCoins -= def.cost;
    cds[index] = def.cooldown * (this.territory && mine ? 1 - campaign.perk('recharge') : 1);
    if (mine) this.stats.deployed++;
    this.spawnUnit(def, side, lane);
    return true;
  }

  private deployHero(lane: number): boolean {
    if (this.heroUnit && !this.heroUnit.dead) {
      this.notice('Hero is already out. Click his card to rally');
      return false;
    }
    if (this.heroDownLeft > 0) {
      this.notice(`Hero is down: ${Math.ceil(this.heroDownLeft)}s`);
      return false;
    }
    this.stats.deployed++;
    this.heroUnit = this.spawnUnit(this.hero, 'player', lane);
    return true;
  }

  /** The hero's rally: every friendly unit in his lane attacks faster for a few seconds. */
  private rally(): boolean {
    const hero = this.heroUnit;
    if (!hero || hero.dead) return false;
    if (this.rallyCd > 0) {
      this.notice(`Rally ready in ${Math.ceil(this.rallyCd)}s`);
      return false;
    }
    this.rallyCd = HERO.rally.cooldown;
    for (const u of this.units) {
      if (!u.dead && u.side === 'player' && u.lane === hero.lane) u.rallyUntil = this.elapsed + HERO.rally.duration;
    }
    const label = this.add
      .text(hero.x, hero.viewY - 44, 'RALLY!', { fontFamily: FONT, fontSize: '22px', fontStyle: 'bold', color: '#fac775', stroke: '#000000', strokeThickness: 4 })
      .setOrigin(0.5)
      .setDepth(1000);
    this.tweens.add({ targets: label, y: label.y - 30, alpha: 0, duration: 900, onComplete: () => label.destroy() });
    return true;
  }

  private spawnUnit(def: UnitDef, side: Side, lane: number): Unit {
    const jitter = Math.random() * 8;
    const x = side === 'player' ? this.laneLeft + 14 + jitter : this.laneRight - 14 - jitter;
    // spawn on the middle line of the lane the player picked (tiny jitter so same-moment units aren't pixel-identical)
    const y = this.laneY(lane) + (Math.random() * 2 - 1) * 6;
    const unit = new Unit(this, def, side, lane, x, y);
    this.units.push(unit);
    return unit;
  }

  // ------------------------------------------------------------- game loop

  update(_time: number, delta: number) {
    if (!this.running) return;
    // cap a single frame at 100 ms so coming back to a hidden tab doesn't fast-forward the battle
    this.acc += (Math.min(delta, 100) / 1000) * this.simSpeed;
    while (this.acc >= STEP && this.running) {
      this.acc -= STEP;
      this.step(STEP);
    }
    this.refreshHud();
  }

  private step(dt: number) {
    this.elapsed += dt;
    this.coins = Math.min(BATTLE.coinCap, this.coins + (this.mode === 'self' ? BATTLE.coinsPerSecond : this.coinRate) * dt);
    this.cooldowns = this.cooldowns.map((c) => Math.max(0, c - dt));
    this.enemyCooldowns = this.enemyCooldowns.map((c) => Math.max(0, c - dt));
    if (this.mode === 'self') this.enemyCoins = Math.min(BATTLE.coinCap, this.enemyCoins + BATTLE.coinsPerSecond * dt);
    this.heroDownLeft = Math.max(0, this.heroDownLeft - dt);
    this.rallyCd = Math.max(0, this.rallyCd - dt);

    if (this.mode === 'ai') this.ai.update(dt);
    if (this.backup) this.updateBackup(dt);
    this.boss?.update(dt);

    // who is being fought by how many melee units (limits crowding around one target)
    this.attackerCount.clear();
    for (const u of this.units) {
      if (u.engaged && u.engaged.dead) u.engaged = null;
      if (u.engaged) this.attackerCount.set(u.engaged, (this.attackerCount.get(u.engaged) ?? 0) + 1);
    }

    for (const unit of this.units) {
      if (!unit.dead) {
        unit.setRallied(this.elapsed < unit.rallyUntil);
        this.updateUnit(unit, dt);
      }
    }
    this.updateFire(dt);
    this.updateBurning(dt);
    this.updateVan(dt);
    this.units = this.units.filter((u) => !u.dead);

    if (this.heroUnit?.dead) {
      this.heroUnit = null;
      this.heroDownLeft = HERO.downCooldown - (this.territory ? campaign.perk('heroReturn') : 0);
      this.notice(`Hero down! Back in ${this.heroDownLeft}s`);
    }

    this.separateUnits(dt);
    this.checkEnd();
  }

  /**
   * City map gangs don't only follow their coins:
   * - SURPRISE ATTACK: every minute or so a lane flashes red for 4 seconds, then
   *   a free group storms down it. The player has time to move units there.
   * - BACKUP: when the hideout drops to 60% and again to 25%, it calls a free
   *   group into the lane where it is losing, so the end of a fight stays tense.
   */
  private updateBackup(dt: number) {
    if (this.assault) {
      this.assault.left -= dt;
      if (this.assault.left > 0) return;
      this.assault.view.destroy();
      this.sendGroup(this.assault.lane);
      this.assault = null;
      return;
    }
    const share = this.enemyBase.hp / this.enemyBase.maxHp;
    if (!this.raid && share > 0 && share < [0.6, 0.25, 0][this.backupCalls]) {
      this.backupCalls++;
      this.announce('They call for backup!', '#ffb070');
      this.sendGroup(this.busiestLane());
      return;
    }
    if (this.elapsed < this.nextAssault) return;
    this.nextAssault = this.elapsed + 60;
    const lane = Math.floor(Math.random() * BATTLE.lanes);
    const view = this.add
      .rectangle((this.laneLeft + this.laneRight) / 2, this.laneY(lane), this.laneRight - this.laneLeft, this.laneHeight, 0xe24b4a, 0.3)
      .setDepth(3);
    this.tweens.add({ targets: view, alpha: 0.08, duration: 300, yoyo: true, repeat: -1 });
    this.announce(`Surprise attack: ${['top', 'middle', 'bottom'][lane]} lane!`, '#f09595');
    this.assault = { lane, left: 4, view };
  }

  /** Free enemy units for one lane, cheap ones first so a small gang stays small. */
  private sendGroup(lane: number) {
    const pool = this.enemyDeck.filter((d) => d.cost <= 140);
    for (let i = 0; i < this.backup; i++) {
      const unit = this.spawnUnit(pool[Math.floor(Math.random() * pool.length)], 'enemy', lane);
      unit.x += i * 16; // a small column, not one stack
      unit.syncView();
    }
  }

  /** The lane where the player is strongest right now. */
  private busiestLane(): number {
    const weight = Array.from({ length: BATTLE.lanes }, () => Math.random());
    for (const u of this.units) if (!u.dead && u.side === 'player') weight[u.lane] += u.hp;
    return weight.indexOf(Math.max(...weight));
  }

  private attackEvery(unit: Unit): number {
    return unit.def.attackEvery * unit.attackMult * (this.elapsed < unit.rallyUntil ? HERO.rally.attackSpeedMult : 1);
  }

  private enemyBaseOf(unit: Unit): Base {
    return unit.side === 'player' ? this.enemyBase : this.playerBase;
  }

  private distToBase(unit: Unit): number {
    const base = this.enemyBaseOf(unit);
    return unit.side === 'player' ? base.front - unit.x : unit.x - base.front;
  }

  private updateUnit(unit: Unit, dt: number) {
    unit.cooldown = Math.max(0, unit.cooldown - dt);
    if (unit.def.structure || this.elapsed < unit.stunUntil) return;

    // the getaway car just drives and rams; it never stops to fight
    if (unit.def.type === 'charge') return this.updateCharge(unit, dt);

    const action = this.pickAction(unit);
    if (action && 'wait' in action) return; // target is already swarmed: stand and wait for a turn
    if (action) {
      if (unit.cooldown <= 0) {
        this.performAttack(unit, action);
        unit.cooldown = this.attackEvery(unit);
      }
      return;
    }

    // nothing in reach: keep walking, unless a friend is right in front.
    // Then wait a moment: the spacing pass slides one of us aside, and if the
    // lane is full we simply queue up behind them.
    if (!unit.def.boss && this.blockedByFriend(unit)) return; // a boss walks through his own crowd
    unit.x += unit.dir * unit.def.speed * unit.speedMult * BATTLE.moveScale * dt;
    unit.syncView();
  }

  /**
   * Targeting rules:
   * - melee and ranged units shoot the nearest enemy in front of them in their lane;
   * - rockets prefer the enemy base (a building) when it's in range, otherwise
   *   the spot that hits the biggest group;
   * - when no unit is in reach, anyone in range of the enemy base attacks it.
   */
  private pickAction(unit: Unit): Action | null {
    const base = this.enemyBaseOf(unit);
    const baseInRange = this.distToBase(unit) <= unit.def.range;
    if (unit.def.type === 'splash' && baseInRange) return { base };

    if (unit.def.type === 'melee') {
      // melee: only a few can hit the same target; the rest wait behind
      const reach = this.enemiesInReach(unit);
      for (const c of reach) {
        const n = this.attackerCount.get(c) ?? 0;
        if (unit.engaged === c || n < BATTLE.meleeFrontage * (c.def.boss ? 2 : 1)) {
          if (unit.engaged !== c) {
            unit.engaged = c;
            this.attackerCount.set(c, n + 1);
          }
          return { unit: c };
        }
      }
      unit.engaged = null;
      if (reach.length) return { wait: true };
      if (baseInRange) return { base };
      return null;
    }

    const target = unit.def.type === 'splash' ? this.findGroupTarget(unit) : this.findTarget(unit);
    if (target) return { unit: target };
    if (baseInRange) return { base };
    return null;
  }

  /** Living enemies on this unit's lane within reach, nearest first. */
  private enemiesInReach(unit: Unit): Unit[] {
    const lo = unit.def.minRange ?? -BEHIND_MARGIN;
    const out: { u: Unit; d: number }[] = [];
    for (const other of this.units) {
      if (other.dead || other.side === unit.side || other.lane !== unit.lane) continue;
      const dist = (other.x - unit.x) * unit.dir;
      if (dist < lo || dist > unit.def.range) continue;
      out.push({ u: other, d: dist });
    }
    return out.sort((a, b) => a.d - b.d).map((o) => o.u);
  }

  /** Nearest living enemy on the same lane that is within this unit's range (and past its minimum range). */
  private findTarget(unit: Unit): Unit | undefined {
    let best: Unit | undefined;
    let bestDist = Infinity;
    const lo = unit.def.minRange ?? -BEHIND_MARGIN;
    for (const other of this.units) {
      if (other.dead || other.side === unit.side || other.lane !== unit.lane) continue;
      const dist = (other.x - unit.x) * unit.dir; // positive = in front of this unit
      if (dist < lo || dist > unit.def.range) continue;
      if (dist < bestDist) {
        bestDist = dist;
        best = other;
      }
    }
    return best;
  }

  /** For splash units: the enemy in range with the most other enemies around it. */
  private findGroupTarget(unit: Unit): Unit | undefined {
    const radius = unit.def.splashRadius ?? 60;
    const lo = unit.def.minRange ?? -BEHIND_MARGIN;
    let best: Unit | undefined;
    let bestScore = -1;
    let bestDist = Infinity;
    for (const other of this.units) {
      if (other.dead || other.side === unit.side || other.lane !== unit.lane) continue;
      const dist = (other.x - unit.x) * unit.dir;
      if (dist < lo || dist > unit.def.range) continue;
      let score = 0;
      for (const o2 of this.units) {
        if (!o2.dead && o2.side === other.side && o2.lane === other.lane && Math.abs(o2.x - other.x) <= radius) score++;
      }
      if (score > bestScore || (score === bestScore && dist < bestDist)) {
        best = other;
        bestScore = score;
        bestDist = dist;
      }
    }
    return best;
  }

  // ---------------------------------------------------------------- attacks

  private performAttack(unit: Unit, action: Exclude<Action, { wait: true }>) {
    const def = unit.def;
    const y = unit.viewY;
    switch (def.type) {
      case 'ranged': {
        if ('unit' in action) {
          this.tracer(unit.x, y, action.unit.x, action.unit.viewY, 0xfac775);
          this.dealDamage(action.unit, def.damage, 'ranged', unit.dir, def);
        } else {
          this.tracer(unit.x, y, action.base.front, y, 0xfac775);
          this.damageBase(action.base, def.damage, 'ranged', unit.dir, y);
        }
        break;
      }
      case 'splash': {
        const cx = 'unit' in action ? action.unit.x : action.base.front;
        const cy = 'unit' in action ? action.unit.viewY : y;
        this.tracer(unit.x, y, cx, cy, 0xef9f27);
        this.explode(cx, cy, def.splashRadius ?? 60);
        if ('unit' in action) {
          const lane = action.unit.lane;
          const side = action.unit.side;
          for (const other of [...this.units]) {
            if (other.dead || other.side !== side || other.lane !== lane) continue;
            if (other === action.unit) this.dealDamage(other, def.damage, 'splash', unit.dir, def);
            else if (Math.abs(other.x - cx) <= (def.splashRadius ?? 60))
              this.dealDamage(other, def.damage * (def.splashFactor ?? 0.6), 'splash', unit.dir, def);
          }
        } else {
          this.damageBase(action.base, def.damage, 'splash', unit.dir, y);
        }
        break;
      }
      case 'fire': {
        if ('unit' in action) {
          this.tracer(unit.x, y, action.unit.x, action.unit.viewY, 0xef6c1a);
          this.startFire(unit, action.unit.x, action.unit.lane);
        } else {
          // a fire patch can't burn a building, so a thrown bottle just chips it
          this.damageBase(action.base, def.damage * (def.igniteSeconds ?? 5), 'fire', unit.dir, y);
        }
        break;
      }
      default: {
        // melee
        if ('unit' in action) {
          this.dealDamage(action.unit, def.damage, 'melee', unit.dir, def);
          if (def.cleave) {
            // bosses swing wide: everyone else in reach is hit too
            for (const other of this.enemiesInReach(unit)) {
              if (other !== action.unit) this.dealDamage(other, def.damage * def.cleave, 'melee', unit.dir, def);
            }
          }
        } else this.damageBase(action.base, def.damage, 'melee', unit.dir, y);
      }
    }
  }

  /** The getaway car: drives at full speed, rams every unit it touches once, and is used up at the base. */
  private updateCharge(unit: Unit, dt: number) {
    if (this.distToBase(unit) <= unit.def.range) {
      this.damageBase(this.enemyBaseOf(unit), unit.def.damage, 'ram', unit.dir, unit.viewY);
      unit.takeDamage(this, unit.hp + 1); // the car is spent
      return;
    }
    for (const other of this.units) {
      if (other.dead || other.side === unit.side || other.lane !== unit.lane || unit.rammed.has(other)) continue;
      const ahead = (other.x - unit.x) * unit.dir;
      if (ahead < -14 || ahead > 24) continue;
      unit.rammed.add(other);
      this.dealDamage(other, unit.def.damage, 'ram', unit.dir, unit.def);
      if (unit.takeDamage(this, unit.def.ramCost ?? 75)) {
        if (unit.side === 'player') this.stats.lost++;
        else this.stats.kills++;
        return;
      }
    }
    unit.x += unit.dir * unit.def.speed * BATTLE.moveScale * dt;
    unit.syncView();
  }

  private startFire(thrower: Unit, x: number, lane: number) {
    const radius = thrower.def.splashRadius ?? 55;
    const view = this.add
      .ellipse(x, this.laneY(lane), radius * 2, Math.min(this.laneHeight * 0.7, radius * 1.4), 0xef6c1a, 0.45)
      .setDepth(5);
    this.tweens.add({ targets: view, alpha: { from: 0.55, to: 0.25 }, duration: 260, yoyo: true, repeat: -1 });
    const zone: FireZone = {
      side: thrower.side,
      lane,
      x,
      radius,
      left: thrower.def.burnSeconds ?? 3,
      tick: FIRE_TICK,
      dps: thrower.def.damage,
      def: thrower.def,
      view,
    };
    this.fireZones.push(zone);
    this.igniteInZone(zone); // whoever stands in the bottle's splash catches fire right away
  }

  /** The fire patch sets enemy units standing in it alight (the burning itself does the damage). */
  private igniteInZone(z: FireZone) {
    for (const u of this.units) {
      if (u.dead || u.side === z.side || u.lane !== z.lane) continue;
      if (Math.abs(u.x - z.x) <= z.radius) this.ignite(u, z.def.igniteSeconds ?? 5, z.def, false);
    }
  }

  /** Set a unit on fire. Does nothing if it is already burning at least as long. */
  private ignite(unit: Unit, seconds: number, source: UnitDef, spread: boolean) {
    if (unit.dead || unit.burnLeft >= seconds) return;
    const wasBurning = unit.burnLeft > 0;
    unit.burnLeft = seconds;
    unit.burnDps = source.damage;
    unit.burnSource = source;
    unit.burnFromSpread = spread;
    if (!wasBurning) unit.burnTick = FIRE_TICK;
    unit.setBurning(true);
  }

  /**
   * Burning: every half second a burning unit takes fire damage, and every
   * teammate standing close to it in the same lane catches fire for a
   * shorter time. Fire that was caught from a neighbour does not spread again,
   * so one bottle cannot burn down a whole lane.
   */
  private updateBurning(dt: number) {
    for (const u of this.units) {
      if (u.dead || u.burnLeft <= 0) continue;
      u.burnLeft -= dt;
      u.burnTick -= dt;
      if (u.burnTick <= 0) {
        u.burnTick += FIRE_TICK;
        u.flicker();
        const src = u.burnSource!;
        this.dealDamage(u, u.burnDps * FIRE_TICK, 'fire', 1, src);
        if (u.dead) continue;
        if (!u.burnFromSpread) {
          const radius = src.spreadRadius ?? 50;
          for (const other of this.units) {
            // fire only jumps between units on the SAME side as the burning one (your own units never catch your bottles' fire)
            if (other === u || other.dead || other.side !== u.side || other.lane !== u.lane || other.burnLeft > 0) continue;
            if (Math.abs(other.x - u.x) <= radius) this.ignite(other, src.spreadSeconds ?? 3, src, true);
          }
        }
      }
      if (u.burnLeft <= 0) u.setBurning(false);
    }
  }

  private updateFire(dt: number) {
    for (const z of this.fireZones) {
      z.left -= dt;
      z.tick -= dt;
      if (z.tick <= 0) {
        z.tick += FIRE_TICK;
        for (const u of [...this.units]) {
          if (u.dead || u.side === z.side || u.lane !== z.lane) continue;
          if (Math.abs(u.x - z.x) <= z.radius) this.ignite(u, z.def.igniteSeconds ?? 5, z.def, false);
        }
      }
      if (z.left <= 0) z.view.destroy();
    }
    this.fireZones = this.fireZones.filter((z) => z.left > 0);
  }

  // ----------------------------------------------------------- damage + heat

  /** All damage to units goes through here: resistances, floating numbers, heat, kill counts. */
  private dealDamage(target: Unit, amount: number, kind: DamageKind, dir: number, attacker?: UnitDef) {
    let dmg = amount;
    if (kind === 'ranged' && target.def.rangedResist !== undefined) dmg *= target.def.rangedResist;
    // counters from the design doc: strong against / weak against
    let mark = 0;
    if (attacker) {
      if (attacker.strongVs.includes(target.def.id)) { dmg *= BATTLE.counter.strong; mark = 1; }
      else if (attacker.weakVs.includes(target.def.id)) { dmg *= BATTLE.counter.weak; mark = -1; }
    }
    this.hitEffect(target.x, target.viewY, dmg, kind, dir, mark);
    this.addHeat(dmg);
    if (target.takeDamage(this, dmg)) {
      if (target.side === 'enemy') this.stats.kills++;
      else this.stats.lost++;
    }
  }

  private damageBase(base: Base, damage: number, kind: DamageKind, dir: number, y: number) {
    // the hideout is well guarded while its boss is alive, so going around him is slow
    const amount = base.side === 'enemy' && this.boss && !this.boss.defeated ? damage * BATTLE.guardedBase : damage;
    this.hitEffect(base.front - dir * 6, y, amount, kind, dir);
    this.addHeat(amount);
    base.hp = Math.max(0, base.hp - amount);
    base.barFill.setSize(base.barW * (base.hp / base.maxHp), 12);
    base.hpText.setText(String(Math.ceil(base.hp)));
    this.tweens.add({ targets: base.body, alpha: { from: 0.6, to: 1 }, duration: 120 });
  }

  private addHeat(damage: number) {
    if (this.van) return; // the raid is already on its way
    this.heat += damage * BATTLE.heat.perDamage;
    if (this.heat >= 100) {
      this.heat = 0;
      this.startVan();
    }
  }

  // ------------------------------------------------------------ police van

  private startVan() {
    const lane = Math.floor(Math.random() * BATTLE.lanes);
    const dir = Math.random() < 0.5 ? 1 : -1;
    const y = this.laneY(lane);
    const cx = (this.laneLeft + this.laneRight) / 2;
    const stripe = this.add
      .rectangle(cx, y, this.laneRight - this.laneLeft, this.laneHeight, 0xe24b4a, 0.28)
      .setDepth(800);
    this.tweens.add({ targets: stripe, alpha: { from: 0.45, to: 0.1 }, duration: 250, yoyo: true, repeat: -1 });
    const text = this.add
      .text(cx, y - this.laneHeight / 2 + 18, 'POLICE RAID!', {
        fontFamily: FONT,
        fontSize: '22px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#000000',
        strokeThickness: 4,
      })
      .setOrigin(0.5)
      .setDepth(801);
    this.van = {
      lane,
      dir,
      warnLeft: BATTLE.heat.warning,
      driving: false,
      x: dir > 0 ? this.laneLeft : this.laneRight,
      hit: new Set(),
      warn: [stripe, text],
    };
  }

  private updateVan(dt: number) {
    const van = this.van;
    if (!van) return;
    if (!van.driving) {
      van.warnLeft -= dt;
      if (van.warnLeft > 0) return;
      van.driving = true;
      van.warn.forEach((o) => o.destroy());
      van.warn = [];
      const body = this.add.rectangle(0, 0, 72, 30, 0xf1efe8).setStrokeStyle(2, 0x1d1d2b);
      const stripe = this.add.rectangle(0, 0, 72, 8, 0x3b8bd4);
      const light = this.add.rectangle(0, -18, 14, 6, 0xe24b4a);
      van.view = this.add.container(van.x, this.laneY(van.lane), [body, stripe, light]).setDepth(1500);
      return;
    }
    van.x += van.dir * BATTLE.heat.vanSpeed * dt;
    van.view?.setX(van.x);
    for (const u of [...this.units]) {
      if (u.dead || u.lane !== van.lane || van.hit.has(u)) continue;
      if (Math.abs(u.x - van.x) <= 38) {
        van.hit.add(u);
        this.dealDamage(u, BATTLE.heat.vanDamage, 'van', van.dir);
      }
    }
    const done = van.dir > 0 ? van.x > this.laneRight + 40 : van.x < this.laneLeft - 40;
    if (done) {
      van.view?.destroy();
      this.van = null;
    }
  }

  // ------------------------------------------------------------- spacing

  private blockedByFriend(unit: Unit): boolean {
    // Near the enemy, never wait in line: walk in and fight. The spacing pass
    // still spreads units across the lane so they don't stack.
    for (const e of this.units) {
      if (e.dead || e.side === unit.side || e.lane !== unit.lane) continue;
      const d = (e.x - unit.x) * unit.dir;
      if (d > -BEHIND_MARGIN && d < 230) return false;
    }
    for (const other of this.units) {
      if (other === unit || other.dead || other.side !== unit.side || other.lane !== unit.lane) continue;
      const ahead = (other.x - unit.x) * unit.dir;
      if (ahead > 0 && ahead < 28 && Math.abs(other.viewY - unit.viewY) < 30) return true;
    }
    return false;
  }

  /**
   * Keep friendly units from stacking. When two overlap, the newer one slides
   * up or down the lane to a free spot while the older one (already fighting)
   * stays put. Walking units keep moving forward meanwhile, so they pass the
   * fighter on a diagonal. Only the picture moves; combat uses x only.
   */
  private separateUnits(dt: number) {
    const W = 28; // how close in x counts as "overlapping"
    const H = 38; // how close in y counts as "overlapping"
    const slide = 90 * dt; // max sideways speed
    for (let i = 0; i < this.units.length; i++) {
      const a = this.units[i];
      if (a.dead) continue;
      const mid = this.laneY(a.lane);
      const limit = this.laneHeight / 2 - 20;
      for (let j = 0; j < i; j++) {
        const b = this.units[j]; // older unit: it keeps its place
        if (b.dead || b.side !== a.side || b.lane !== a.lane) continue;
        if (Math.abs(a.x - b.x) >= W) continue;
        const dy = a.viewY - b.viewY;
        if (Math.abs(dy) >= H) continue;
        // go to whichever side of the older unit has more room in the lane
        let dir = dy === 0 ? (b.viewY >= mid ? -1 : 1) : Math.sign(dy);
        const room = (d: number) => (d > 0 ? mid + limit - b.viewY : b.viewY - (mid - limit));
        if (room(dir) < H * 0.5 && room(-dir) > room(dir)) dir = -dir;
        const y = Phaser.Math.Clamp(a.viewY + dir * Math.min(slide, H - Math.abs(dy)), mid - limit, mid + limit);
        a.setY(y);
      }
    }
  }

  // ---------------------------------------------------------------- effects

  /** Floating damage number, plus a quick white slash for melee and ram hits. */
  private hitEffect(x: number, y: number, damage: number, kind: DamageKind, dir: number, mark = 0) {
    if (kind === 'melee' || kind === 'ram') {
      const slash = this.add
        .rectangle(x - dir * 8, y - 4, 26, 4, 0xffffff)
        .setRotation(dir > 0 ? 0.7 : -0.7)
        .setDepth(950);
      this.tweens.add({ targets: slash, alpha: 0, scaleX: 1.4, duration: 130, onComplete: () => slash.destroy() });
    }
    // a counter hit ("strong against") is drawn bigger with a "!"; a weak hit is dim
    const color =
      mark > 0 ? '#ffe066' : mark < 0 ? '#9a9890' : kind === 'fire' ? '#ffb070' : kind === 'van' ? '#8ec5ff' : kind === 'splash' ? '#ffd27a' : '#ffffff';
    const big = mark > 0 || kind === 'ram' || kind === 'van' || kind === 'splash';
    const text = this.acquireNumber();
    if (!text) return; // too many numbers on screen already: skip this one rather than stutter
    text
      .setText(String(Math.max(1, Math.round(damage))) + (mark > 0 ? '!' : ''))
      .setColor(color)
      .setFontSize(big ? 20 : 16)
      .setPosition(x + (Math.random() * 14 - 7), y - 28)
      .setAlpha(1)
      .setVisible(true);
    this.tweens.add({ targets: text, y: text.y - 26, alpha: 0, duration: 600, onComplete: () => text.setVisible(false) });
  }

  /**
   * Floating damage numbers are reused instead of created per hit: making a
   * new text object each time (30 at once when the police van drives through
   * a packed lane) caused a visible stutter. At most 36 are alive at once.
   */
  private acquireNumber(): Phaser.GameObjects.Text | null {
    for (const t of this.numberPool) if (!t.visible) return t;
    if (this.numberPool.length >= 36) return null;
    const t = this.add
      .text(0, 0, '', { fontFamily: FONT, fontSize: '16px', fontStyle: 'bold', color: '#ffffff', stroke: '#000000', strokeThickness: 3 })
      .setOrigin(0.5)
      .setDepth(1000)
      .setVisible(false);
    this.numberPool.push(t);
    return t;
  }

  private explode(x: number, y: number, radius: number) {
    const ring = this.add.circle(x, y, radius, 0xef9f27, 0.4).setDepth(940);
    this.tweens.add({ targets: ring, scale: 1.3, alpha: 0, duration: 260, onComplete: () => ring.destroy() });
  }

  /** A short line from shooter to target so ranged hits are visible. */
  private tracer(x1: number, y1: number, x2: number, y2: number, color: number) {
    const len = Phaser.Math.Distance.Between(x1, y1, x2, y2);
    const angle = Phaser.Math.Angle.Between(x1, y1, x2, y2);
    const line = this.add.rectangle((x1 + x2) / 2, (y1 + y2) / 2, len, 2, color).setRotation(angle).setDepth(900);
    this.tweens.add({ targets: line, alpha: 0, duration: 90, onComplete: () => line.destroy() });
  }

  // ----------------------------------------------------------------- end

  private get timeLimit(): number {
    return this.raid ? ECONOMY.raid.seconds : this.boss ? BATTLE.bossTimeLimitSeconds : BATTLE.timeLimitSeconds;
  }

  private checkEnd() {
    const playerDown = this.playerBase.hp <= 0;
    const enemyDown = this.enemyBase.hp <= 0;
    if (this.boss?.defeated) return this.endBattle('victory', `${this.boss.def.name} is finished`);
    if (playerDown && enemyDown) return this.endBattle('draw', 'Both bases fell together');
    if (enemyDown) return this.endBattle('victory', 'You destroyed the enemy hideout');
    if (playerDown) return this.endBattle('defeat', this.lossReason('Your safehouse was destroyed'));

    if (this.elapsed >= this.timeLimit) {
      if (this.raid) return this.endBattle('victory', `You held ${this.territory!.name}`);
      if (this.boss) return this.endBattle('defeat', this.lossReason("Time's up"));
      const mine = this.playerBase.hp / this.playerBase.maxHp;
      const theirs = this.enemyBase.hp / this.enemyBase.maxHp;
      if (mine > theirs) return this.endBattle('victory', "Time's up, your base is in better shape");
      if (mine < theirs) return this.endBattle('defeat', "Time's up, the enemy base is in better shape");
      return this.endBattle('draw', "Time's up, bases are level");
    }
  }

  /** Quick battle explains how to beat a boss. On the city map the player works it out himself. */
  private lossReason(plain: string): string {
    if (this.raid) return `${this.territory!.name} was overrun`;
    if (!this.boss) return plain;
    return this.territory ? `${this.boss.def.name} is still standing` : `${plain}. How to beat him: ${this.boss.def.tip}`;
  }

  /** A map battle: hand the result to the campaign, then show what changed. */
  private endMapBattle(result: BattleResult, reason: string) {
    const t = this.territory!;
    const won = result === 'victory';
    const out = this.raid
      ? campaign.finishRaid(won)
      : campaign.finishAttack(t.id, won, this.elapsed, this.playerBase.hp / this.playerBase.maxHp);

    const lines: string[] = [];
    if (out.captured) lines.push(`${t.name} is yours: +${incomeOf(t)} coins per minute`);
    if (out.lost) lines.push(`You lost ${t.name} and its income. You can take it back`);
    if (out.loot) lines.push(`Loot: +${out.loot} coins`);
    if (out.wasted) lines.push(`Storage full: ${out.wasted} coins did not fit`);
    if (out.perk) lines.push(`Bonus: ${out.perk.text}`);
    if (out.unlocked.length) lines.push(`New unit: ${out.unlocked.map((u) => u.name).join(' and ')}`);
    if (!won && !this.raid) lines.push('You lose nothing. Try again, or upgrade your units first');
    if (!this.raid && campaign.raid) lines.push(`${campaign.raid.name} is under attack!`);

    // a raid is decided once; an attack can be tried again unless a raid is now waiting
    const again = this.raid || campaign.raid ? undefined : () => this.scene.restart(this.setup);
    showResultPanel(this, result, reason, { time: this.elapsed, ...this.stats }, again, () => this.scene.start('Map', {}), 'City map', {
      stars: this.raid ? undefined : out.stars,
      lines,
    });
  }

  private endBattle(result: BattleResult, reason: string) {
    this.running = false;
    this.boss?.cleanUp();
    this.refreshHud();
    if (this.territory) return this.endMapBattle(result, reason);
    showResultPanel(
      this,
      result,
      reason,
      { time: this.elapsed, ...this.stats },
      () => this.scene.restart(this.setup),
      () => this.scene.start(this.mode === 'ai' ? 'Opponent' : 'Menu'),
      this.mode === 'ai' ? 'Opponents' : 'Menu',
    );
  }

  // ----------------------------------------------------------------- HUD

  private refreshHud() {
    const mine = this.side === 'player';
    const coins = mine ? this.coins : this.enemyCoins;
    const cds = mine ? this.cooldowns : this.enemyCooldowns;
    const whole = Math.floor(coins);
    const full = coins >= BATTLE.coinCap;
    this.coinText.setText(`Coins ${whole}${full ? ' (full)' : ''}`);
    this.coinText.setColor(full ? '#f09595' : mine ? COLORS.gold : '#f0997b');

    const left = this.timeLimit - this.elapsed;
    this.timerText.setText(formatTime(left));
    this.timerText.setColor(left <= 30 ? '#f09595' : COLORS.text);

    this.heatFill.setSize((this.heatBarW * Math.min(100, this.heat)) / 100, 14);
    this.heatFill.setFillStyle(this.van ? 0xe24b4a : this.heat > 75 ? 0xef9f27 : 0x3b8bd4);

    if (this.boss && this.bossBar) {
      this.bossBar.fill.setSize(this.bossBar.w * this.boss.healthLeft, 18);
      this.bossBar.title.setText(this.boss.title);
      this.bossBar.status.setText(this.boss.statusText);
    }
    if (this.tuning?.visible) this.tuning.setStatus(this.mode === 'ai' ? `${this.ai.status} · ${Math.floor(this.ai.coins)} coins` : 'off (you control both sides)');

    for (let i = 0; i < this.cards.length; i++) this.cards[i].refresh(coins, cds[i]);

    if (!mine) {
      this.heroCard.refreshHero('Hero', 'Your side only', false, 0);
    } else if (this.heroUnit && !this.heroUnit.dead) {
      const ready = this.rallyCd <= 0;
      this.heroCard.refreshHero('Rally', ready ? 'Click: rally lane' : `Ready in ${Math.ceil(this.rallyCd)}s`, ready, this.rallyCd / HERO.rally.cooldown);
    } else if (this.heroDownLeft > 0) {
      this.heroCard.refreshHero(`Down ${Math.ceil(this.heroDownLeft)}s`, 'Recovering', false, this.heroDownLeft / HERO.downCooldown);
    } else {
      this.heroCard.refreshHero('Free', `${this.territory ? `Lv ${campaign.levelOf('hero')} · ` : ''}HP ${this.hero.hp} · Hero`, true, 0);
    }
  }
}
