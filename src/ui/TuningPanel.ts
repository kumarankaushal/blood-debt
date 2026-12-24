import { BATTLE, BOSSES, DIFFICULTY, DifficultyDef, HERO, UNITS } from '../data';

// A small HTML panel for balancing while you play. Pick a unit, change a
// number, and the change applies immediately to units deployed from then on.
// Changes are NOT saved: when you find numbers you like, press "Copy" and paste
// them into src/data/units.json (or hero.json), then commit.
//
// It is plain HTML on top of the game, not part of the Phaser canvas, because
// number inputs are much easier to do in the browser than to draw by hand.

type Obj = Record<string, unknown>;

const UNIT_FIELDS: [string, string][] = [
  ['cost', 'Cost'],
  ['hp', 'HP'],
  ['damage', 'Damage'],
  ['attackEvery', 'Attack every (s)'],
  ['range', 'Range'],
  ['minRange', 'Min range'],
  ['speed', 'Speed'],
  ['cooldown', 'Card cooldown (s)'],
  ['splashRadius', 'Blast / fire radius'],
  ['splashFactor', 'Splash share'],
  ['burnSeconds', 'Fire patch seconds'],
  ['igniteSeconds', 'Burn seconds (hit)'],
  ['spreadSeconds', 'Burn seconds (spread)'],
  ['spreadRadius', 'Spread radius'],
  ['rangedResist', 'Ranged damage taken x'],
  ['ramCost', 'HP lost per ram'],
  ['downCooldown', 'Redeploy after death (s)'],
  ['rally.cooldown', 'Rally cooldown (s)'],
  ['rally.duration', 'Rally lasts (s)'],
  ['rally.attackSpeedMult', 'Rally attack time x'],
];

const BATTLE_FIELDS: [string, string][] = [
  ['coinsPerSecond', 'Your coins per second'],
  ['moveScale', 'Walking speed scale'],
  ['heat.perDamage', 'Heat per damage'],
  ['heat.vanDamage', 'Police van damage'],
  ['meleeFrontage', 'Melee attackers per target'],
  ['counter.strong', 'Counter hit multiplier'],
  ['counter.weak', 'Weak hit multiplier'],
];

const ENEMY_FIELDS: [string, string][] = [
  ['coinsPerSecond', 'Enemy coins per second'],
  ['spawnMin', 'Thinking time min (s)'],
  ['spawnMax', 'Thinking time max (s)'],
  ['skill', 'Skill (0 to 1)'],
  ['defendAt', 'Reacts at danger'],
  ['pushBudget', 'Saves up to (push)'],
  ['trickleEvery', 'Cheap unit every (s)'],
];

function getPath(o: Obj, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, k) => (acc as Obj | undefined)?.[k], o);
}

function setPath(o: Obj, path: string, value: number) {
  const keys = path.split('.');
  const last = keys.pop() as string;
  const target = keys.reduce<Obj>((acc, k) => acc[k] as Obj, o);
  target[last] = value;
}

export class TuningPanel {
  private readonly root: HTMLDivElement;
  private readonly body: HTMLDivElement;
  private selectedId = UNITS[0].id;
  visible = false;

  private readonly status = document.createElement('div');

  constructor(private readonly enemy: DifficultyDef) {
    Object.assign(this.status.style, { color: '#f0997b', marginBottom: '8px' });
    this.root = document.createElement('div');
    Object.assign(this.root.style, {
      position: 'fixed',
      top: '84px',
      right: '12px',
      width: '290px',
      maxHeight: '80vh',
      overflowY: 'auto',
      background: 'rgba(20,18,28,0.96)',
      border: '1px solid #1d9e75',
      borderRadius: '6px',
      color: '#f1efe8',
      font: '13px Arial, Helvetica, sans-serif',
      padding: '10px',
      zIndex: '1000',
      display: 'none',
    } as Partial<CSSStyleDeclaration>);
    // keep typing in the panel from triggering game hotkeys (1-9, R...)
    for (const ev of ['keydown', 'keyup', 'keypress']) {
      this.root.addEventListener(ev, (e) => e.stopPropagation());
    }
    this.body = document.createElement('div');
    this.root.appendChild(this.body);
    document.body.appendChild(this.root);
    this.render();
  }

  toggle() {
    this.visible = !this.visible;
    this.root.style.display = this.visible ? 'block' : 'none';
  }

  /** What the enemy AI is doing right now. */
  setStatus(text: string) {
    const line = `Enemy AI: ${text}`;
    if (this.status.textContent !== line) this.status.textContent = line;
  }

