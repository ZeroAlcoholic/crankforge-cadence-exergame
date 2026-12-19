"""Draws the home-screen icons for the web app manifest (src/web/crankforge.webmanifest).

Run: python scripts/gen-pwa-icons.py
Writes src/web/icons/crankforge-icon-{192,512}.png and crankforge-icon-maskable-512.png.
The maskable icon keeps every mark inside the central 80 % circle, the safe zone a launcher
may crop to; the plain icons use the full square.
"""
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "src" / "web" / "icons"
BG = (11, 17, 32, 255)
CYAN = (56, 189, 248, 255)
GOLD = (251, 191, 36, 255)
RED = (244, 63, 94, 255)
SS = 4  # supersampling factor for smooth edges


def draw(size: int, content_scale: float, rounded: bool) -> Image.Image:
    n = size * SS
    img = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if rounded:
        d.rounded_rectangle([0, 0, n - 1, n - 1], radius=int(n * 0.22), fill=BG)
    else:
        d.rectangle([0, 0, n - 1, n - 1], fill=BG)
    c = n / 2
    r = n * 0.36 * content_scale
    w = max(2, int(n * 0.07 * content_scale))
    # Crank ring: cyan arc with a gold sweep, read as "pedal round and round".
    d.arc([c - r, c - r, c + r, c + r], start=200, end=520, fill=CYAN, width=w)
    d.arc([c - r, c - r, c + r, c + r], start=140, end=200, fill=GOLD, width=w)
    # Forward chevron through the ring: speed / jump.
    h = r * 0.62
    pts = [(c - h * 0.55, c - h), (c + h * 0.75, c), (c - h * 0.55, c + h), (c - h * 0.05, c)]
    d.polygon(pts, fill=GOLD)
    dot = n * 0.05 * content_scale
    d.ellipse([c + r - dot, c - dot, c + r + dot, c + dot], fill=RED)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    draw(192, 1.0, True).save(OUT / "crankforge-icon-192.png")
    draw(512, 1.0, True).save(OUT / "crankforge-icon-512.png")
    draw(512, 0.78, False).save(OUT / "crankforge-icon-maskable-512.png")
    print("wrote", sorted(p.name for p in OUT.glob("*.png")))


if __name__ == "__main__":
    main()
