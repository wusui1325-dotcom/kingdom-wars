import os, io, json, math, base64, urllib.request
from collections import deque
from concurrent.futures import ThreadPoolExecutor, as_completed
from PIL import Image, ImageFilter

API_KEY = os.environ["ai_sutdio_api_key"]
SCRATCH = "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/b6a0a9aa-7284-429f-9988-48db2445c78f/scratch"
OUT_ICONS = "public/assets/icons"
OUT_BG = "public/assets/bg"
os.makedirs(OUT_ICONS, exist_ok=True)
os.makedirs(OUT_BG, exist_ok=True)

MODEL = "gemini-3.1-flash-image"

STYLE_PORTRAIT = (
    "Hand-painted classical medieval fantasy oil painting game portrait (like Manor Lords, Gwent, and Age of Empires), "
    "warm golden hour painterly lighting, rich natural earthy colors, fine brushwork, centered bust/object composition, "
    "no text, no frame border, no UI, no neon, no cyberpunk."
)

STYLE_ICON = (
    "Single centered hand-painted medieval fantasy strategy game icon painted in classical gouache and oil style, "
    "isolated cleanly in the middle of a pure flat solid uniform pale cream-white background (#FAF6EC) with wide empty margin all around, "
    "rich forged bronze, warm gold, steel, wood and parchment craftsmanship, crisp silhouette, no drop shadow touching edges, "
    "no text, no letters, no border frame, no neon."
)

STYLE_HALL = (
    "Atmospheric wide architectural hand-painted medieval oil painting game scene (like Anno 1800 and Manor Lords), "
    "warm golden daylight streaming through stone arches, serene refined earthy palette, painterly brushwork, soft depth, "
    "no characters blocking center, no text, no UI, no neon."
)

TROOP_JOBS = [
    ("infantry", f"Armored medieval heavy shieldbearer infantryman holding a steel-rimmed crimson kite shield and broadsword, determined stance. {STYLE_PORTRAIT}"),
    ("cavalry", f"Armored medieval heavy knight riding a barded destrier warhorse holding a wooden lance and heraldic shield, warm sunlight. {STYLE_PORTRAIT}"),
    ("archer", f"Medieval royal longbowman in forest-green hood and boiled leather drawing a tall yew longbow with feathered arrow. {STYLE_PORTRAIT}"),
    ("siege", f"Medieval iron-reinforced heavy oak battering ram siege engine with sloped timber roof on spoked iron wheels in warm sunlit courtyard. {STYLE_PORTRAIT}"),
    ("scout", f"Hooded medieval royal scout on a swift dark steed peering through an antique brass spyglass in sunlit forest edge. {STYLE_PORTRAIT}"),
]

ICON_JOBS = [
    ("gold", f"A gleaming stack of embossed antique medieval gold sovereign coins beside a tied leather treasury pouch. {STYLE_ICON}"),
    ("food", f"A golden tied bundle of ripe wheat sheaves resting beside a small rustic woven grain sack. {STYLE_ICON}"),
    ("swords", f"Two crossed medieval steel longswords with ornate antique bronze crossguards and leather hilts. {STYLE_ICON}"),
    ("shield", f"An ornate medieval heater defense shield in forged steel and muted crimson enamel with antique gold trim. {STYLE_ICON}"),
    ("crown", f"An ornate royal medieval hammered gold crown inlaid with subtle deep ruby and sapphire cabochons. {STYLE_ICON}"),
    ("scroll", f"A partially unrolled antique medieval vellum parchment scroll stamped with a crimson wax seal. {STYLE_ICON}"),
    ("mail", f"A neatly folded antique parchment diplomatic letter sealed in the center with a round crimson wax royal crest. {STYLE_ICON}"),
    ("ally", f"Two crossed medieval royal heraldic banners in forest green and royal blue bound together by a golden braided cord. {STYLE_ICON}"),
    ("map", f"A folded antique hand-painted medieval parchment realm map with an antique brass compass resting on it. {STYLE_ICON}"),
    ("castle", f"A carved stone medieval castle keep turret emblem with tiny crimson pennant flag. {STYLE_ICON}"),
    ("sound", f"An ornate curved antique medieval brass hunting and war horn with leather wrapping. {STYLE_ICON}"),
    ("mute", f"An antique medieval brass war horn crossed cleanly by a muted iron bar with crimson wax tie. {STYLE_ICON}"),
]

HALL_JOBS = [
    ("hall_throne", f"Interior of a grand sunlit medieval stone throne hall with tall arched leaded windows, golden sunbeams across flagstones, carved oak throne dais and woven tapestries. {STYLE_HALL}"),
    ("hall_armory", f"Sunlit medieval stone castle armory and enclosed knight training courtyard with oak weapon racks, shields hanging on limestone arches and warm amber forge light. {STYLE_HALL}"),
    ("hall_library", f"Serene medieval royal war academy library and observatory tower with tall oak bookshelves, parchment strategy maps on a long wooden table, and a gleaming brass armillary sphere by a sunlit window. {STYLE_HALL}"),
    ("hall_guild", f"Warm sunlit medieval half-timbered merchant guild hall and stone granary courtyard with burlap grain sacks, golden wheat sheaves, oak casks, and timber colonnade. {STYLE_HALL}"),
]

