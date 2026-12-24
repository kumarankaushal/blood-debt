import Phaser from 'phaser';
import { COLORS } from '../config';
import { BOSSES, ECONOMY, TERRITORIES, UNITS, UnitDef, atLevel, territoryById, unitById } from '../data';
import { campaign } from '../campaign/Campaign';
import { createButton } from '../ui/Button';
import { addText, drawLevel } from '../ui/widgets';

interface CrewData {
  territory?: string; // set when a battle starts from here
  raid?: boolean;
}

const W = 296;
const H = 200;

// Choose which unit cards to bring. Opened from the map, or automatically
// before a battle once more units are unlocked than there are card slots.
export class CrewScene extends Phaser.Scene {
  private crewFull = () => {};

  constructor() {
    super('Crew');
  }

  create(data?: CrewData) {
    const target = data?.territory ? territoryById(data.territory) : null;
    const picked = campaign.crew;
    const size = campaign.crewSize;
    const enemies = target?.enemies ?? [];

    addText(this, 640, 44, target ? `${data!.raid ? 'Defend' : 'Attack'} ${target.name}` : 'Your crew', 30).setOrigin(0.5);
    addText(this, 640, 82, target ? `They use: ${enemies.map((id) => unitById(id).short).join(', ')}` : 'The hero always comes along for free', 17, target ? '#f09595' : COLORS.textMuted).setOrigin(0.5);
    addText(this, 640, 114, campaign.mustPickCrew
      ? `Crew ${picked.length} of ${size}. Click a card to add or remove it.`
      : `You can bring ${size} cards. Everything you have unlocked comes along.`, 18, COLORS.gold).setOrigin(0.5);

    UNITS.forEach((u, i) => this.card(u, 30 + (i % 4) * (W + 12), 142 + Math.floor(i / 4) * (H + 12), picked, enemies, data ?? {}));

    const note = addText(this, 640, 578, '', 16, '#f09595').setOrigin(0.5);
    this.crewFull = () => note.setText(`Your crew is full. Remove a card first, or buy "${ECONOMY.safehouse.slot.name}" in Upgrades.`);

    createButton(this, target ? 500 : 640, 640, 'City map', () => this.scene.start('Map', { selected: target?.id }), 260, 56);
    if (target) createButton(this, 780, 640, 'Fight', () => this.scene.start('Battle', { mode: 'ai', territory: target.id, raid: !!data!.raid }), 260, 56, { accent: 0xe24b4a });
  }

  private card(def: UnitDef, x: number, y: number, picked: string[], enemies: string[], data: CrewData) {
    const open = campaign.isUnlocked(def);
    const on = picked.includes(def.id);
    const bg = this.add.rectangle(x, y, W, H, on ? COLORS.lane : COLORS.panel).setOrigin(0).setStrokeStyle(on ? 4 : 2, on ? 0xfac775 : COLORS.lane);
    addText(this, x + 16, y + 14, def.name, 20, open ? COLORS.text : COLORS.textMuted);
    if (!open) {
      const by = BOSSES.find((b) => b.id === def.unlock)?.name ?? TERRITORIES.find((t) => t.id === def.unlock)?.name;
      addText(this, x + 16, y + 80, `Locked\nBeat ${by} to unlock`, 16, COLORS.textMuted);
      return;
    }
    const level = campaign.levelOf(def.id);
    const now = atLevel(def, level);
    const names = (ids: string[]) => ids.map((id) => unitById(id).short).join(', ') || 'nothing special';
    addText(this, x + W - 16, y + 16, on ? 'IN CREW' : 'resting', 13, on ? COLORS.gold : COLORS.textMuted).setOrigin(1, 0);
    drawLevel(this, x + 16, y + 50, level, ECONOMY.maxLevel);
    addText(this, x + 16, y + 66, `${def.cost} coins  ·  HP ${now.hp}  ·  Damage ${now.damage}`, 14, COLORS.textMuted);
    addText(this, x + 16, y + 92, `Beats ${names(def.strongVs)}`, 14, '#5dcaa5', W - 32);
    addText(this, x + 16, y + 132, `Weak to ${names(def.weakVs)}`, 14, '#f09595', W - 32);
    // help with the choice: point out counters to the gang he is about to fight
    // (skipped when they use everything, because then every card would say it)
    if (enemies.length < UNITS.length && def.strongVs.some((id) => enemies.includes(id))) addText(this, x + 16, y + 168, 'Good pick here', 14, COLORS.gold);

    if (!campaign.mustPickCrew) return;
    bg.setInteractive({ useHandCursor: true }).on('pointerdown', () => {
      if (on && picked.length === 1) return; // never go in with no cards at all
      if (!on && picked.length >= campaign.crewSize) {
        this.crewFull();
        return;
      }
      // keep the shop order, so a card always sits on the same key
      const next = on ? picked.filter((id) => id !== def.id) : UNITS.map((u) => u.id).filter((id) => id === def.id || picked.includes(id));
      campaign.setCrew(next);
      this.scene.restart(data);
    });
  }
}
