"""Ghép các ảnh chụp thành một hàng để xem một lần: py tools/lab/ghep.py xin 1 2 3 4 5"""
import sys
from pathlib import Path

from PIL import Image

folder = Path(__file__).parents[2] / "data/lab/anh"
name, *parts = sys.argv[1:]
row = Image.new("RGB", (480 * len(parts), 1022), "white")
for i, part in enumerate(parts):
    row.paste(Image.open(folder / f"dt-{name}-{part}.png").convert("RGB").resize((472, 1022)), (480 * i, 0))
row.save(folder / "ghep.png")
