import os, math, random
from collections import deque
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance, ImageChops

ART_DIR = "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/b6a0a9aa-7284-429f-9988-48db2445c78f"
OUT = "public/assets"

def remove_parchment_bg(im, tol=36, feather=14):
    """Border-seeded flood-fill background removal preserving interior cream tones."""
    rgba = im.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    # Estimate background color from corners
    corners = [px[2, 2], px[w-3, 2], px[2, h-3], px[w-3, h-3]]
    bg_r = sum(c[0] for c in corners) / 4.0
    bg_g = sum(c[1] for c in corners) / 4.0
    bg_b = sum(c[2] for c in corners) / 4.0

    def dist(c):
        return math.sqrt((c[0]-bg_r)**2 + (c[1]-bg_g)**2 + (c[2]-bg_b)**2)

    visited = [[False]*w for _ in range(h)]
    bg_mask = [[False]*w for _ in range(h)]
    q = deque()

    for x in range(w):
        for y in (0, h-1):
            if dist(px[x, y]) < tol + 18:
                visited[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w-1):
            if not visited[y][x] and dist(px[x, y]) < tol + 18:
                visited[y][x] = True
                q.append((x, y))

    while q:
        x, y = q.popleft()
        bg_mask[y][x] = True
        for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)):
            nx, ny = x+dx, y+dy
            if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx]:
                if dist(px[nx, ny]) < tol:
                    visited[ny][nx] = True
                    q.append((nx, ny))

    # Build alpha channel with gentle feather around edge of bg_mask
    alpha = Image.new("L", (w, h), 255)
    apx = alpha.load()
    for y in range(h):
        for x in range(w):
            if bg_mask[y][x]:
                apx[x, y] = 0
            else:
                # Check if adjacent to background for soft anti-aliasing
                d = dist(px[x, y])
                if d < tol + feather:
                    adj_bg = False
                    for dx in (-1, 0, 1):
                        for dy in (-1, 0, 1):
                            nx, ny = x+dx, y+dy
                            if 0 <= nx < w and 0 <= ny < h and bg_mask[ny][nx]:
                                adj_bg = True
                                break
                        if adj_bg:
                            break
                    if adj_bg:
                        t = max(0.0, min(1.0, (d - tol) / float(feather)))
                        apx[x, y] = int(255 * t)

    alpha = alpha.filter(ImageFilter.GaussianBlur(radius=0.6))
    rgba.putalpha(alpha)

    # Trim tight to non-transparent bbox with small padding
    bbox = rgba.getbbox()
    if bbox:
        pad = 6
        x0 = max(0, bbox[0]-pad)
        y0 = max(0, bbox[1]-pad)
        x1 = min(w, bbox[2]+pad)
        y1 = min(h, bbox[3]+pad)
        rgba = rgba.crop((x0, y0, x1, y1))

    # Center onto square canvas
    sw, sh = rgba.size
    side = max(sw, sh)
    sq = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    sq.paste(rgba, ((side - sw)//2, (side - sh)//2), rgba)
    return sq

# 1. Slice 3x3 building atlas
atlas = Image.open(os.path.join(ART_DIR, "atlas_buildings_grid_1798515742984.jpg"))
cw, ch = atlas.width / 3.0, atlas.height / 3.0
grid_names = [
    ["keep", "market", "farm"],
    ["barracks", "hospital", "academy"],
    ["watchtower", "wonder", "goldmine"],
]

sliced = {}
for r in range(3):
    for c in range(3):
        name = grid_names[r][c]
        crop = atlas.crop((int(c*cw)+4, int(r*ch)+4, int((c+1)*cw)-4, int((r+1)*ch)-4))
        spr = remove_parchment_bg(crop, tol=34, feather=18)
        sliced[name] = spr
        spr.resize((256, 256), Image.Resampling.LANCZOS).save(
            f"{OUT}/buildings/{name}.webp", "WEBP", quality=86, method=6
        )
        spr.resize((128, 128), Image.Resampling.LANCZOS).save(
            f"{OUT}/map/{name}.webp", "WEBP", quality=84, method=6
        )

# 2. Wall building
wall_raw = Image.open(os.path.join(ART_DIR, "bldg_wall_1798515710941.jpg"))
wall_spr = remove_parchment_bg(wall_raw, tol=38, feather=22)
wall_spr.resize((256, 256), Image.Resampling.LANCZOS).save(
    f"{OUT}/buildings/wall.webp", "WEBP", quality=86, method=6
)
wall_spr.resize((128, 128), Image.Resampling.LANCZOS).save(
    f"{OUT}/map/wall.webp", "WEBP", quality=84, method=6
)

# 3. Map castle tiers + farmstead + ruins derived cleanly from generated sprites
# T1: Barracks-like fortified wooden/stone outpost; T2: Keep; T3: Rich golden-tinted grand keep
sliced["keep"].resize((128, 128), Image.Resampling.LANCZOS).save(f"{OUT}/map/castle_t2.webp", "WEBP", quality=84)
t1 = sliced["barracks"].resize((128, 128), Image.Resampling.LANCZOS)
t1.save(f"{OUT}/map/castle_t1.webp", "WEBP", quality=84)

# T3 royal citadel: warm golden highlight enhancement on keep
t3 = sliced["keep"].resize((128, 128), Image.Resampling.LANCZOS).copy()
r_ch, g_ch, b_ch, a_ch = t3.split()
r_ch = ImageEnhance.Brightness(r_ch).enhance(1.12)
g_ch = ImageEnhance.Brightness(g_ch).enhance(1.05)
b_ch = ImageEnhance.Brightness(b_ch).enhance(0.86)
t3 = Image.merge("RGBA", (r_ch, g_ch, b_ch, a_ch))
t3 = ImageEnhance.Contrast(t3).enhance(1.08)
t3.save(f"{OUT}/map/castle_t3.webp", "WEBP", quality=84)

# Ruins: darkened charred & weathered stone keep
ruins = sliced["keep"].resize((128, 128), Image.Resampling.LANCZOS).copy()
ruins_rgb = ImageEnhance.Color(ruins.convert("RGB")).enhance(0.22)
ruins_rgb = ImageEnhance.Brightness(ruins_rgb).enhance(0.48)
ruins_rgb = ImageEnhance.Contrast(ruins_rgb).enhance(1.25)
ruins_rgba = ruins_rgb.convert("RGBA")
ruins_rgba.putalpha(ruins.split()[3])
# Add subtle warm ember spots
edraw = ImageDraw.Draw(ruins_rgba)
for ex, ey, er in [(48, 72, 4), (74, 62, 3), (60, 82, 5)]:
    edraw.ellipse((ex-er, ey-er, ex+er, ey+er), fill=(215, 88, 30, 170))
ruins_rgba.save(f"{OUT}/map/ruins.webp", "WEBP", quality=82)

# Farmstead map icon (uses farm)
sliced["farm"].resize((128, 128), Image.Resampling.LANCZOS).save(f"{OUT}/map/farmstead.webp", "WEBP", quality=84)

# 4. Lobby, Victory & Defeat hero backgrounds
lobby = Image.open(os.path.join(ART_DIR, "lobby_bg_1798515711550.jpg")).convert("RGB")
lobby_1280 = lobby.resize((1280, 720), Image.Resampling.LANCZOS)
lobby_1280.save(f"{OUT}/bg/lobby.webp", "WEBP", quality=80, method=6)

# Victory warm golden sunlit grade
vic = ImageEnhance.Color(lobby_1280).enhance(1.18)
vic = ImageEnhance.Brightness(vic).enhance(1.08)
gold_tint = Image.new("RGB", vic.size, (245, 200, 105))
vic = Image.blend(vic, gold_tint, 0.14)
vic.save(f"{OUT}/bg/victory.webp", "WEBP", quality=76, method=6)

# Defeat somber twilight ash grade
defeat = ImageEnhance.Color(lobby_1280).enhance(0.32)
defeat = ImageEnhance.Brightness(defeat).enhance(0.55)
ash_tint = Image.new("RGB", defeat.size, (65, 42, 38))
defeat = Image.blend(defeat, ash_tint, 0.25)
defeat.save(f"{OUT}/bg/defeat.webp", "WEBP", quality=76, method=6)

# 5. Painterly Castle Courtyard Background (1280x720) — organic meadows, warm stone plaza, walls, subtle brush grain
cw_w, cw_h = 1280, 720
rng = random.Random(42)
ground = Image.new("RGB", (cw_w, cw_h), (108, 126, 76))
gdraw = ImageDraw.Draw(ground)

# Soft meadow terrain patches (warm olive, sunlit grass, mossy green)
meadow_palette = [(116, 134, 80), (98, 118, 69), (128, 142, 86), (90, 110, 64), (138, 146, 92)]
for _ in range(280):
    rx = rng.randint(-60, cw_w+60)
    ry = rng.randint(-60, cw_h+60)
    rw = rng.randint(50, 190)
    rh = rng.randint(35, 120)
    col = rng.choice(meadow_palette)
    gdraw.ellipse((rx-rw, ry-rh, rx+rw, ry+rh), fill=col)

ground = ground.filter(ImageFilter.GaussianBlur(radius=14))
gdraw = ImageDraw.Draw(ground)

# Warm cobblestone courtyard paths connecting center Keep (640, 290) to all building zones
road_col = (182, 165, 134)
road_border = (138, 123, 98)
cx, cy = 640, 295

# Outer oval boulevard + radial paths
for w_pad, col in [(26, road_border), (18, road_col)]:
    # Main cross & spokes
    spokes = [
        (240, 210), (1040, 210), (220, 420), (1060, 420),
        (430, 520), (850, 520), (640, 610), (640, 130)
    ]
    for sx, sy in spokes:
        gdraw.line((cx, cy, sx, sy), fill=col, width=w_pad)
    gdraw.ellipse((cx-150-w_pad//2, cy-95-w_pad//2, cx+150+w_pad//2, cy+95+w_pad//2), fill=col)

# Subtle cobble speckles along center plaza
for _ in range(900):
    ang = rng.uniform(0, math.tau)
    rad = rng.uniform(0, 145)
    px_c = int(cx + math.cos(ang)*rad)
    py_c = int(cy + math.sin(ang)*rad*0.62)
    cval = rng.randint(-16, 14)
    gdraw.rectangle((px_c, py_c, px_c+rng.randint(3,7), py_c+rng.randint(2,5)),
                    fill=(178+cval, 161+cval, 131+cval))

# Stone perimeter parapet border (medieval castle walls framing the courtyard)
wall_top = (118, 111, 98)
wall_face = (86, 80, 70)
wall_hi = (146, 138, 122)
# Top wall
gdraw.rectangle((0, 0, cw_w, 34), fill=wall_top)
gdraw.rectangle((0, 34, cw_w, 46), fill=wall_face)
for x in range(0, cw_w, 36):
    gdraw.rectangle((x+4, 0, x+22, 14), fill=wall_hi)
# Side walls
gdraw.rectangle((0, 0, 28, cw_h), fill=wall_top)
gdraw.rectangle((cw_w-28, 0, cw_w, cw_h), fill=wall_top)
# Bottom rampart hint
gdraw.rectangle((0, cw_h-24, cw_w, cw_h), fill=wall_face)

# Decorative treeline clumps near corners
tree_cols = [(64, 88, 46), (76, 102, 52), (52, 74, 38), (92, 114, 58)]
tree_zones = [(70, 90), (120, 75), (1180, 85), (1210, 130), (65, 620), (1200, 610), (85, 310), (1195, 340)]
for tx, ty in tree_zones:
    for _ in range(9):
        ox = tx + rng.randint(-38, 38)
        oy = ty + rng.randint(-28, 28)
        tr = rng.randint(14, 28)
        gdraw.ellipse((ox-tr+4, oy-tr+6, ox+tr+4, oy+tr+6), fill=(48, 62, 34))
        gdraw.ellipse((ox-tr, oy-tr, ox+tr, oy+tr), fill=rng.choice(tree_cols))

# Warm golden hour sunlight gradient & soft vignette
overlay = Image.new("RGBA", (cw_w, cw_h), (0,0,0,0))
odraw = ImageDraw.Draw(overlay)
for r_step in range(18):
    t = r_step / 17.0
    a = int(38 * (1 - t))
    rad = int(120 + t * 520)
    odraw.ellipse((cx-rad, 160-int(rad*0.7), cx+rad, 160+int(rad*0.7)), fill=(255, 224, 152, a//3))

# Edge vignette
for i in range(40):
    a = int((40 - i) * 1.9)
    odraw.rectangle((i*3, i*2, cw_w - i*3, cw_h - i*2), outline=(34, 24, 16, a))

ground = Image.alpha_composite(ground.convert("RGBA"), overlay).convert("RGB")
ground.save(f"{OUT}/bg/castle_courtyard.webp", "WEBP", quality=82, method=6)

# Contact sheet for visual verification in scratch
sheet = Image.new("RGBA", (1280, 512), (56, 72, 46, 255))
items = ["keep","market","farm","barracks","wall","hospital","academy","watchtower","wonder","goldmine"]
for idx, nm in enumerate(items):
    im = Image.open(f"{OUT}/buildings/{nm}.webp").resize((240, 240), Image.Resampling.LANCZOS)
    x = (idx % 5) * 256 + 8
    y = (idx // 5) * 256 + 8
    sheet.paste(im, (x, y), im)
os.makedirs(os.path.join(ART_DIR, "scratch"), exist_ok=True)
sheet.convert("RGB").save(os.path.join(ART_DIR, "scratch/sprites_check.jpg"), quality=88)

# Print asset sizes
total = 0
for root, _, files in os.walk(OUT):
    for f in sorted(files):
        p = os.path.join(root, f)
        sz = os.path.getsize(p)
        total += sz
        print(f"{p}: {sz/1024:.1f} KB")
print(f"TOTAL WebP assets: {total/1024:.1f} KB")