def remove_light_bg(im, tol=42, feather=20):
    rgba = im.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    corners = [px[3, 3], px[w-4, 3], px[3, h-4], px[w-4, h-4]]
    br = sum(c[0] for c in corners) / 4.0
    bg = sum(c[1] for c in corners) / 4.0
    bb = sum(c[2] for c in corners) / 4.0

    def dist(c):
        return math.sqrt((c[0]-br)**2 + (c[1]-bg)**2 + (c[2]-bb)**2)

    vis = [[False]*w for _ in range(h)]
    bgm = [[False]*w for _ in range(h)]
    q = deque()
    for x in range(w):
        for y in (0, h-1):
            if dist(px[x, y]) < tol + 20:
                vis[y][x] = True; q.append((x, y))
    for y in range(h):
        for x in (0, w-1):
            if not vis[y][x] and dist(px[x, y]) < tol + 20:
                vis[y][x] = True; q.append((x, y))

    while q:
        x, y = q.popleft()
        bgm[y][x] = True
        for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)):
            nx, ny = x+dx, y+dy
            if 0 <= nx < w and 0 <= ny < h and not vis[ny][nx]:
                if dist(px[nx, ny]) < tol:
                    vis[ny][nx] = True; q.append((nx, ny))

    alpha = Image.new("L", (w, h), 255)
    apx = alpha.load()
    for y in range(h):
        for x in range(w):
            if bgm[y][x]:
                apx[x, y] = 0
            else:
                d = dist(px[x, y])
                if d < tol + feather:
                    for dx in (-1,0,1):
                        for dy in (-1,0,1):
                            nx, ny = x+dx, y+dy
                            if 0 <= nx < w and 0 <= ny < h and bgm[ny][nx]:
                                t = max(0.0, min(1.0, (d - tol) / float(feather)))
                                apx[x, y] = int(255 * t)
                                break
    alpha = alpha.filter(ImageFilter.GaussianBlur(radius=0.6))
    rgba.putalpha(alpha)
    bbox = rgba.getbbox()
    if bbox:
        pad = 8
        rgba = rgba.crop((max(0, bbox[0]-pad), max(0, bbox[1]-pad), min(w, bbox[2]+pad), min(h, bbox[3]+pad)))
    sw, sh = rgba.size
    side = max(sw, sh)
    sq = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    sq.paste(rgba, ((side - sw)//2, (side - sh)//2), rgba)
    return sq

def call_gemini_image(prompt, aspect="1:1"):
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent?key={API_KEY}"
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "responseModalities": ["IMAGE"],
            "imageConfig": {"aspectRatio": aspect}
        }
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST"
    )
    with urllib.request.urlopen(req, timeout=90) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    for cand in data.get("candidates", []):
        for part in cand.get("content", {}).get("parts", []):
            if "inlineData" in part:
                return Image.open(io.BytesIO(base64.b64decode(part["inlineData"]["data"])))
    raise RuntimeError(f"No image in response: {json.dumps(data)[:300]}")

def run_job(kind, name, prompt):
    aspect = "16:9" if kind == "hall" else "1:1"
    im = call_gemini_image(prompt, aspect=aspect)
    if kind == "troop":
        out = im.convert("RGB").resize((256, 256), Image.Resampling.LANCZOS)
        p = f"{OUT_ICONS}/{name}.webp"
        out.save(p, "WEBP", quality=86, method=6)
    elif kind == "icon":
        mat = remove_light_bg(im, tol=40, feather=18).resize((128, 128), Image.Resampling.LANCZOS)
        p = f"{OUT_ICONS}/{name}.webp"
        mat.save(p, "WEBP", quality=86, method=6)
    else:
        out = im.convert("RGB").resize((1280, 720), Image.Resampling.LANCZOS)
        p = f"{OUT_BG}/{name}.webp"
        out.save(p, "WEBP", quality=80, method=6)
    return (kind, name, p, round(os.path.getsize(p)/1024, 1))

jobs = (
    [("troop", n, p) for n, p in TROOP_JOBS] +
    [("icon", n, p) for n, p in ICON_JOBS] +
    [("hall", n, p) for n, p in HALL_JOBS]
)

results = []
with ThreadPoolExecutor(max_workers=5) as ex:
    futs = {ex.submit(run_job, k, n, p): (k, n) for k, n, p in jobs}
    for fut in as_completed(futs):
        k, n = futs[fut]
        try:
            res = fut.result()
            results.append(res)
            print(f"OK [{res[0]}] {res[1]} -> {res[2]} ({res[3]} KB)", flush=True)
        except Exception as e:
            print(f"FAIL [{k}] {n}: {e}", flush=True)

# Build contact sheet of all 17 new icons/troops + 4 halls for visual review
sheet = Image.new("RGBA", (1024, 768), (44, 34, 24, 255))
icon_order = ["infantry","cavalry","archer","siege","scout","gold","food","swords","shield","crown","scroll","mail","ally","map","castle","sound","mute"]
for idx, nm in enumerate(icon_order):
    fp = f"{OUT_ICONS}/{nm}.webp"
    if os.path.exists(fp):
        im = Image.open(fp).convert("RGBA").resize((112, 112), Image.Resampling.LANCZOS)
        x = (idx % 6) * 168 + 28
        y = (idx // 6) * 150 + 20
        sheet.paste(im, (x, y), im)
for idx, (nm, _) in enumerate(HALL_JOBS):
    fp = f"{OUT_BG}/{nm}.webp"
    if os.path.exists(fp):
        im = Image.open(fp).convert("RGBA").resize((240, 135), Image.Resampling.LANCZOS)
        sheet.paste(im, (16 + idx * 250, 580), im)
sheet.convert("RGB").save(os.path.join(SCRATCH, "all_new_art_check.jpg"), quality=88)
print(f"Completed {len(results)}/{len(jobs)} art assets!")
