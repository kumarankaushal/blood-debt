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
| `src/scenes/` | Boot, Menu, Battle, Map, Story |
| `src/data/` | All game numbers as JSON: units, bosses, territories, battle rules |
| `src/units/` | The Unit class: one gang member (box, HP bar, damage, death) |
| `src/ai/` | Enemy spawner (Phase 1); smarter AI and boss abilities come in Phase 3 |
| `src/ui/` | Reusable UI pieces such as buttons |
| `public/assets/` | Images and sounds (Phase 6) |
| `.github/workflows/deploy.yml` | Builds on every push, deploys `main` to GitHub Pages |

## How to play (Phase 1)

- Click a card (or press 1, 2 or 3), then click a lane to send that unit down it.
- Coins come in at 10 per second. Each card has a cost and a short recharge.
- Units fight the nearest enemy in their lane, then attack the enemy base.
- Destroy the Hideout before yours falls. After 4:00 the base with more HP left wins.

## Balancing

Change numbers in `src/data/*.json`, not in code. A unit's cost, HP, damage, range, speed and cooldown are all in `units.json`.

Battle length, base HP and the enemy's coin income and deploy speed are in `src/data/battle.json`.
