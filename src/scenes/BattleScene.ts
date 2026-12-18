import Phaser from 'phaser';
import { COLORS, FONT } from '../config';
import { BATTLE, UnitDef, unitById } from '../data';
import { EnemySpawner } from '../ai/EnemySpawner';
import { Unit, Side } from '../units/Unit';
import { createButton } from '../ui/Button';
import { UnitCard } from '../ui/UnitCard';
import { BattleResult, showResultPanel } from '../ui/ResultPanel';
import { formatTime } from '../ui/format';

// The simulation runs in fixed steps of 1/30 s no matter how fast the screen
// refreshes, so a battle plays out the same on a 60 Hz laptop and a 144 Hz
// monitor, and fast units can never skip over an enemy between two frames.
const STEP = 1 / 30;
// How far "behind" a unit an enemy can still be targeted (units overlap a bit).
const BEHIND_MARGIN = 16;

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

export class BattleScene extends Phaser.Scene {
  /** 1 = normal. Only the automated tests change this. */
  simSpeed = 1;

  private deck: UnitDef[] = [];
  private cards: UnitCard[] = [];
  private cooldowns: number[] = [];
  private selected = 0;

  private units: Unit[] = [];
  private playerBase!: Base;
  private enemyBase!: Base;
  private spawner!: EnemySpawner;

  private coins = 0;
  private elapsed = 0;
  private acc = 0;
  private running = true;
  private stats = { deployed: 0, kills: 0, lost: 0 };

  private coinText!: Phaser.GameObjects.Text;
  private timerText!: Phaser.GameObjects.Text;
  private hintText!: Phaser.GameObjects.Text;
  private hintTimer?: Phaser.Time.TimerEvent;

  // field layout, filled in create()
  private fieldTop = 90;
  private laneHeight = 0;
  private laneGap = 12;
  private laneLeft = 0;
  private laneRight = 0;

  constructor() {
    super('Battle');
  }

  create() {
    // scene.restart() runs create() again but keeps the object, so reset everything here
    this.units = [];
    this.cards = [];
    this.coins = BATTLE.startCoins;
    this.elapsed = 0;
    this.acc = 0;
    this.running = true;
    this.selected = 0;
    this.stats = { deployed: 0, kills: 0, lost: 0 };
    this.deck = BATTLE.deck.map(unitById);
    this.cooldowns = this.deck.map(() => 0);

    const { width, height } = this.scale;
    const fieldBottom = height - 150;
    const baseWidth = 110;
    this.laneGap = 12;
    this.laneHeight = (fieldBottom - this.fieldTop - this.laneGap * (BATTLE.lanes - 1)) / BATTLE.lanes;
    this.laneLeft = 24 + baseWidth + 10;
    this.laneRight = width - 24 - baseWidth - 10;

    this.buildHud(width);
    this.buildLanes();
    this.playerBase = this.buildBase('player', 24 + baseWidth / 2, baseWidth, fieldBottom, this.laneLeft);
    this.enemyBase = this.buildBase('enemy', width - 24 - baseWidth / 2, baseWidth, fieldBottom, this.laneRight);
    this.buildDeployBar(width, height);

    this.spawner = new EnemySpawner(this.deck, BATTLE.enemy, BATTLE.lanes, (def, lane) =>
      this.spawnUnit(def, 'enemy', lane),
    );

    // keys 1-3 pick a card
    const kb = this.input.keyboard;
    if (kb) {
      ['ONE', 'TWO', 'THREE'].forEach((name, i) => {
        kb.on(`keydown-${name}`, () => this.selectCard(i));
      });
      this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => kb.removeAllListeners());
    }

