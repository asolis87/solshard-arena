#!/usr/bin/env python3
"""Slice agy-generated master pixel-art atlases into crisp RGBA sprites & backdrops."""

from __future__ import annotations

import json
from collections import deque
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "assets-raw"
OUT_DIR = ROOT / "public" / "assets"


def remove_exterior_dark_bg(img: Image.Image, threshold: int = 24) -> Image.Image:
    """Flood-fill from cell edges to remove solid black/near-black exterior background
    while preserving dark interior pixel-art outlines."""
    rgba = img.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    def is_bg_pixel(x: int, y: int) -> bool:
        r, g, b, a = px[x, y]
        if a < 24:
            return True
        return r <= threshold and g <= threshold and b <= threshold

    visited = [[False] * w for _ in range(h)]
    q: deque[tuple[int, int]] = deque()

    for x in range(w):
        for y in (0, h - 1):
            if is_bg_pixel(x, y):
                visited[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not visited[y][x] and is_bg_pixel(x, y):
                visited[y][x] = True
                q.append((x, y))

    while q:
        cx, cy = q.popleft()
        px[cx, cy] = (0, 0, 0, 0)
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx]:
                if is_bg_pixel(nx, ny):
                    visited[ny][nx] = True
                    q.append((nx, ny))

    # Also clear interior pure-black background pockets (e.g. inside rings/limbs)
    # while preserving real dark-tinted pixel outlines (>8 luminance)
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a > 0 and r <= 6 and g <= 6 and b <= 6:
                px[x, y] = (0, 0, 0, 0)

    # Remove 1-pixel dark semi-fringe directly touching transparent exterior
    to_clear: list[tuple[int, int]] = []
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            if r <= 28 and g <= 28 and b <= 28:
                touches_transparent = any(
                    px[nx, ny][3] == 0
                    for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1))
                )
                if touches_transparent:
                    to_clear.append((x, y))
    for x, y in to_clear:
        px[x, y] = (0, 0, 0, 0)

    return rgba


def trim_and_fit(img: Image.Image, target_w: int, target_h: int, preserve_aspect: bool = True) -> Image.Image:
    bbox = img.getbbox()
    if bbox is None:
        return Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
    cropped = img.crop(bbox)

    if not preserve_aspect:
        resized = cropped.resize((target_w, target_h), Image.Resampling.LANCZOS)
        return harden_alpha(resized)

    cw, ch = cropped.size
    scale = min((target_w - 2) / max(cw, 1), (target_h - 2) / max(ch, 1))
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    resized = harden_alpha(resized)

    canvas = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
    ox = (target_w - nw) // 2
    oy = (target_h - nh) // 2
    canvas.paste(resized, (ox, oy), resized)
    return canvas


def harden_alpha(img: Image.Image) -> Image.Image:
    """Snap semi-transparent fringes to crisp pixel-art alpha."""
    px = img.load()
    w, h = img.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 110:
                px[x, y] = (0, 0, 0, 0)
            else:
                px[x, y] = (r, g, b, 255)
    return img


def slice_grid_sprites(
    src_path: Path,
    rows: int,
    cols: int,
    mapping: list[tuple[int, int, str, int, int, bool]],
    manifest_sprites: dict[str, str],
) -> None:
    if not src_path.is_file():
        print(f"[WARN] Missing atlas: {src_path}")
        return
    sheet = Image.open(src_path).convert("RGBA")
    sw, sh = sheet.size
    cell_w = sw / cols
    cell_h = sh / rows

    sprites_dir = OUT_DIR / "sprites"
    sprites_dir.mkdir(parents=True, exist_ok=True)

    for r, c, key, tw, th, keep_bg in mapping:
        x0 = int(round(c * cell_w))
        y0 = int(round(r * cell_h))
        x1 = int(round((c + 1) * cell_w))
        y1 = int(round((r + 1) * cell_h))
        cell = sheet.crop((x0, y0, x1, y1))
        cleaned = remove_exterior_dark_bg(cell, threshold=24)
        if keep_bg:
            # Solid tiles: crop tight to opaque block and fill exact square
            final_img = trim_and_fit(cleaned, tw, th, preserve_aspect=False)
        else:
            final_img = trim_and_fit(cleaned, tw, th, preserve_aspect=True)
        out_rel = f"sprites/{key}.png"
        final_img.save(OUT_DIR / out_rel, "PNG")
        manifest_sprites[key] = out_rel


def slice_backdrops(
    src_path: Path,
    rows: int,
    cols: int,
    keys: list[tuple[int, int, str]],
    manifest_backdrops: dict[str, str],
) -> None:
    if not src_path.is_file():
        print(f"[WARN] Missing backdrop sheet: {src_path}")
        return
    sheet = Image.open(src_path).convert("RGB")
    sw, sh = sheet.size
    cell_w = sw / cols
    cell_h = sh / rows

    bg_dir = OUT_DIR / "backdrops"
    bg_dir.mkdir(parents=True, exist_ok=True)

    for r, c, key in keys:
        # Inset 2.2% inside cell to exclude any seam/hairline border
        mx = int(cell_w * 0.022)
        my = int(cell_h * 0.022)
        x0 = int(round(c * cell_w)) + mx
        y0 = int(round(r * cell_h)) + my
        x1 = int(round((c + 1) * cell_w)) - mx
        y1 = int(round((r + 1) * cell_h)) - my
        panel = sheet.crop((x0, y0, x1, y1))
        # Downscale to authentic crisp 16-bit virtual resolution (480x270)
        final_bg = panel.resize((480, 270), Image.Resampling.LANCZOS)
        out_rel = f"backdrops/{key}.png"
        final_bg.save(OUT_DIR / out_rel, "PNG", optimize=True)
        manifest_backdrops[key] = out_rel


