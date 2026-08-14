#!/usr/bin/env python3
"""Generate a crisp Retina DMG background for Eitan-Buzz (non-admin install)."""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

# Logical Finder window size (matches tauri.conf.json dmg.windowSize).
# Render at 2× so the artwork stays sharp on Retina displays.
SCALE = 2
WIDTH = 660 * SCALE
HEIGHT = 532 * SCALE

EITAN = (0x79, 0xB8, 0x2A)
EITAN_DARK = (0x4E, 0x7A, 0x1C)
EITAN_DEEP = (0x2F, 0x4A, 0x12)
WHITE = (255, 255, 255)
INK = (28, 42, 18)
MUTED = (90, 110, 70)
CARD = (255, 255, 255)


def load_font(size: int, bold: bool = False) -> ImageFont.ImageFont:
    scaled = size * SCALE
    candidates = [
        (
            "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
            if bold
            else "/System/Library/Fonts/Supplemental/Arial.ttf"
        ),
        "/System/Library/Fonts/Helvetica.ttc",
        "/Library/Fonts/Arial.ttf",
    ]
    for path in candidates:
        try:
            return ImageFont.truetype(path, size=scaled)
        except OSError:
            continue
    return ImageFont.load_default()


def s(value: int) -> int:
    return value * SCALE


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    output = root / "desktop" / "src-tauri" / "icons" / "dmg-background.png"

    image = Image.new("RGB", (WIDTH, HEIGHT), EITAN_DARK)
    draw = ImageDraw.Draw(image)

    # Soft diagonal-ish vertical gradient.
    for y in range(HEIGHT):
        t = y / max(HEIGHT - 1, 1)
        r = int(EITAN[0] * (1 - t) + EITAN_DEEP[0] * t)
        g = int(EITAN[1] * (1 - t) + EITAN_DEEP[1] * t)
        b = int(EITAN[2] * (1 - t) + EITAN_DEEP[2] * t)
        draw.line([(0, y), (WIDTH, y)], fill=(r, g, b))

    # Subtle vignette circles.
    overlay = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    odraw = ImageDraw.Draw(overlay)
    odraw.ellipse(
        (-s(80), -s(120), s(320), s(280)),
        fill=(255, 255, 255, 28),
    )
    odraw.ellipse(
        (WIDTH - s(360), HEIGHT - s(300), WIDTH + s(80), HEIGHT + s(80)),
        fill=(0, 0, 0, 35),
    )
    image = Image.alpha_composite(image.convert("RGBA"), overlay).convert("RGB")
    draw = ImageDraw.Draw(image)

    # Hero card
    card = (s(40), s(28), WIDTH - s(40), s(210))
    shadow = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(shadow)
    sdraw.rounded_rectangle(
        (card[0], card[1] + s(6), card[2], card[3] + s(6)),
        radius=s(22),
        fill=(0, 0, 0, 45),
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=s(8)))
    image = Image.alpha_composite(image.convert("RGBA"), shadow).convert("RGB")
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle(card, radius=s(22), fill=CARD)

    title = load_font(40, bold=True)
    subtitle = load_font(18)
    step = load_font(16, bold=True)
    tiny = load_font(13)

    draw.text((WIDTH // 2, s(70)), "Eitan-Buzz", font=title, fill=INK, anchor="mm")
    draw.text(
        (WIDTH // 2, s(112)),
        "Eitan Medical",
        font=subtitle,
        fill=EITAN_DARK,
        anchor="mm",
    )
    draw.text(
        (WIDTH // 2, s(152)),
        "Drag the app onto Install  —  or double-click Install",
        font=step,
        fill=INK,
        anchor="mm",
    )
    draw.text(
        (WIDTH // 2, s(182)),
        "Installs to Home → Applications  ·  no admin password",
        font=tiny,
        fill=MUTED,
        anchor="mm",
    )

    # Flow labels above icon slots (app left @191, install right @469 in logical px)
    label = load_font(14, bold=True)
    draw.text((s(191), s(250)), "1. App", font=label, fill=WHITE, anchor="mm")
    draw.text((s(469), s(250)), "2. Install", font=label, fill=WHITE, anchor="mm")

    # Arrow between slots
    y = s(300)
    x0, x1 = s(250), s(410)
    draw.line([(x0, y), (x1, y)], fill=WHITE, width=s(4))
    draw.polygon(
        [(x1, y), (x1 - s(14), y - s(10)), (x1 - s(14), y + s(10))],
        fill=WHITE,
    )
    draw.text(
        (WIDTH // 2, s(328)),
        "drag here →",
        font=tiny,
        fill=(240, 248, 230),
        anchor="mm",
    )

    draw.text(
        (WIDTH // 2, s(490)),
        "First launch: Right-click → Open if macOS blocks the app",
        font=tiny,
        fill=(230, 240, 220),
        anchor="mm",
    )

    # Keep a 1× copy for tooling that expects window size pixels, but Finder on
    # Retina wants the 2× bitmap (create-dmg / Tauri stretch to window).
    image.save(output, format="PNG", optimize=True)
    print(f"Wrote DMG background: {output} ({image.size[0]}x{image.size[1]})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
