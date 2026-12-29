import os

os.makedirs("public/assets/icons", exist_ok=True)

DEFS_BASE = """
<defs>
  <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#f6dc8a"/>
    <stop offset="48%" stop-color="#c99635"/>
    <stop offset="100%" stop-color="#7c5215"/>
  </linearGradient>
  <linearGradient id="steel" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#e5e8ec"/>
    <stop offset="50%" stop-color="#9aa3ad"/>
    <stop offset="100%" stop-color="#4e555e"/>
  </linearGradient>
  <linearGradient id="crimson" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#b9382e"/>
    <stop offset="100%" stop-color="#641812"/>
  </linearGradient>
  <linearGradient id="wood" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#9e6d3e"/>
    <stop offset="100%" stop-color="#4f3117"/>
  </linearGradient>
  <radialGradient id="medallion" cx="35%" cy="30%" r="70%">
    <stop offset="0%" stop-color="#4e3824"/>
    <stop offset="75%" stop-color="#291c12"/>
    <stop offset="100%" stop-color="#19110a"/>
  </radialGradient>
  <linearGradient id="parch" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stop-color="#f3e5c4"/>
    <stop offset="100%" stop-color="#c8ad7c"/>
  </linearGradient>
</defs>
"""

def medallion_wrap(inner):
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
{DEFS_BASE}
<circle cx="48" cy="48" r="45" fill="url(#gold)" stroke="#2c1c0c" stroke-width="2.5"/>
<circle cx="48" cy="48" r="40" fill="url(#medallion)" stroke="#5c3e1b" stroke-width="1.5"/>
<circle cx="48" cy="48" r="36" fill="none" stroke="#c99635" stroke-opacity="0.35" stroke-width="1" stroke-dasharray="3 3"/>
{inner}
</svg>"""

def simple_wrap(inner, vb="0 0 64 64"):
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">
{DEFS_BASE}
{inner}
</svg>"""

