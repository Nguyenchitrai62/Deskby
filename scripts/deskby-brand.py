"""Vẽ bộ icon của app Deskby từ một hình gốc: py -3.12 scripts/deskby-brand.py. Hình này cũng nằm trong paseo-logo.tsx."""
import math
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).parents[1]
OUT = ROOT / "packages/app/assets/images/deskby"
DESKTOP = ROOT / "deskby-desktop"
GREEN, DARK, WHITE = (32, 116, 74), (17, 24, 21), (255, 255, 255)


def ring():
    """Chữ D là bong bóng chat: nửa vòng tròn tâm (342, 330) bán kính 202, đuôi ở góc trái dưới."""
    arc = [(342 + 202 * math.cos(math.radians(a)), 330 + 202 * math.sin(math.radians(a))) for a in range(-90, 91)]
    return [(180, 589), (180, 128), *arc, (245, 532), (180, 589)]


def bezier(p, a, b, q, n=40):
    return [tuple((1 - t) ** 3 * p[k] + 3 * (1 - t) ** 2 * t * a[k] + 3 * (1 - t) * t * t * b[k] + t**3 * q[k] for k in (0, 1)) for t in (i / n for i in range(n + 1))]


def spark():
    """Ngôi sao bốn cánh ở giữa: agent."""
    top, right, bottom, left = (350, 230), (450, 330), (350, 430), (250, 330)
    return [*bezier(top, (358, 302), (378, 322), right), *bezier(right, (378, 338), (358, 358), bottom), *bezier(bottom, (342, 358), (322, 338), left), *bezier(left, (322, 322), (342, 302), top)]


def mark(size, scale, color, dy=0.0):
    """Hình nét trên nền trong suốt; `scale`: hình chiếm bao nhiêu phần của ảnh."""
    s = 4
    im = Image.new("RGBA", (size * s, size * s), (*color, 0))
    d = ImageDraw.Draw(im)
    k = size * s * scale / 520
    at = lambda p: (size * s / 2 + (p[0] - 362) * k, size * s / 2 + (p[1] - 358 + dy) * k)
    w = 50 * k
    pts = [at(p) for p in ring()]
    d.line(pts, fill=(*color, 255), width=round(w), joint="curve")
    for x, y in pts:
        d.ellipse((x - w / 2, y - w / 2, x + w / 2, y + w / 2), fill=(*color, 255))
    d.polygon([at(p) for p in spark()], fill=(*color, 255))
    return im.resize((size, size), Image.LANCZOS)


def on(color, size, scale, radius=0.0):
    s = 4
    base = Image.new("RGBA", (size * s, size * s), (0, 0, 0, 0))
    ImageDraw.Draw(base).rounded_rectangle((0, 0, size * s - 1, size * s - 1), radius=size * s * radius, fill=(*color, 255))
    base = base.resize((size, size), Image.LANCZOS)
    base.alpha_composite(mark(size, scale, WHITE))
    return base


OUT.mkdir(parents=True, exist_ok=True)
DESKTOP.mkdir(parents=True, exist_ok=True)
on(GREEN, 1024, 0.6).convert("RGB").save(OUT / "icon.png")
mark(1024, 0.42, WHITE).save(OUT / "android-foreground.png")
mark(1024, 0.42, WHITE).save(OUT / "android-monochrome.png")
mark(1024, 0.7, GREEN).save(OUT / "splash.png")
mark(96, 0.86, WHITE).save(OUT / "notification.png")
on(GREEN, 48, 0.66, 0.22).save(OUT / "favicon.png")
big = on(GREEN, 512, 0.62, 0.22)
big.save(DESKTOP / "icon.png")
big.save(DESKTOP / "icon.ico", sizes=[(n, n) for n in (16, 24, 32, 48, 64, 128, 256)])
print("xong", OUT, DESKTOP)
