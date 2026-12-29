import os, json, base64, urllib.request
from PIL import Image
import io

API_KEY = os.environ["ai_sutdio_api_key"]
ART_DIR = "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/b6a0a9aa-7284-429f-9988-48db2445c78f/scratch"
os.makedirs(ART_DIR, exist_ok=True)
os.makedirs("public/assets/terrain", exist_ok=True)

prompt = (
    "A single continuous top-down bird's-eye view hand-painted medieval fantasy strategy game world map continent "
    "(in the exact classical painterly style of Lords Mobile, Civilization VI, and Manor Lords). "
    "Expansive, calm, sunlit emerald green meadows and warm golden rolling plains across the main playable territory so castles can sit cleanly on open land. "
    "Graceful winding sapphire-blue rivers meandering softly through the valleys with subtle sandy banks. "
    "Natural clusters of painterly pine and oak woodland groves and majestic rocky mountain ridges framing the outer corners and borders, leaving broad open fertile plains throughout the middle. "
    "At the exact dead center of the map, an ancient circular carved stone sanctuary plaza clearing surrounded by sunlit grass. "
    "Warm golden hour atmospheric lighting, refined gouache and oil painting brushwork, rich natural color harmony, calm uncluttered composition. "
    "Strictly NO castles, NO buildings, NO towns, NO roads with labels, NO text, NO letters, NO grid lines, NO UI, NO borders, NO neon."
)

url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-3-pro-image:generateContent?key={API_KEY}"
payload = {
    "contents": [{"parts": [{"text": prompt}]}],
    "generationConfig": {
        "responseModalities": ["IMAGE"],
        "imageConfig": {
            "aspectRatio": "1:1",
            "imageSize": "2K"
        }
    }
}

req = urllib.request.Request(
    url,
    data=json.dumps(payload).encode("utf-8"),
    headers={"Content-Type": "application/json"},
    method="POST"
)
with urllib.request.urlopen(req, timeout=120) as resp:
    data = json.loads(resp.read().decode("utf-8"))

img_bytes = None
for cand in data.get("candidates", []):
    for part in cand.get("content", {}).get("parts", []):
        if "inlineData" in part:
            img_bytes = base64.b64decode(part["inlineData"]["data"])
            break

if not img_bytes:
    raise RuntimeError(f"No image returned: {json.dumps(data)[:400]}")

im = Image.open(io.BytesIO(img_bytes)).convert("RGB")
print("Generated world continent raw size:", im.size)
# Save crisp 1600x1600 WebP (fast on weak mobile ~260KB while razor sharp across 32x32 map!)
im_1600 = im.resize((1600, 1600), Image.Resampling.LANCZOS)
im_1600.save("public/assets/terrain/world_continent.webp", "WEBP", quality=82, method=6)
im.resize((960, 960), Image.Resampling.LANCZOS).save(os.path.join(ART_DIR, "world_continent_preview.jpg"), quality=88)
print("Saved public/assets/terrain/world_continent.webp:", round(os.path.getsize("public/assets/terrain/world_continent.webp") / 1024, 1), "KB")
