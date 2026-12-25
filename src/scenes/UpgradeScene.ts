import Phaser from 'phaser';
import { COLORS } from '../config';
import { BATTLE, BOSSES, ECONOMY, HERO, SafehouseUpgrade, TERRITORIES, UNITS, UnitDef, atLevel } from '../data';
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
    (Object.keys(ECONOMY.safehouse) as SafehouseUpgrade[]).forEach((kind, i) => this.safehouseCard(kind, 880, 96 + i * (CARD_H + 12)));
    addText(this, 640, 668, 'Each level adds 10% HP and damage. Upgrades count in city map battles, not in Quick battle.', 16, COLORS.textMuted).setOrigin(0.5);

    // redraw when income makes something new affordable, so the buttons are never out of date
    const affordable = () => this.prices().filter((p) => p <= campaign.cash).length;
    const before = affordable();
    const show = () => cash.setText(`Cash ${money(campaign.cash)}`);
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
    ].filter((p): p is number => p !== null);
  }

  private unitCard(def: UnitDef, x: number, y: number) {
    const open = campaign.isUnlocked(def);
    this.add.rectangle(x, y, CARD_W, CARD_H, COLORS.panel).setOrigin(0).setStrokeStyle(2, open ? COLORS.player : COLORS.lane);
    addText(this, x + 14, y + 12, def.name, 19, open ? COLORS.text : COLORS.textMuted);
    if (!open) {
      const by = BOSSES.find((b) => b.id === def.unlock)?.name ?? TERRITORIES.find((t) => t.id === def.unlock)?.name;
      addText(this, x + 14, y + 74, `Locked\nBeat ${by} to unlock`, 16, COLORS.textMuted);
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

  private safehouseCard(kind: SafehouseUpgrade, x: number, y: number) {
    const cfg = ECONOMY.safehouse[kind];
    const w = 376;
    const level = campaign.safehouseLevel(kind);
    const cost = campaign.safehouseCost(kind);
    const value = {
      hp: `Now ${BATTLE.baseHp + level * cfg.perLevel} HP`,
      coins: `Now +${+campaign.battleCoinRate.toFixed(1)} per second`,
      slot: `Now ${campaign.crewSize} cards`,
    }[kind];
    this.add.rectangle(x, y, w, CARD_H, COLORS.panel).setOrigin(0).setStrokeStyle(2, 0x8a6d3b);
    addText(this, x + 14, y + 12, `Safehouse: ${cfg.name}`, 19);
    drawLevel(this, x + 14, y + 47, level, cfg.costs.length);
    addText(this, x + 14, y + 62, `${cfg.text}\n${value}`, 15, COLORS.textMuted);
    this.buyButton(x + w / 2, y + CARD_H - 30, w - 28, cost, () => campaign.buySafehouse(kind));
  }

  private buyButton(x: number, y: number, w: number, cost: number | null, buy: () => boolean) {
    const label = cost === null ? 'Top level' : `Upgrade: ${money(cost)} coins`;
    createButton(this, x, y, label, () => {
      buy();
      this.scene.restart();
    }, w, 40, { fontSize: 17, enabled: cost !== null && cost <= campaign.cash, accent: 0xfac775 });
  }
}
