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
| `src/units/` | Unit behaviour (Phase 1) |
| `src/ai/` | Enemy AI and boss abilities (Phases 1 and 3) |
| `src/ui/` | Reusable UI pieces such as buttons |
| `public/assets/` | Images and sounds (Phase 6) |
| `.github/workflows/deploy.yml` | Builds on every push, deploys `main` to GitHub Pages |

## Balancing

Change numbers in `src/data/*.json`, not in code. A unit's cost, HP, damage, range, speed and cooldown are all in `units.json`.
