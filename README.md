# Blood Debt

A browser lane-strategy game: deploy gang members down 3 street lanes, take territory, and climb to the kingpin.

Built with Phaser 4, TypeScript and Vite.

## Run it locally

```bash
npm install      # once, downloads Phaser, Vite and TypeScript
npm run dev      # starts a local server with live reload at http://localhost:5173
```

## Build

```bash
npm run build    # type-checks, then writes the finished game to dist/
npm run preview  # serves dist/ so you can test the real build
```

## Project layout

| Folder | What lives there |
| --- | --- |
| `src/main.ts` | Creates the game and registers every scene |
| `src/config.ts` | Screen size, colours, font |
| `src/scenes/` | Boot, Menu, Opponent, Battle, Map, Upgrade, Crew, Story |
| `src/campaign/` | `Campaign.ts` (territories, income, upgrades, stars, raids) and `SaveFile.ts` (localStorage, version number) |
| `src/data/` | All game numbers as JSON: units, bosses, territories, battle rules |
| `src/units/` | The Unit class: one gang member (box, HP bar, damage, death) |
| `src/ai/` | `EnemyAI.ts` (reads the field, defends, counters, pushes) and `BossFight.ts` (boss abilities, kingpin stages) |
| `src/ui/` | Reusable UI pieces such as buttons |
| `public/assets/` | Images and sounds (Phase 6) |
| `.github/workflows/deploy.yml` | Builds on every push, deploys `main` to GitHub Pages |

## How to play

- Quick battle: choose Easy, Normal or Hard, or one of the 5 bosses.
- Click a card (or press 1 to 8, 9 for the hero), then click a lane to send that unit down it.
- Cards show what each unit beats and what it is weak to.
- Destroy the Hideout before your Safehouse falls. After 4:00 the base with more HP left wins.
- Boss fights are won by beating the boss within 5:00. His hideout takes only 20% damage while he lives.
- F2 opens the tuning panel, which also shows what the enemy AI is thinking.

## City map

- 5 districts. Each is one road: 10 sub-areas in order, then the main area with the boss.
- Every 5th sub-area gives a permanent bonus (`perks` in `economy.json`).
- Places pay coins per minute, also while the game is closed (up to 8 hours), until the money storage is full.
- Each district you reach lets you upgrade the storage further.
- Gangs have a style (`styles.json`): mixed, rush, heavy or guard. From sub-area 4 they also launch surprise attacks and call for backup.
- Every 5 to 7 battles a gang raids one of your weakest places. Hold it for 90 seconds or lose it.
- `business` in `territories.json` is what really happens inside a place. It is never shown on the map; the story can reveal it.
- Progress is saved in the browser. `npm run dev` and the live site keep separate saves.
- "Test tools (debug)" on the map must be removed before launch, like "Both sides (debug)" in the menu.

### Painted maps

A district with an entry in `src/data/maps.json` shows its own picture (from `public/assets/maps/`). For each place it lists, in picture pixels:

- `building`: middle x, middle y and size of its building (this area lights up and is clickable)
- `road`: points along the road from the place before; the last point is where the pin stands. A third value of 0 hides that piece of road (it runs behind a building).

To read positions: City map > Test tools > Find positions, then click along the road. The points are copied to the clipboard.

When a later update changes the save, raise `SAVE_VERSION` in `SaveFile.ts` and add a step to `MIGRATIONS`.

## Balancing

Change numbers in `src/data/*.json`, not in code. A unit's cost, HP, damage, range, speed and cooldown are all in `units.json`.

Battle length, base HP and your coin income are in `battle.json`. The enemy's income, thinking speed and skill per level are in `difficulty.json`. Bosses, their abilities and tips are in `bosses.json`.

Map positions, each gang's units and income are in `territories.json`. Upgrade prices, stars, raids and the offline limit are in `economy.json`.
