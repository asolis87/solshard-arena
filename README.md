# SOLSHARD ☀️🗿

**MESOAMERICAN CYBER-ALCHEMICAL RELIQUARY — 10 Waves · 3 Lives · Closed Shard Economy**

SOLSHARD is an original 16-bit retro arena shooter for the Gentleman Game Jam ("10 oleadas, 3 vidas, Edición Arena"). You are a Reliquary operative holding a fixed arena against the Eclipse Dominion: every shot burns physical solar shards, every kill drops them, and the only way to keep firing is to dive on the floor and **collect your own ammo while the shards blink away**.

> If you're down to one bullet, you dive into the enemy pile, scoop the fragments, and hit Retry feeling great — the loop works.

---

## ▶️ Play

```bash
npm install
npm run dev      # http://localhost:5173
```

Production build: `npm run build` → `dist/`. Fully playable in the browser (desktop keyboard+mouse, gamepad, and touch).

## 🎮 Controls

| Action | Keyboard | Gamepad | Touch |
|---|---|---|---|
| Move | `A`/`D` or `←`/`→` | D-pad / left stick | ◀ ▶ buttons |
| Jump | `W`/`Space`/`↑` | A | ▲ |
| Aim | Mouse (or `I`/`L` arrows) | Right stick | Tap-drag on canvas |
| Fire | Left mouse or `J`/`Z` | RT / X | FIRE |
| Sky-Stomp / Solar Bash | `Shift`/`X`/`K`/`E` (RMB = bash) | B / LT | BASH |
| Weapon select | `1`–`5`, cycle `Q`/`Tab`/wheel | LB / RB | W− / W+ |
| Pause | `Esc`/`P` | Start | — |
| Mute | `M` | — | — |

**Secret code**: try the old-school input sequence, or just type `GENTLEMAN`. 👀

## 🔫 Arsenal (all burns real shards)

1. **SUNBOLT** — accurate bolt, 1 shard
2. **SCATTER PRISM** — 5-pellet fan, 3 shards
3. **SOLAR LANCE** — instant piercing hitscan beam (stops on pillars), 2 shards
4. **EMBER REPEATER** — blistering fire rate, 1 shard/shot
5. **NOVA MORTAR** — AoE rocket + scorch marks, 4 shards

**Power-ups**: Zephyr Boots (speed), Lodestone (×2 magnet radius), Chrono Sundial (freeze all enemies), Aegis Relic (shield, or +1 life).

**No-ammo recovery**: Sky-Stomp ground enemies from above (+1 relief shard at 0 ammo), Solar Bash melee, and an Emergency Spark shard after 2.4s of emptiness. You can never be softlocked.

## 🗺️ The 10 Arenas

1. **Sunlit Dunes** — learn the shard loop
2. **Sunken Aqueduct** — pillars block your shots
3. **Emerald Canopy** — canopy platforms + boss **QUETZAL-VEX**
4. **Prism Conduit** — Pong-style moving barriers ricochet bullets
5. **Alchemy Kiln** — conveyors shift your shards + lava vents
6. **Frost Observatory** — ice friction (drift or die)
7. **Brass Foundry** — edge flame turrets + boss **FORGE TITAN**
8. **Astral Temple** — low gravity, hyper-bouncing shards
9. **Eclipse Deck** — darkness + side teleports
10. **The Obsidian Core** — moving platforms + **ECLIPSE SOVEREIGN** (3 phases)

Endless mode cycles arenas with escalating difficulty after wave 10. Local top-10 high scores with initials entry, 8 achievements, chiptune soundtrack (procedural Web Audio, no audio files), CRT scanline overlay.

## 🧙 Characters

| | KAI (Sun-Slinger) | VEXA (Obsidian Weaver) | BRAM (Gilded Golem) |
|---|---|---|---|
| Speed | 158 | **186** | 132 |
| Max ammo | 14 | 10 | **22** |
| Magnet | 56 | **110** | 42 |
| Perk | +30% dmg vs airborne | speed surge on pickup | starts shielded, wide stomp |

## 🛠️ Tech

- **Vite + TypeScript + Canvas 2D** custom engine (480×270 pixel-perfect, fixed 60 Hz timestep with accumulator + hitstop)
- **Vitest** — 100 deterministic tests (physics, economy, AI, waves, screens)
- **Python + Pillow** — asset slicing pipeline
- Procedural Web Audio chiptune (square/triangle/noise synth, combo-pitched SFX)

## 🤖 AI Tools Used

- **Google Antigravity (agy CLI, Gemini image generation)** — all 6 master atlases (characters, enemies, bosses, items/weapons/tiles, and 2 arena backdrop sheets) were generated headlessly with prompt-engineered pixel-art briefs, then flood-fill-sliced into 40 RGBA sprites + 12 backdrops via `scripts/slice_assets.py`
- **Agentic coding harness (Pi + GLM)** — engine, gameplay, UI, tests and reviews orchestrated through bounded writer subagents with RED/GREEN TDD evidence, an independent verifier pass, native 4-lens review with refuter validation, and an automated browser E2E playtest (full 10-wave arcade run verified end-to-end)

## 📦 Dev

```bash
npm test            # 100 tests
npx tsc --noEmit    # typecheck
npm run build       # production bundle
npm run assets:slice # re-slice raw atlases (needs assets-raw/)
```

Original universe, original assets, original code. No copyrighted sprites, maps or music.

*Latido de sol, filo de obsidiana.* 🌞