icons = {
    "infantry": medallion_wrap("""
      <!-- Broadsword behind shield -->
      <path d="M62 18 L68 24 L36 62 L30 56 Z" fill="url(#steel)" stroke="#1b140d" stroke-width="1.8"/>
      <path d="M25 53 L39 67 L35 71 L21 57 Z" fill="url(#gold)" stroke="#1b140d" stroke-width="1.6"/>
      <path d="M28 62 L21 71 L25 75 L34 66 Z" fill="url(#wood)" stroke="#1b140d" stroke-width="1.5"/>
      <!-- Heavy Heater Shield -->
      <path d="M30 24 L66 24 L66 47 C66 62 56 72 48 77 C40 72 30 62 30 47 Z" fill="url(#crimson)" stroke="url(#gold)" stroke-width="3.5"/>
      <path d="M48 26 L48 74 M32 45 L64 45" stroke="url(#gold)" stroke-width="3"/>
      <circle cx="48" cy="45" r="5.5" fill="url(#steel)" stroke="#2c1c0c" stroke-width="1.6"/>
      <circle cx="35" cy="29" r="1.6" fill="#f6dc8a"/>
      <circle cx="61" cy="29" r="1.6" fill="#f6dc8a"/>
    """),

    "cavalry": medallion_wrap("""
      <!-- Jousting Lance -->
      <path d="M20 72 L76 16 L79 19 L23 75 Z" fill="url(#wood)" stroke="#1b140d" stroke-width="1.4"/>
      <polygon points="73,19 83,13 77,23" fill="url(#steel)" stroke="#1b140d" stroke-width="1.3"/>
      <path d="M60 28 L72 28 L66 36 Z" fill="url(#crimson)" stroke="#1b140d" stroke-width="1"/>
      <!-- Armored Warhorse Head -->
      <path d="M30 70 C30 58 34 48 39 42 C36 37 36 28 43 22 L47 29 C54 27 61 31 64 38 L68 50 C65 55 59 56 54 53 L50 48 C48 55 51 62 56 70 Z" fill="url(#steel)" stroke="#1b140d" stroke-width="2.2" stroke-linejoin="round"/>
      <!-- Gold Chamfron Armor Trim -->
      <path d="M45 28 L57 34 L63 48 L56 49 L49 38 Z" fill="url(#gold)" stroke="#2c1c0c" stroke-width="1.4"/>
      <circle cx="52" cy="36" r="2.2" fill="#1a120b"/>
      <path d="M34 45 C28 49 27 59 31 66" fill="none" stroke="url(#crimson)" stroke-width="4" stroke-linecap="round"/>
    """),

    "archer": medallion_wrap("""
      <!-- Curved Yew Longbow -->
      <path d="M34 18 C62 24 68 48 62 72 C56 78 40 78 34 78" fill="none" stroke="url(#wood)" stroke-width="5.5" stroke-linecap="round"/>
      <path d="M34 18 C62 24 68 48 62 72 C56 78 40 78 34 78" fill="none" stroke="#2c1c0c" stroke-width="1.5"/>
      <!-- Bowstring -->
      <path d="M34 20 L24 48 L36 76" fill="none" stroke="#e9dec3" stroke-width="1.8"/>
      <!-- Nocked Arrow -->
      <line x1="22" y1="48" x2="73" y2="48" stroke="url(#wood)" stroke-width="3.2"/>
      <polygon points="79,48 67,42 70,48 67,54" fill="url(#steel)" stroke="#1b140d" stroke-width="1.3"/>
      <!-- Crimson Fletching -->
      <polygon points="22,48 31,42 35,42 28,48 35,54 31,54" fill="url(#crimson)" stroke="#1b140d" stroke-width="1"/>
      <!-- Grip -->
      <rect x="61" y="43" width="6" height="10" rx="2" fill="url(#gold)" stroke="#1b140d" stroke-width="1.2"/>
    """),

    "siege": medallion_wrap("""
      <!-- Sloped Timber Roof -->
      <polygon points="20,44 48,22 76,44 70,48 48,30 26,48" fill="url(#wood)" stroke="#1b140d" stroke-width="2"/>
      <rect x="26" y="42" width="44" height="22" fill="#5e3b1c" stroke="#1b140d" stroke-width="2"/>
      <!-- Iron-banded Battering Ram Beam -->
      <rect x="16" y="48" width="56" height="11" rx="2" fill="url(#wood)" stroke="#1b140d" stroke-width="1.8"/>
      <path d="M68 45 L81 51 L81 57 L68 62 Z" fill="url(#steel)" stroke="#1b140d" stroke-width="1.8"/>
      <rect x="34" y="48" width="5" height="11" fill="url(#steel)"/>
      <rect x="52" y="48" width="5" height="11" fill="url(#steel)"/>
      <!-- Heavy Spoked Wheels -->
      <circle cx="33" cy="68" r="9.5" fill="url(#wood)" stroke="url(#steel)" stroke-width="3"/>
      <circle cx="33" cy="68" r="2.5" fill="url(#gold)"/>
      <circle cx="62" cy="68" r="9.5" fill="url(#wood)" stroke="url(#steel)" stroke-width="3"/>
      <circle cx="62" cy="68" r="2.5" fill="url(#gold)"/>
    """),

    "scout": medallion_wrap("""
      <!-- Compass Rose Backdrop -->
      <polygon points="48,15 52,44 48,48 44,44" fill="url(#gold)" opacity="0.55"/>
      <polygon points="48,81 52,52 48,48 44,52" fill="url(#gold)" opacity="0.45"/>
      <polygon points="15,48 44,44 48,48 44,52" fill="url(#gold)" opacity="0.45"/>
      <polygon points="81,48 52,44 48,48 52,52" fill="url(#gold)" opacity="0.55"/>
      <!-- Brass Spyglass -->
      <g transform="rotate(-32 48 48)">
        <rect x="16" y="42" width="24" height="12" rx="2" fill="url(#wood)" stroke="#1b140d" stroke-width="1.8"/>
        <rect x="40" y="43.5" width="18" height="9" fill="url(#gold)" stroke="#1b140d" stroke-width="1.6"/>
        <rect x="58" y="45" width="16" height="6" rx="1.5" fill="url(#steel)" stroke="#1b140d" stroke-width="1.5"/>
        <rect x="14" y="41" width="5" height="14" rx="1" fill="url(#gold)" stroke="#1b140d" stroke-width="1.5"/>
        <ellipse cx="75" cy="48" rx="2.5" ry="4.5" fill="#9bc2d4" stroke="#1b140d" stroke-width="1.2"/>
      </g>
    """),

    "gold": simple_wrap("""
      <ellipse cx="26" cy="46" rx="18" ry="8" fill="url(#gold)" stroke="#3d2409" stroke-width="2.2"/>
      <ellipse cx="26" cy="40" rx="18" ry="8" fill="url(#gold)" stroke="#3d2409" stroke-width="2.2"/>
      <circle cx="38" cy="28" r="18" fill="url(#gold)" stroke="#3d2409" stroke-width="2.4"/>
      <circle cx="38" cy="28" r="13.5" fill="none" stroke="#fff0b5" stroke-opacity="0.7" stroke-width="1.5"/>
      <polygon points="38,18 41,25 48,25 42.5,29.5 44.5,36 38,32 31.5,36 33.5,29.5 28,25 35,25" fill="#fff0b5" stroke="#6c450f" stroke-width="1.2"/>
    """),

    "food": simple_wrap("""
      <!-- Golden Wheat Sheaf -->
      <path d="M32 56 L32 14" stroke="#8b5a19" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M24 54 C20 38 18 26 22 14" fill="none" stroke="#a66f22" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M40 54 C44 38 46 26 42 14" fill="none" stroke="#a66f22" stroke-width="2.6" stroke-linecap="round"/>
      <!-- Grains -->
      <ellipse cx="32" cy="14" rx="4.2" ry="7" fill="url(#gold)" stroke="#4c2e09" stroke-width="1.4"/>
      <ellipse cx="24" cy="22" rx="4" ry="6.5" transform="rotate(-24 24 22)" fill="url(#gold)" stroke="#4c2e09" stroke-width="1.4"/>
      <ellipse cx="40" cy="22" rx="4" ry="6.5" transform="rotate(24 40 22)" fill="url(#gold)" stroke="#4c2e09" stroke-width="1.4"/>
      <ellipse cx="22" cy="33" rx="4" ry="6.5" transform="rotate(-28 22 33)" fill="url(#gold)" stroke="#4c2e09" stroke-width="1.4"/>
      <ellipse cx="42" cy="33" rx="4" ry="6.5" transform="rotate(28 42 33)" fill="url(#gold)" stroke="#4c2e09" stroke-width="1.4"/>
      <ellipse cx="32" cy="26" rx="4.2" ry="6.5" fill="url(#gold)" stroke="#4c2e09" stroke-width="1.4"/>
      <!-- Red Ribbon Tie -->
      <rect x="20" y="42" width="24" height="6" rx="2.5" fill="url(#crimson)" stroke="#2c120d" stroke-width="1.6"/>
    """),

    "shield": simple_wrap("""
      <path d="M12 10 L52 10 L52 32 C52 46 41 55 32 59 C23 55 12 46 12 32 Z" fill="url(#steel)" stroke="url(#gold)" stroke-width="3.5"/>
      <path d="M18 16 L46 16 L46 31 C46 41 38 48 32 52 C26 48 18 41 18 31 Z" fill="url(#crimson)" stroke="#2c160c" stroke-width="1.5"/>
      <path d="M32 18 L32 50 M20 31 L44 31" stroke="url(#gold)" stroke-width="3"/>
    """),

    "crown": simple_wrap("""
      <path d="M8 46 L12 20 L24 32 L32 14 L40 32 L52 20 L56 46 Z" fill="url(#gold)" stroke="#3b2308" stroke-width="2.4" stroke-linejoin="round"/>
      <rect x="10" y="44" width="44" height="9" rx="2.5" fill="url(#crimson)" stroke="url(#gold)" stroke-width="2.2"/>
      <circle cx="32" cy="48.5" r="3" fill="#f6dc8a"/>
      <circle cx="20" cy="48.5" r="2.2" fill="#f6dc8a"/>
      <circle cx="44" cy="48.5" r="2.2" fill="#f6dc8a"/>
      <circle cx="32" cy="13" r="3" fill="#f6dc8a" stroke="#3b2308" stroke-width="1.2"/>
      <circle cx="12" cy="19" r="2.5" fill="#f6dc8a" stroke="#3b2308" stroke-width="1.2"/>
      <circle cx="52" cy="19" r="2.5" fill="#f6dc8a" stroke="#3b2308" stroke-width="1.2"/>
    """),

    "swords": simple_wrap("""
      <path d="M12 10 L18 10 L50 42 L44 48 Z" fill="url(#steel)" stroke="#22170e" stroke-width="1.8"/>
      <path d="M52 10 L46 10 L14 42 L20 48 Z" fill="url(#steel)" stroke="#22170e" stroke-width="1.8"/>
      <path d="M38 46 L52 32 L56 36 L42 50 Z" fill="url(#gold)" stroke="#22170e" stroke-width="1.6"/>
      <path d="M26 46 L12 32 L8 36 L22 50 Z" fill="url(#gold)" stroke="#22170e" stroke-width="1.6"/>
      <path d="M46 46 L54 54 L50 58 L42 50 Z" fill="url(#wood)" stroke="#22170e" stroke-width="1.5"/>
      <path d="M18 46 L10 54 L14 58 L22 50 Z" fill="url(#wood)" stroke="#22170e" stroke-width="1.5"/>
    """),

    "scroll": simple_wrap("""
      <rect x="14" y="10" width="36" height="44" rx="4" fill="url(#parch)" stroke="#4f3318" stroke-width="2.2"/>
      <rect x="10" y="8" width="44" height="8" rx="4" fill="url(#gold)" stroke="#3b2308" stroke-width="1.8"/>
      <rect x="10" y="48" width="44" height="8" rx="4" fill="url(#gold)" stroke="#3b2308" stroke-width="1.8"/>
      <line x1="21" y1="24" x2="43" y2="24" stroke="#5b3b1e" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="21" y1="31" x2="43" y2="31" stroke="#5b3b1e" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="21" y1="38" x2="34" y2="38" stroke="#5b3b1e" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="43" cy="40" r="6" fill="url(#crimson)" stroke="#3b110d" stroke-width="1.5"/>
    """),

    "mail": simple_wrap("""
      <rect x="8" y="14" width="48" height="36" rx="4" fill="url(#parch)" stroke="#4f3318" stroke-width="2.4"/>
      <polyline points="10,16 32,35 54,16" fill="none" stroke="#6c4924" stroke-width="2.4" stroke-linejoin="round"/>
      <circle cx="32" cy="34" r="7" fill="url(#crimson)" stroke="#3b110d" stroke-width="1.8"/>
      <circle cx="32" cy="34" r="3" fill="none" stroke="#f3c58b" stroke-width="1.2"/>
    """),

    "ally": simple_wrap("""
      <path d="M14 10 L32 10 L32 42 L23 52 L14 42 Z" fill="#2d6346" stroke="url(#gold)" stroke-width="2.4"/>
      <path d="M32 10 L50 10 L50 42 L41 52 L32 42 Z" fill="#2b4f7c" stroke="url(#gold)" stroke-width="2.4"/>
      <circle cx="32" cy="30" r="9" fill="url(#gold)" stroke="#3b2308" stroke-width="2"/>
      <path d="M27 30 L31 34 L38 26" fill="none" stroke="#2c1c0c" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
    """),

    "map": simple_wrap("""
      <polygon points="8,14 24,10 40,14 56,10 56,50 40,54 24,50 8,54" fill="url(#parch)" stroke="#4f3318" stroke-width="2.4" stroke-linejoin="round"/>
      <line x1="24" y1="10" x2="24" y2="50" stroke="#7d5932" stroke-width="1.6"/>
      <line x1="40" y1="14" x2="40" y2="54" stroke="#7d5932" stroke-width="1.6"/>
      <polygon points="32,20 35,30 44,32 35,34 32,44 29,34 20,32 29,30" fill="url(#crimson)" stroke="#3b110d" stroke-width="1.2"/>
    """),

    "castle": simple_wrap("""
      <path d="M12 54 L12 20 L19 20 L19 26 L26 26 L26 14 L38 14 L38 26 L45 26 L45 20 L52 20 L52 54 Z" fill="url(#steel)" stroke="#2c1c0c" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M25 54 L25 39 C25 34 39 34 39 39 L39 54 Z" fill="url(#wood)" stroke="#2c1c0c" stroke-width="2"/>
      <rect x="29" y="21" width="6" height="8" rx="3" fill="#2c1c0c"/>
      <line x1="32" y1="14" x2="32" y2="6" stroke="url(#gold)" stroke-width="2.2"/>
      <polygon points="32,6 44,9.5 32,13" fill="url(#crimson)"/>
    """),

    "sound": simple_wrap("""
      <path d="M12 26 L24 26 L38 14 L38 50 L24 38 L12 38 Z" fill="url(#gold)" stroke="#3b2308" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M44 23 C50 28 50 36 44 41" fill="none" stroke="url(#gold)" stroke-width="3" stroke-linecap="round"/>
      <path d="M50 17 C59 25 59 39 50 47" fill="none" stroke="url(#gold)" stroke-width="3" stroke-linecap="round"/>
    """),

    "mute": simple_wrap("""
      <path d="M12 26 L24 26 L38 14 L38 50 L24 38 L12 38 Z" fill="url(#steel)" stroke="#2c1c0c" stroke-width="2.2" stroke-linejoin="round"/>
      <line x1="44" y1="24" x2="56" y2="40" stroke="url(#crimson)" stroke-width="4" stroke-linecap="round"/>
      <line x1="56" y1="24" x2="44" y2="40" stroke="url(#crimson)" stroke-width="4" stroke-linecap="round"/>
    """),
}

for name, svg in icons.items():
    with open(f"public/assets/icons/{name}.svg", "w", encoding="utf-8") as f:
        f.write(svg.strip())

print(f"Generated {len(icons)} bespoke medieval heraldic SVG icons.")
