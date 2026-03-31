#!/usr/bin/env python3
"""Recolor Nuna sprites to create Drako: brown fur→black, red armor→blue."""
import os
from PIL import Image
import colorsys

SRC = os.path.join(os.path.dirname(__file__), '..', 'public', 'sprites', 'nuna')
DST = os.path.join(os.path.dirname(__file__), '..', 'public', 'sprites', 'drako')
os.makedirs(DST, exist_ok=True)

def recolor_pixel(r, g, b, a):
    if a == 0:
        return (r, g, b, a)

    h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    h360 = h * 360

    # 1) Outlines / near-black (very low value, low sat) — leave as-is
    if v < 0.12 and s < 0.15:
        return (r, g, b, a)

    # 2) Brown fur (hue 15-50) — darken to near-black, fully desaturate
    #    This is the body — should be BLACK not blue
    if 12 < h360 < 55 and s > 0.10:
        new_v = v * 0.25  # very dark
        new_s = 0.0       # no color — pure dark grey/black
        nr, ng, nb = colorsys.hsv_to_rgb(0, new_s, new_v)
        return (int(nr * 255), int(ng * 255), int(nb * 255), a)

    # 3) Red armor (hue ~0 or 340-360, saturation > 0.25) — shift to blue
    if s > 0.25 and (h360 < 15 or h360 > 335):
        new_h = 215 / 360  # blue
        new_s = min(1.0, s * 1.15)  # slightly more saturated
        new_v = v * 1.05   # slightly brighter to pop
        new_v = min(1.0, new_v)
        nr, ng, nb = colorsys.hsv_to_rgb(new_h, new_s, new_v)
        return (int(nr * 255), int(ng * 255), int(nb * 255), a)

    # 4) Dark reddish transition pixels (hue ~0, low sat 0.08-0.25)
    #    These sit between armor and body — darken them
    if h360 < 15 and 0.08 < s <= 0.30:
        new_v = v * 0.35
        new_s = s * 0.3
        nr, ng, nb = colorsys.hsv_to_rgb(h, new_s, new_v)
        return (int(nr * 255), int(ng * 255), int(nb * 255), a)

    # 5) Everything else — leave unchanged
    return (r, g, b, a)

for fname in os.listdir(SRC):
    if not fname.endswith('.png'):
        continue
    img = Image.open(os.path.join(SRC, fname)).convert('RGBA')
    pixels = img.load()
    w, h = img.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = pixels[x, y]
            pixels[x, y] = recolor_pixel(r, g, b, a)
    out_path = os.path.join(DST, fname)
    img.save(out_path)
    print(f'  ✓ {fname}')

print(f'\nDone! Drako sprites saved to {DST}')
