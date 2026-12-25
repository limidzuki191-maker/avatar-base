# Показывает, как персонаж выглядит с каждым чувством, когда моргает и говорит: python tools/faces.py лист.png
# Считает то же, что программа: ui/life.js, talk.js, rig.js. Удобно, чтобы проверить своего персонажа без сборки.
import sys
from io import BytesIO
from PIL import Image, ImageDraw, ImageFont
from page import run

FACES = {"rest": "Покой", "blink": "Моргает", "voice": "Говорит", "joy": "Радость",
         "care": "Сочувствие", "wow": "Удивление", "sly": "Насмешка", "doubt": "Сомнение"}
SCRIPT = """
  const { Rig } = await import('/rig.js'), { Life } = await import('/life.js');
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 600;
  const rig = await Rig.load(canvas.getContext('webgl2', { antialias: false }), '/');
  for (const name of data) {
    let seed = 7;
    const life = new Life(() => (seed = seed * 16807 % 2147483647) / 2147483647);
    if (!['rest', 'blink', 'voice'].includes(name)) life.talk.show(name);
    let p;
    for (let i = 0; i < 150; i++) { if (name === 'voice') life.say([.75, .3, 1]); p = life.step(1 / 60, null); }
    rig.draw({ ...p, blink: name === 'blink' ? 1 : 0 }, { x: 290, y: 60, w: 520, h: 520 }, [.925, .933, .965]);
    await send(name, await new Promise((ready) => canvas.toBlob(ready)));
  }"""
SIDE, LINE, COLS = 300, 36, 4

got = run(SCRIPT, list(FACES))
sheet = Image.new("RGB", (COLS * SIDE, -(-len(FACES) // COLS) * (SIDE + LINE)), (255, 255, 255))
draw, font = ImageDraw.Draw(sheet), ImageFont.truetype("segoeui.ttf", 21)
for i, (name, title) in enumerate(FACES.items()):
    x, y = i % COLS * SIDE, i // COLS * (SIDE + LINE)
    sheet.paste(Image.open(BytesIO(got[name])).convert("RGB").resize((SIDE - 8, SIDE - 8), Image.LANCZOS), (x + 4, y + 4))
    draw.text((x + SIDE / 2, y + SIDE + 12), title, font=font, fill=(40, 42, 60), anchor="mm")
sheet.save(sys.argv[1])
print(sys.argv[1], sheet.size)
