"""Generate app icons (needs Pillow): python3 scripts/make-icons.py

A lotus on lacquer red: Vietnam's national flower, and the shape of Angkor Wat's towers.
"""
import math
from PIL import Image, ImageDraw

LACQUER, PAPER = (168, 36, 28), (243, 234, 219)


def petal(base, angle_deg, h, w):
    """Pointed petal standing on `base`, tilted by angle (0 = straight up)."""
    a = math.radians(angle_deg)
    left, right = [], []
    for i in range(61):
        t = i / 60
        hw = w * math.sin(math.pi * (0.08 + 0.92 * t)) ** 0.85  # slightly blunt base, sharp tip
        y = -h * t
        right.append((hw, y))
        left.append((-hw, y))
    pts = right + left[::-1]
    bx, by = base
    return [(bx + x * math.cos(a) - y * math.sin(a), by + x * math.sin(a) + y * math.cos(a)) for x, y in pts]


def icon(size, zoom=1.55, path=None):
    s = size * 4  # draw large, downsample for smooth edges
    im = Image.new('RGB', (s, s), LACQUER)
    d = ImageDraw.Draw(im)
    R = s / 2 * zoom  # smaller zoom keeps it inside the maskable / rounded-corner safe zone
    c = s / 2
    small = size <= 48  # favicon: one water line, wider gaps, so it stays readable
    base = (c, c + (0.10 if small else 0.155) * R)  # centres flower + water vertically
    gap = max(2, int(s * (0.03 if small else 0.016)))
    for ang, h, w in [(-62, 0.40, 0.13), (62, 0.40, 0.13), (-31, 0.50, 0.15), (31, 0.50, 0.15), (0, 0.60, 0.17)]:
        d.polygon(petal(base, ang, h * R, w * R), fill=PAPER, outline=LACQUER, width=gap)
    # water
    lw = max(2, int(0.045 * R))
    for dy, half in ([(0.17, 0.40)] if small else [(0.15, 0.40), (0.27, 0.24)]):
        y = base[1] + dy * R
        d.line([(c - half * R, y), (c + half * R, y)], fill=PAPER, width=lw)
        for x in (c - half * R, c + half * R):  # round line ends
            d.ellipse([x - lw / 2, y - lw / 2, x + lw / 2, y + lw / 2], fill=PAPER)
    im.resize((size, size), Image.LANCZOS).save(path)


icon(192, path='public/app-icons/icon-192.png')
icon(512, path='public/app-icons/icon-512.png')
icon(512, zoom=1.3, path='public/app-icons/maskable-512.png')  # Android may crop to a circle
icon(180, zoom=1.45, path='public/app-icons/apple-touch-icon.png')  # iPhone rounds the corners
icon(32, zoom=1.8, path='public/favicon.png')
print('icons written')