def find_raw(stem: str) -> Path:
    for ext in (".png", ".jpg", ".jpeg", ".webp"):
        cand = RAW_DIR / f"{stem}{ext}"
        if cand.is_file():
            return cand
    return RAW_DIR / f"{stem}.png"


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    sprites: dict[str, str] = {}
    backdrops: dict[str, str] = {}

    # 1. Playable characters (3x4)
    char_map = [
        (0, 0, "player_kai_idle", 64, 64, False),
        (0, 1, "player_kai_run", 64, 64, False),
        (0, 2, "player_kai_jump", 64, 64, False),
        (0, 3, "player_kai_shoot", 64, 64, False),
        (1, 0, "player_vexa_idle", 64, 64, False),
        (1, 1, "player_vexa_run", 64, 64, False),
        (1, 2, "player_vexa_jump", 64, 64, False),
        (1, 3, "player_vexa_shoot", 64, 64, False),
        (2, 0, "player_bram_idle", 68, 68, False),
        (2, 1, "player_bram_run", 68, 68, False),
        (2, 2, "player_bram_jump", 68, 68, False),
        (2, 3, "player_bram_shoot", 68, 68, False),
    ]
    slice_grid_sprites(find_raw("characters-atlas"), 3, 4, char_map, sprites)

    # 2. Enemies (3x3)
    enemy_map = [
        (0, 0, "enemy_skitter", 48, 48, False),
        (0, 1, "enemy_beetle", 52, 52, False),
        (0, 2, "enemy_brute", 64, 64, False),
        (1, 0, "enemy_wisp", 48, 48, False),
        (1, 1, "enemy_spire", 52, 52, False),
        (1, 2, "enemy_bomber", 52, 52, False),
        (2, 0, "enemy_geode", 52, 52, False),
        (2, 1, "enemy_leech", 52, 52, False),
        (2, 2, "enemy_prism", 52, 52, False),
    ]
    slice_grid_sprites(find_raw("enemies-atlas"), 3, 3, enemy_map, sprites)

    # 3. Bosses (1x3)
    boss_map = [
        (0, 0, "boss_quetzal", 128, 112, False),
        (0, 1, "boss_titan", 128, 112, False),
        (0, 2, "boss_sovereign", 128, 112, False),
    ]
    slice_grid_sprites(find_raw("bosses-atlas"), 1, 3, boss_map, sprites)

    # 4. Items, powerups, weapons & tiles (4x4)
    items_map = [
        (0, 0, "shard_gold", 24, 24, False),
        (0, 1, "shard_super", 24, 24, False),
        (0, 2, "hud_heart", 24, 24, False),
        (0, 3, "hud_shield", 24, 24, False),
        (1, 0, "powerup_speed", 28, 28, False),
        (1, 1, "powerup_magnet", 28, 28, False),
        (1, 2, "powerup_freeze", 28, 28, False),
        (1, 3, "powerup_aegis", 28, 28, False),
        (2, 0, "weapon_sunbolt", 28, 28, False),
        (2, 1, "weapon_scatter", 28, 28, False),
        (2, 2, "weapon_lance", 28, 28, False),
        (2, 3, "weapon_mortar", 28, 28, False),
        (3, 0, "tile_sandstone", 24, 24, True),
        (3, 1, "tile_moss", 24, 24, True),
        (3, 2, "tile_conduit", 24, 24, True),
        (3, 3, "tile_ice", 24, 24, True),
    ]
    slice_grid_sprites(find_raw("items-tiles-atlas"), 4, 4, items_map, sprites)

    # 5 & 6. Arena Backdrops (2x3 each)
    slice_backdrops(
        find_raw("arenas-1-to-5"),
        2,
        3,
        [
            (0, 0, "bg_wave_1"),
            (0, 1, "bg_wave_2"),
            (0, 2, "bg_wave_3"),
            (1, 0, "bg_wave_4"),
            (1, 1, "bg_wave_5"),
            (1, 2, "bg_title"),
        ],
        backdrops,
    )
    slice_backdrops(
        find_raw("arenas-6-to-10"),
        2,
        3,
        [
            (0, 0, "bg_wave_6"),
            (0, 1, "bg_wave_7"),
            (0, 2, "bg_wave_8"),
            (1, 0, "bg_wave_9"),
            (1, 1, "bg_wave_10"),
            (1, 2, "bg_victory"),
        ],
        backdrops,
    )

    manifest = {"version": 1, "sprites": sprites, "backdrops": backdrops}
    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Sliced {len(sprites)} sprites and {len(backdrops)} backdrops into {OUT_DIR}")


if __name__ == "__main__":
    main()
