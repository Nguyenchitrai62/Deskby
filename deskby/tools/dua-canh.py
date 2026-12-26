"""Nén tranh đã vẽ vào app: py tools/dua-canh.py"""
from pathlib import Path

from PIL import Image

src = Path(__file__).parents[1] / "data/canh-ai"
dst = Path(__file__).resolve().parents[2] / "packages/app/assets/scenes"
for f in sorted(src.glob("*-*.jpg")):
    image = Image.open(f).convert("RGB")
    out = dst / f"{f.stem}.webp"
    image.save(out, quality=84, method=6)
    print(out.name, image.size, out.stat().st_size // 1024, "KB")
