#!/usr/bin/env python3
"""Recolor mobile launcher PNGs from Buzz yellow to Eitan Medical green (#79B82A)."""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

EITAN_GREEN = (0x79, 0xB8, 0x2A)


def rgb_to_hsv(r: float, g: float, b: float) -> tuple[float, float, float]:
    r, g, b = r / 255.0, g / 255.0, b / 255.0
    mx = max(r, g, b)
    mn = min(r, g, b)
    diff = mx - mn
    if diff == 0:
        h = 0.0
    elif mx == r:
        h = (60 * ((g - b) / diff) + 360) % 360
    elif mx == g:
        h = (60 * ((b - r) / diff) + 120) % 360
    else:
        h = (60 * ((r - g) / diff) + 240) % 360
    s = 0.0 if mx == 0 else diff / mx
    v = mx
    return h, s, v


def hsv_to_rgb(h: float, s: float, v: float) -> tuple[int, int, int]:
    c = v * s
    h_prime = h / 60.0
    x = c * (1 - abs(h_prime % 2 - 1))
    if 0 <= h_prime < 1:
        r1, g1, b1 = c, x, 0
    elif 1 <= h_prime < 2:
        r1, g1, b1 = x, c, 0
    elif 2 <= h_prime < 3:
        r1, g1, b1 = 0, c, x
    elif 3 <= h_prime < 4:
        r1, g1, b1 = 0, x, c
    elif 4 <= h_prime < 5:
        r1, g1, b1 = x, 0, c
    else:
        r1, g1, b1 = c, 0, x
    m = v - c
    return (
        int(round((r1 + m) * 255)),
        int(round((g1 + m) * 255)),
        int(round((b1 + m) * 255)),
    )


def recolor_pixel(r: int, g: int, b: int, a: int) -> tuple[int, int, int, int]:
    if a == 0:
        return r, g, b, a

    h, s, v = rgb_to_hsv(r, g, b)

    if v < 0.22 or (s < 0.18 and v < 0.45):
        return r, g, b, a

    if 25 <= h <= 75 and s >= 0.25:
        target_h, target_s, _ = rgb_to_hsv(*EITAN_GREEN)
        new_r, new_g, new_b = hsv_to_rgb(target_h, min(1.0, s * 1.05), v)
        return new_r, new_g, new_b, a

    if h <= 85 and s >= 0.15 and v >= 0.35:
        target_h, _, _ = rgb_to_hsv(*EITAN_GREEN)
        new_r, new_g, new_b = hsv_to_rgb(target_h, min(1.0, s), v)
        return new_r, new_g, new_b, a

    return r, g, b, a


def recolor_png(path: Path) -> None:
    image = Image.open(path).convert("RGBA")
    pixels = image.load()
    width, height = image.size
    for y in range(height):
        for x in range(width):
            pixels[x, y] = recolor_pixel(*pixels[x, y])
    image.save(path, format="PNG", optimize=True)
    print(f"Recolored {path}")


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    mobile = root / "mobile"
    patterns = [
        "android/app/src/main/res/mipmap-*/ic_launcher*.png",
        "android/app/src/main/res/mipmap-*/launch_image.png",
        "ios/Runner/Assets.xcassets/AppIcon.appiconset/*.png",
    ]
    count = 0
    for pattern in patterns:
        for path in sorted(mobile.glob(pattern)):
            recolor_png(path)
            count += 1
    print(f"Done: {count} PNGs")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