  destroy() {
    this.root.remove();
  }

  private currentDef(): Obj {
    return [...UNITS, HERO, ...BOSSES].find((u) => u.id === this.selectedId) as unknown as Obj;
  }

  private render() {
    this.body.innerHTML = '';
    const title = this.el('div', 'Tuning panel (F2 to hide)', { fontWeight: 'bold', marginBottom: '6px', color: '#fac775' });
    this.body.appendChild(title);
    this.body.appendChild(
      this.el('div', 'Changes apply to units deployed from now on, and are lost on reload. Use Copy to keep them.', {
        color: '#b4b2a9',
        marginBottom: '8px',
      }),
    );

    this.body.appendChild(this.status);

    const select = document.createElement('select');
    Object.assign(select.style, { width: '100%', marginBottom: '8px' });
    for (const u of [...UNITS, HERO, ...BOSSES]) {
      const opt = document.createElement('option');
      opt.value = u.id;
      opt.textContent = u.name;
      opt.selected = u.id === this.selectedId;
      select.appendChild(opt);
    }
    select.addEventListener('change', () => {
      this.selectedId = select.value;
      this.render();
    });
    this.body.appendChild(select);

    const def = this.currentDef();
    for (const [key, label] of UNIT_FIELDS) {
      const value = getPath(def, key);
      if (typeof value === 'number') this.body.appendChild(this.row(label, value, (v) => setPath(def, key, v)));
    }

    // a boss also has numbers for his special ability
    const skill = def.skill;
    if (skill && typeof skill === 'object') {
      for (const [key, value] of Object.entries(skill as Record<string, number>)) {
        this.body.appendChild(this.row(`Ability: ${key}`, value, (v) => ((skill as Record<string, number>)[key] = v)));
      }
    }

    this.body.appendChild(this.el('div', `Enemy (${this.enemy.name})`, { fontWeight: 'bold', margin: '10px 0 4px', color: '#fac775' }));
    for (const [key, label] of ENEMY_FIELDS) {
      const value = getPath(this.enemy as unknown as Obj, key);
      if (typeof value === 'number')
        this.body.appendChild(this.row(label, value, (v) => setPath(this.enemy as unknown as Obj, key, v)));
    }

    this.body.appendChild(this.el('div', 'Battle', { fontWeight: 'bold', margin: '10px 0 4px', color: '#fac775' }));
    for (const [key, label] of BATTLE_FIELDS) {
      const value = getPath(BATTLE as unknown as Obj, key);
      if (typeof value === 'number')
        this.body.appendChild(this.row(label, value, (v) => setPath(BATTLE as unknown as Obj, key, v)));
    }

    const buttons = this.el('div', '', { marginTop: '10px', display: 'flex', gap: '6px', flexWrap: 'wrap' });
    buttons.appendChild(this.button('Copy units.json', () => this.copy(UNITS)));
    buttons.appendChild(this.button('Copy hero.json', () => this.copy(HERO)));
    buttons.appendChild(this.button('Copy battle.json', () => this.copy(BATTLE)));
    buttons.appendChild(this.button('Copy difficulty.json', () => this.copy(DIFFICULTY)));
    buttons.appendChild(this.button('Copy bosses.json', () => this.copy(BOSSES)));
    this.body.appendChild(buttons);
  }

  private copy(data: unknown) {
    const text = JSON.stringify(data, null, 2);
    navigator.clipboard?.writeText(text).catch(() => window.prompt('Copy this:', text));
  }

  private el(tag: string, text: string, style: Partial<CSSStyleDeclaration> = {}): HTMLElement {
    const e = document.createElement(tag);
    e.textContent = text;
    Object.assign(e.style, style);
    return e;
  }

  private button(label: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = label;
    Object.assign(b.style, {
      background: '#211d2e',
      color: '#f1efe8',
      border: '1px solid #1d9e75',
      borderRadius: '4px',
      padding: '4px 8px',
      cursor: 'pointer',
    } as Partial<CSSStyleDeclaration>);
    b.addEventListener('click', onClick);
    return b;
  }

  private row(label: string, value: number, onChange: (v: number) => void): HTMLElement {
    const row = this.el('div', '', { display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '3px 0' });
    row.appendChild(this.el('span', label));
    const input = document.createElement('input');
    input.type = 'number';
    input.step = 'any';
    input.value = String(value);
    Object.assign(input.style, { width: '80px' });
    input.addEventListener('input', () => {
      const v = Number(input.value);
      if (Number.isFinite(v)) onChange(v);
    });
    row.appendChild(input);
    return row;
  }
}
