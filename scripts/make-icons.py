# Draws the app icons (public/icon-*.png): a mown pitch with the centre circle and the app's yellow line.
# Usage: python3 scripts/make-icons.py
from PIL import Image, ImageDraw

GREEN, STRIPE, WHITE, YELLOW = (11, 93, 59), (17, 104, 67), (255, 255, 255), (242, 194, 0)

def icon(size, maskable=False):
    s = size * 4  # draw large, then downsample for smooth edges
    im = Image.new("RGB", (s, s), GREEN)
    d = ImageDraw.Draw(im)
    band = s // 8
    for i in range(0, 8, 2):
        d.rectangle([i * band, 0, (i + 1) * band - 1, s], fill=STRIPE)
    pad = s * (0.2 if maskable else 0.12)  # maskable icons keep the drawing inside the safe zone
    c = s / 2
    r = (s / 2 - pad) * 0.62
    w = max(4, s // 26)
    d.line([pad, c, s - pad, c], fill=WHITE, width=w)
    d.ellipse([c - r, c - r, c + r, c + r], outline=WHITE, width=w)
    d.ellipse([c - w * 1.4, c - w * 1.4, c + w * 1.4, c + w * 1.4], fill=WHITE)
    d.rectangle([pad, s - pad - w * 2.2, s - pad, s - pad], fill=YELLOW)
    return im.resize((size, size), Image.LANCZOS)

for n in (192, 512):
    icon(n).save(f"public/icon-{n}.png", optimize=True)
icon(512, maskable=True).save("public/icon-maskable-512.png", optimize=True)
icon(180).save("public/apple-touch-icon.png", optimize=True)
print("ok")
