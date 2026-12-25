# Splits an SVG drawing into separate character layers: python tools/svg.py character/sample.svg → PNGs next to the drawing.
# Top-level SVG groups are named after layers (<g id="face">), shared parts go in <defs>. Then run tools/pack.py.
import sys
from io import BytesIO
from pathlib import Path
from PIL import Image
from page import run

SCRIPT = """
  const all = new DOMParser().parseFromString(data, 'image/svg+xml').documentElement;
  for (const { id } of all.querySelectorAll(':scope > g')) {
    const one = all.cloneNode(true), image = new Image(), canvas = new OffscreenCanvas(1080, 1440);
    for (const g of one.querySelectorAll(':scope > g')) if (g.id !== id) g.remove();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(one));
    await image.decode();
    canvas.getContext('2d').drawImage(image, 0, 0, 1080, 1440);
    await send(id, await canvas.convertToBlob());
  }"""

source = Path(sys.argv[1])
for name, png in run(SCRIPT, source.read_text("utf-8")).items():
    Image.open(BytesIO(png)).save(source.parent / f"{name}.png", optimize=True)
    print(name)
