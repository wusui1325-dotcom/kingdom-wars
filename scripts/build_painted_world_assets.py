import os, math, random
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance, ImageOps, ImageChops

ART_DIR = "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/b6a0a9aa-7284-429f-9988-48db2445c78f"
OUT = "public/assets"

court = Image.open(os.path.join(ART_DIR, "castle_courtyard_art_1798517660527.jpg")).convert("RGB")
lobby = Image.open(os.path.join(ART_DIR, "lobby_bg_1798515711550.jpg")).convert("RGB")
atlas = Image.open(os.path.join(ART_DIR, "atlas_buildings_grid_1798515742984.jpg")).convert("RGB")
wall_im = Image.open(os.path.join(ART_DIR, "bldg_wall_1798515710941.jpg")).convert("RGB")

# 1. Full high-res genuine painted castle courtyard
court.resize((1344, 756), Image.Resampling.LANCZOS).save(
    f"{OUT}/bg/castle_courtyard.webp", "WEBP", quality=85, method=6
)

def make_seamless_offset(im, size):
    """True seamless organic game texture via half-shift + radial feathered center patch (no mirror symmetry)."""
    base = im.resize((size, size), Image.Resampling.LANCZOS)
    shifted = ImageChops.offset(base, size // 2, size // 2)
    # Build smooth diamond/radial mask that is 1 at center (covering seams) and 0 at edges
    mask = Image.new("L", (size, size), 0)
    px = mask.load()
    half = size / 2.0
    for y in range(size):
        dy = abs(y - half) / half
        for x in range(size):
            dx = abs(x - half) / half
            # Smooth edge falloff
            fx = max(0.0, min(1.0, (1.0 - dx) / 0.35))
            fy = max(0.0, min(1.0, (1.0 - dy) / 0.35))
            t = fx * fy
            t = t * t * (3 - 2 * t)
            px[x, y] = int(255 * t)
    mask = mask.filter(ImageFilter.GaussianBlur(radius=6))
    return Image.composite(base, shifted, mask)

def soft_organic_stamp(im, size, feather=0.34, seed=1):
    sq = im.resize((size, size), Image.Resampling.LANCZOS).convert("RGBA")
    mask = Image.new("L", (size, size), 0)
    px = mask.load()
    cx, cy = size * 0.5, size * 0.5
    rx, ry = size * 0.44, size * 0.44
    for y in range(size):
        for x in range(size):
            ang = math.atan2(y - cy, x - cx)
            wob = 1.0 + 0.09 * math.sin(ang * 3.0 + seed) + 0.05 * math.cos(ang * 5.0 - seed * 0.7)
            d = math.hypot((x - cx) / (rx * wob), (y - cy) / (ry * wob))
            if d <= 1.0 - feather:
                px[x, y] = 255
            elif d < 1.0:
                t = (1.0 - d) / feather
                t = t * t * (3 - 2 * t)
                px[x, y] = int(255 * t)
    mask = mask.filter(ImageFilter.GaussianBlur(radius=2.5))
    sq.putalpha(mask)
    return sq

# 2. Pure Painted Grass Base (512x512 seamless, zero buildings/walls!)
# Extract 3 pure painterly grass hills from wall_im top-right & lobby meadow & court lawn
g1 = wall_im.crop((695, 80, 945, 225))         # Pure sunlit painterly rolling meadow
g2 = lobby.crop((1020, 560, 1240, 690))        # Warm grassy lowland
g3 = court.crop((10, 290, 130, 410))           # Soft painted meadow slope
# Compose rich 512x512 painterly base then make seamless
g_comp = make_seamless_offset(g1, 512)
g_ov = make_seamless_offset(g2, 512)
grass_tile = Image.blend(g_comp, g_ov, 0.35)
grass_tile = ImageEnhance.Color(grass_tile).enhance(1.08)
grass_tile = ImageEnhance.Brightness(grass_tile).enhance(0.95)
grass_tile.save(f"{OUT}/terrain/grass_tile.webp", "WEBP", quality=84, method=6)

# Warm golden meadow biome patch
meadow_stamp = soft_organic_stamp(g3, 180, feather=0.45, seed=2)
meadow_stamp.save(f"{OUT}/terrain/meadow_patch.webp", "WEBP", quality=82, method=6)

# 3. Pure Hand-Painted Forest Clusters (ZERO walls or towers!)
f1 = court.crop((1205, 135, 1340, 285))        # Dense dark-emerald pine grove (far right)
f2 = court.crop((20, 545, 200, 725))           # Rich oak & autumn woodland (bottom-left)
f3 = lobby.crop((15, 420, 175, 570))           # Deep sunlit valley woods
for idx, (fim, sd) in enumerate([(f1, 1), (f2, 2), (f3, 3)], 1):
    st = soft_organic_stamp(ImageEnhance.Contrast(fim).enhance(1.06), 160, feather=0.36, seed=sd)
    st.save(f"{OUT}/terrain/forest_{idx}.webp", "WEBP", quality=84, method=6)

# 4. Pure Hand-Painted Rocky Hills & Cliff Crags (ZERO walls/stairs!)
h1 = lobby.crop((910, 345, 1105, 500))         # Dramatic sunlit rock mountain crags
h2 = ImageOps.mirror(lobby.crop((895, 365, 1085, 515)))
h2 = ImageEnhance.Color(h2).enhance(0.88)
for idx, (him, sd) in enumerate([(h1, 4), (h2, 5)], 1):
    st = soft_organic_stamp(ImageEnhance.Contrast(him).enhance(1.08), 160, feather=0.35, seed=sd)
    st.save(f"{OUT}/terrain/hill_{idx}.webp", "WEBP", quality=84, method=6)

# 5. Pure Seamless Hand-Painted Shimmering River Water (ZERO towers!)
riv = court.crop((138, 195, 246, 258))
riv_tile = make_seamless_offset(riv, 256)
riv_tile = ImageEnhance.Color(riv_tile).enhance(1.16)
riv_tile.save(f"{OUT}/terrain/river_tex.webp", "WEBP", quality=84, method=6)

# 6. Hand-Painted Stone Sanctuary Plaza for Central Wonder (clean octagonal terrace)
plaza = court.crop((575, 258, 888, 412))
plaza_stamp = soft_organic_stamp(plaza, 220, feather=0.26, seed=6)
plaza_stamp.save(f"{OUT}/terrain/wonder_plaza.webp", "WEBP", quality=86, method=6)

# 7. Pure Seamless Warm Parchment Paper Texture (ZERO icons/flags!)
parch = atlas.crop((4, 4, 62, 62))
parch_tile = make_seamless_offset(parch, 256)
parch_tile.save(f"{OUT}/bg/parchment_tex.webp", "WEBP", quality=82, method=6)

# Visual Verification Sheet
preview = Image.new("RGB", (960, 480), (40, 30, 20))
preview.paste(grass_tile.resize((320, 240)), (0, 0))
preview.paste(riv_tile.resize((320, 240)), (320, 0))
preview.paste(parch_tile.resize((320, 240)), (640, 0))
bot = grass_tile.resize((960, 240)).copy().convert("RGBA")
for i, fn in enumerate(["forest_1", "forest_2", "forest_3", "hill_1", "wonder_plaza"]):
    s = Image.open(f"{OUT}/terrain/{fn}.webp").resize((160, 160), Image.Resampling.LANCZOS)
    bot.paste(s, (16 + i * 190, 40), s)
preview.paste(bot.convert("RGB"), (0, 240))
preview.save(os.path.join(ART_DIR, "scratch/world_terrain_check.jpg"), quality=88)
print("Done! All clean painted terrain textures generated.")
