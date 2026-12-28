import Phaser from 'phaser';
import { COLORS } from '../config';
import { ECONOMY, HERO, SafehouseUpgrade, UNITS, UnitDef, atLevel, unlockText } from '../data';
import { campaign } from '../campaign/Campaign';
import { createButton } from '../ui/Button';
import { addText, drawLevel, money } from '../ui/widgets';

const CARD_W = 270;
const CARD_H = 168;

// Spend the cash pool: levels 1 to 5 for the hero and every unlocked unit
// (+10% HP and damage per level), and 3 safehouse upgrades.
export class UpgradeScene extends Phaser.Scene {
  constructor() {
    super('Upgrade');
  }

  create() {
    campaign.tick();
    this.add.rectangle(640, 44, 1232, 64, COLORS.panel);
    const cash = addText(this, 44, 44, '', 28, COLORS.gold).setOrigin(0, 0.5);
    addText(this, 640, 44, 'Upgrades', 28).setOrigin(0.5);
    createButton(this, 1150, 44, 'City map', () => this.scene.start('Map', {}), 180, 44);

    [HERO, ...UNITS].forEach((u, i) => this.unitCard(u, 24 + (i % 3) * (CARD_W + 12), 96 + Math.floor(i / 3) * (CARD_H + 12)));
    (Object.keys(ECONOMY.safehouse) as SafehouseUpgrade[]).forEach((kind, i) => this.safehouseCard(kind, i + 1));
    this.storageCard(0);
    addText(this, 640, 668, 'Each level adds 10% HP and damage. Upgrades count in city map battles, not in Quick battle.', 16, COLORS.textMuted).setOrigin(0.5);

    // redraw when income makes something new affordable, so the buttons are never out of date
    const affordable = () => this.prices().filter((p) => p <= campaign.cash).length;
    const before = affordable();
    const show = () => cash.setText(`Cash ${money(campaign.cash)} / ${money(campaign.storageCap)}`).setColor(campaign.storageFull ? '#f09595' : COLORS.gold);
    show();
    this.time.addEvent({
      delay: 1000,
      loop: true,
      callback: () => {
        campaign.tick();
        show();
        if (affordable() !== before) this.scene.restart();
      },
    });
  }

  private prices(): number[] {
    return [
      ...[HERO, ...UNITS].map((u) => campaign.levelCost(u.id)),
      ...(Object.keys(ECONOMY.safehouse) as SafehouseUpgrade[]).map((k) => campaign.safehouseCost(k)),
      campaign.storageCost(),
    ].filter((p): p is number => p !== null);
  }

  private unitCard(def: UnitDef, x: number, y: number) {
    const open = campaign.isUnlocked(def);
    this.add.rectangle(x, y, CARD_W, CARD_H, COLORS.panel).setOrigin(0).setStrokeStyle(2, open ? COLORS.player : COLORS.lane);
    addText(this, x + 14, y + 12, def.name, 19, open ? COLORS.text : COLORS.textMuted);
    if (!open) {
      addText(this, x + 14, y + 74, `Locked\n${unlockText(def)} to unlock`, 16, COLORS.textMuted, CARD_W - 28);
      return;
    }
    const level = campaign.levelOf(def.id);
    const cost = campaign.levelCost(def.id);
    addText(this, x + CARD_W - 14, y + 14, `Level ${level}`, 15, COLORS.gold).setOrigin(1, 0);
    drawLevel(this, x + 14, y + 47, level, ECONOMY.maxLevel);
    const now = atLevel(def, level);
    const next = cost === null ? null : atLevel(def, level + 1);
    addText(this, x + 14, y + 62, `HP ${now.hp}${next ? ` > ${next.hp}` : ''}\nDamage ${now.damage}${next ? ` > ${next.damage}` : ''}`, 15, COLORS.textMuted);
    this.buyButton(x + CARD_W / 2, y + CARD_H - 30, CARD_W - 28, cost, () => campaign.buyLevel(def.id));
  }

  private safehouseCard(kind: SafehouseUpgrade, i: number) {
    const cfg = ECONOMY.safehouse[kind];
    const value = {
      hp: `Now ${money(campaign.battleBaseHp)} HP`,
      coins: `Now +${+campaign.battleCoinRate.toFixed(1)} per second`,
      slot: `Now ${campaign.crewSize} cards`,
    }[kind];
    this.sideCard(i, cfg.name, `${cfg.text}\n${value}`, campaign.safehouseLevel(kind), cfg.costs.length, campaign.safehouseCost(kind), campaign.safehouseLocked(kind), () => campaign.buySafehouse(kind));
  }

  /** How much cash he can hold. Each new district allows more levels. */
  private storageCard(i: number) {
    const { capacity } = ECONOMY.storage;
    const level = campaign.storageLevel;
    const cost = campaign.storageCost();
    const next = capacity[level + 1];
    const text = `Holds ${money(capacity[level])} coins${next ? ` > ${money(next)}` : ''}\nLimit in this district: ${money(capacity[campaign.storageTop])}`;
    this.sideCard(i, 'Money storage', text, level, capacity.length - 1, cost, cost === null && next ? 'Beat the next boss for more' : null, () => campaign.buyStorage());
  }

  private sideCard(i: number, name: string, text: string, level: number, top: number, cost: number | null, locked: string | null, buy: () => boolean) {
    const [x, w, h] = [880, 376, 123];
    const y = 96 + i * (h + 12);
    this.add.rectangle(x, y, w, h, COLORS.panel).setOrigin(0).setStrokeStyle(2, 0x8a6d3b);
    addText(this, x + 14, y + 9, name, 17);
    addText(this, x + w - 14, y + 11, `${level} / ${top}`, 14, COLORS.gold).setOrigin(1, 0);
    addText(this, x + 14, y + 34, text, 14, COLORS.textMuted);
    this.buyButton(x + w / 2, y + h - 23, w - 28, cost, buy, locked);
  }

  private buyButton(x: number, y: number, w: number, cost: number | null, buy: () => boolean, locked: string | null = null) {
    // a price above the storage limit can never be saved up for: say what to do first
    const tooBig = cost !== null && cost > campaign.storageCap;
    const label = locked ?? (cost === null ? 'Top level' : tooBig ? `${money(cost)} coins: needs bigger storage` : `Upgrade: ${money(cost)} coins`);
    createButton(this, x, y, label, () => {
      buy();
      this.scene.restart();
    }, w, 36, { fontSize: 16, enabled: cost !== null && cost <= campaign.cash, accent: 0xfac775 });
  }
}