    this.selectCard(0);
    this.refreshHud();
  }

  // ---------------------------------------------------------------- layout

  private buildHud(width: number) {
    this.add.rectangle(width / 2, 40, width - 24, 64, COLORS.panel);
    this.coinText = this.add.text(32, 24, '', { fontFamily: FONT, fontSize: '26px', color: COLORS.gold });
    this.add.text(250, 31, `+${BATTLE.coinsPerSecond} per second`, {
      fontFamily: FONT,
      fontSize: '16px',
      color: COLORS.textMuted,
    });
    this.timerText = this.add
      .text(width / 2, 40, '', { fontFamily: FONT, fontSize: '30px', color: COLORS.text })
      .setOrigin(0.5);
  }

  private laneY(lane: number): number {
    return this.fieldTop + lane * (this.laneHeight + this.laneGap) + this.laneHeight / 2;
  }

  private buildLanes() {
    const cx = (this.laneLeft + this.laneRight) / 2;
    const w = this.laneRight - this.laneLeft;
    for (let i = 0; i < BATTLE.lanes; i++) {
      const y = this.laneY(i);
      const lane = this.add.rectangle(cx, y, w, this.laneHeight, COLORS.lane).setInteractive({ useHandCursor: true });
      lane.on('pointerdown', () => this.deploy(this.deck[this.selected].id, i));
      lane.on('pointerover', () => lane.setFillStyle(COLORS.laneHover));
      lane.on('pointerout', () => lane.setFillStyle(COLORS.lane));
      for (let x = this.laneLeft + 10; x < this.laneRight - 20; x += 40) {
        this.add.rectangle(x + 10, y, 20, 2, COLORS.laneLine, 0.5);
      }
    }
  }

  private buildBase(side: Side, cx: number, w: number, fieldBottom: number, front: number): Base {
    const h = fieldBottom - this.fieldTop;
    const cy = this.fieldTop + h / 2;
    const body = this.add.rectangle(cx, cy, w, h, side === 'player' ? COLORS.player : COLORS.enemy);
    this.add
      .text(cx, cy, side === 'player' ? 'Safehouse' : 'Hideout', {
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
      .text(cx, barY + 22, String(BATTLE.baseHp), { fontFamily: FONT, fontSize: '16px', color: COLORS.text })
      .setOrigin(0.5);

    return { side, hp: BATTLE.baseHp, maxHp: BATTLE.baseHp, front, body, barFill, barW, hpText };
  }

  private buildDeployBar(width: number, height: number) {
    const barY = height - 70;
    this.add.rectangle(width / 2, barY, width - 24, 120, COLORS.panel);

    const gap = 16;
    const startX = 24 + 12 + UnitCard.W / 2;
    this.deck.forEach((def, i) => {
      const card = new UnitCard(this, startX + i * (UnitCard.W + gap), barY, def, i + 1, () => this.selectCard(i));
      this.cards.push(card);
    });

    this.hintText = this.add
      .text(820, barY, '', { fontFamily: FONT, fontSize: '19px', color: COLORS.textMuted, align: 'center' })
      .setOrigin(0.5);
    this.setDefaultHint();

    createButton(this, width - 140, barY, 'Back to menu', () => this.scene.start('Menu'), 220, 48);
  }

  // ------------------------------------------------------------ interaction

  private setDefaultHint() {
    this.hintText.setColor(COLORS.textMuted);
    this.hintText.setText('Pick a card (keys 1 to 3),\nthen click a lane to deploy');
  }

  private notice(message: string) {
    this.hintText.setColor('#f09595');
    this.hintText.setText(message);
    this.hintTimer?.remove(false);
    this.hintTimer = this.time.delayedCall(1000, () => this.setDefaultHint());
  }

  private selectCard(index: number) {
    if (index < 0 || index >= this.cards.length) return;
    this.selected = index;
    this.cards.forEach((c, i) => c.setSelected(i === index));
  }

  /** Player deploys a unit. Returns false (and says why) if it isn't allowed. */
  deploy(unitId: string, lane: number): boolean {
    if (!this.running) return false;
    const index = this.deck.findIndex((d) => d.id === unitId);
    if (index < 0 || lane < 0 || lane >= BATTLE.lanes) return false;
    const def = this.deck[index];

    if (this.cooldowns[index] > 0) {
      this.notice(`${def.name} is recharging`);
      return false;
    }
    if (this.coins < def.cost) {
      this.notice(`Need ${def.cost} coins`);
      return false;
    }
    this.coins -= def.cost;
    this.cooldowns[index] = def.cooldown;
    this.stats.deployed++;
    this.spawnUnit(def, 'player', lane);
    return true;
  }

  private spawnUnit(def: UnitDef, side: Side, lane: number) {
    const jitter = Math.random() * 8;
    const x = side === 'player' ? this.laneLeft + 14 + jitter : this.laneRight - 14 - jitter;
    // spawn on the middle line of the lane the player picked (tiny jitter so same-moment units aren't pixel-identical)
    const y = this.laneY(lane) + (Math.random() * 2 - 1) * 6;
    this.units.push(new Unit(this, def, side, lane, x, y));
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
    this.coins = Math.min(BATTLE.coinCap, this.coins + BATTLE.coinsPerSecond * dt);
    this.cooldowns = this.cooldowns.map((c) => Math.max(0, c - dt));

    this.spawner.update(dt);

    for (const unit of this.units) {
      if (!unit.dead) this.updateUnit(unit, dt);
    }
    this.units = this.units.filter((u) => !u.dead);
    this.separateUnits(dt);

    this.checkEnd();
  }

  private updateUnit(unit: Unit, dt: number) {
    unit.cooldown = Math.max(0, unit.cooldown - dt);

    // 1. an enemy unit in range on this lane: stop and fight it
    const target = this.findTarget(unit);
    if (target) {
      if (unit.cooldown <= 0) {
        this.attackUnit(unit, target);
        unit.cooldown = unit.def.attackEvery;
      }
      return;
    }

    // 2. the enemy base in range: hit it
    const base = unit.side === 'player' ? this.enemyBase : this.playerBase;
    const distToBase = unit.side === 'player' ? base.front - unit.x : unit.x - base.front;
    if (distToBase <= unit.def.range) {
      if (unit.cooldown <= 0) {
        this.attackBase(unit, base);
        unit.cooldown = unit.def.attackEvery;
      }
      return;
    }

    // 3. nothing in reach: keep walking, unless a friend is right in front.
    // Then wait a moment: the spacing pass slides one of us aside, and if the
    // lane is full we simply queue up behind them.
    if (this.blockedByFriend(unit)) return;
    unit.x += unit.dir * unit.def.speed * dt;
    unit.syncView();
  }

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

  /** Nearest living enemy on the same lane that is within this unit's range. */
  private findTarget(unit: Unit): Unit | undefined {
    let best: Unit | undefined;
    let bestDist = Infinity;
    for (const other of this.units) {
      if (other.dead || other.side === unit.side || other.lane !== unit.lane) continue;
      const dist = (other.x - unit.x) * unit.dir; // positive = in front of this unit
      if (dist < -BEHIND_MARGIN || dist > unit.def.range) continue;
      if (dist < bestDist) {
        bestDist = dist;
        best = other;
      }
    }
    return best;
  }

  private attackUnit(attacker: Unit, target: Unit) {
    if (attacker.def.range > 60) this.tracer(attacker.x, attacker.viewY, target.x, target.viewY);
    this.hitEffect(target.x, target.viewY, attacker.def.damage, attacker.def.range <= 60, attacker.dir);
    const killed = target.takeDamage(this, attacker.def.damage);
    if (killed) {
      if (target.side === 'enemy') this.stats.kills++;
      else this.stats.lost++;
    }
  }

  private attackBase(attacker: Unit, base: Base) {
    if (attacker.def.range > 60) this.tracer(attacker.x, attacker.viewY, base.front, attacker.viewY);
    this.hitEffect(base.front - attacker.dir * 6, attacker.viewY, attacker.def.damage, attacker.def.range <= 60, attacker.dir);
    base.hp = Math.max(0, base.hp - attacker.def.damage);
    base.barFill.setSize(base.barW * (base.hp / base.maxHp), 12);
    base.hpText.setText(String(Math.ceil(base.hp)));
    this.tweens.add({ targets: base.body, alpha: { from: 0.6, to: 1 }, duration: 120 });
  }

  /** Floating damage number, plus a quick white slash for melee hits. */
  private hitEffect(x: number, y: number, damage: number, melee: boolean, dir: number) {
    if (melee) {
      const slash = this.add
        .rectangle(x - dir * 8, y - 4, 26, 4, 0xffffff)
        .setRotation(dir > 0 ? 0.7 : -0.7)
        .setDepth(950);
      this.tweens.add({ targets: slash, alpha: 0, scaleX: 1.4, duration: 130, onComplete: () => slash.destroy() });
    }
    const text = this.add
      .text(x + (Math.random() * 14 - 7), y - 28, String(Math.round(damage)), {
        fontFamily: FONT,
        fontSize: '16px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#000000',
        strokeThickness: 3,
      })
      .setOrigin(0.5)
      .setDepth(1000);
    this.tweens.add({ targets: text, y: text.y - 26, alpha: 0, duration: 600, onComplete: () => text.destroy() });
  }

  /** A short gold line from shooter to target so ranged hits are visible. */
  private tracer(x1: number, y1: number, x2: number, y2: number) {
    const len = Phaser.Math.Distance.Between(x1, y1, x2, y2);
    const angle = Phaser.Math.Angle.Between(x1, y1, x2, y2);
    const line = this.add.rectangle((x1 + x2) / 2, (y1 + y2) / 2, len, 2, 0xfac775).setRotation(angle).setDepth(900);
    this.tweens.add({ targets: line, alpha: 0, duration: 90, onComplete: () => line.destroy() });
  }

  // ----------------------------------------------------------------- end

  private checkEnd() {
    const playerDown = this.playerBase.hp <= 0;
    const enemyDown = this.enemyBase.hp <= 0;
    if (playerDown && enemyDown) return this.endBattle('draw', 'Both bases fell together');
    if (enemyDown) return this.endBattle('victory', 'You destroyed the enemy hideout');
    if (playerDown) return this.endBattle('defeat', 'Your safehouse was destroyed');

    if (this.elapsed >= BATTLE.timeLimitSeconds) {
      const mine = this.playerBase.hp / this.playerBase.maxHp;
      const theirs = this.enemyBase.hp / this.enemyBase.maxHp;
      if (mine > theirs) return this.endBattle('victory', "Time's up, your base is in better shape");
      if (mine < theirs) return this.endBattle('defeat', "Time's up, the enemy base is in better shape");
      return this.endBattle('draw', "Time's up, bases are level");
    }
  }

  private endBattle(result: BattleResult, reason: string) {
    this.running = false;
    this.refreshHud();
    showResultPanel(
      this,
      result,
      reason,
      { time: this.elapsed, ...this.stats },
      () => this.scene.restart(),
      () => this.scene.start('Menu'),
    );
  }

  // ----------------------------------------------------------------- HUD

  private refreshHud() {
    const whole = Math.floor(this.coins);
    const full = this.coins >= BATTLE.coinCap;
    this.coinText.setText(`Coins ${whole}${full ? ' (full)' : ''}`);
    this.coinText.setColor(full ? '#f09595' : COLORS.gold);

    const left = BATTLE.timeLimitSeconds - this.elapsed;
    this.timerText.setText(formatTime(left));
    this.timerText.setColor(left <= 30 ? '#f09595' : COLORS.text);

    this.cards.forEach((card, i) => card.refresh(this.coins, this.cooldowns[i]));
  }
}
