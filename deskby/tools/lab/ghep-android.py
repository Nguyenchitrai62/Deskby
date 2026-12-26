"""Ghép ảnh máy ảo: py tools/lab/ghep-android.py m 1 2 3"""
import sys
from pathlib import Path

from PIL import Image

folder = Path(__file__).parents[2] / "data/lab/anh"
name, *parts = sys.argv[1:]
row = Image.new("RGB", (366 * len(parts), 780), "gray")
for i, part in enumerate(parts):
    row.paste(Image.open(folder / f"and-{name}-{part}.png").convert("RGB").resize((360, 780)), (366 * i, 0))
row.save(folder / "ghep.png")
