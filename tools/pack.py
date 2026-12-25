# Ставит персонажа в программу: character/*.png (слои на общем холсте 1080×1440) → ui/layers, ui/rig.json, icons/icon.ico.
# Как рисовать слои: docs/character.md. После запуска программу надо собрать заново.
import io
import json
import struct
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

APP = Path(__file__).resolve().parent.parent
W, H = 1080, 1440
ORDER = ("back_hair", "neck", "body", "ribbon", "locks", "ears-r", "ears-l", "earring-r", "earring-l", "face", "hair_shadow",
         "eyewhite-r", "irides-r", "eyewhite-l", "irides-l", "eyelash-r", "eyelash-l", "eyebrow-r", "eyebrow-l", "front_hair")   # снизу вверх
MAY_SKIP = {"back_hair", "neck", "body", "ribbon", "locks", "ears-r", "ears-l", "earring-r", "earring-l", "hair_shadow"}
EYES = {"r": (468, 336), "l": (632, 336)}                  # здесь программа ждёт глаза
CHIN = 527


def load():
    layers, wrong = {}, []
    for name in ORDER:
        file = APP / f"character/{name}.png"
        if not file.exists():
            if name not in MAY_SKIP:
                wrong.append(f"нет слоя {name}.png, без него лицо не оживёт")
            continue
        image = Image.open(file).convert("RGBA")
        if image.size != (W, H):
            wrong.append(f"{name}.png размером {image.width}×{image.height}, а нужен весь холст {W}×{H}")
        elif image.getchannel("A").getextrema()[1] > 8:
            layers[name] = np.asarray(image)
        elif name not in MAY_SKIP:
            wrong.append(f"{name}.png пустой")
    if wrong:
        raise SystemExit("Персонаж не готов:\n- " + "\n- ".join(wrong))
    return layers


def box(a):
    ys, xs = np.nonzero(a[..., 3] > 8)
    return [int(v) for v in (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)]


def eye(side, white, lash):
    """Кривые века по рисунку белка и ресниц: по ним глаз моргает, щурится и раскрывается. t = (x − середина глаза) / 40."""
    solid = white[..., 3] > 128
    xs = np.nonzero(solid.sum(0) > 2)[0]
    if not len(xs):
        raise SystemExit(f"eyewhite-{side}: белок глаза слишком прозрачный или маленький")
    c = (xs[0] + xs[-1]) / 2
    t = lambda x: (np.asarray(x) - c) / 40
    up = np.polyfit(t(xs), solid[:, xs].argmax(0), 3)
    low = np.polyfit(t(xs), H - solid[::-1, xs].argmax(0), 3)
    x0, _, x1, _ = box(lash)
    found = []                                             # столбец, низ и верх линии ресниц, просвет под складкой века
    for x in range(max(xs[0], x0), min(xs[-1] + 1, x1)):
        a, b = np.polyval(up, t(x)), np.polyval(low, t(x))
        if b - a < 12:                                     # в уголках верхняя и нижняя линии слиты
            continue
        ys = np.nonzero(lash[:, x, 3] > 128)[0]
        ys = ys[ys < (a + b) / 2]
        runs = np.split(ys, np.nonzero(np.diff(ys) > 1)[0] + 1)
        if len(runs[-1]) >= 4:
            found.append((x, runs[-1][-1] + 1, runs[-1][0], (runs[-2][-1] + runs[-1][0]) / 2 if len(runs) > 1 else runs[-1][0] - 5))
    if len(found) < 12:
        raise SystemExit(f"eyelash-{side}: не вижу линии верхних ресниц. Она должна лежать по верхнему краю белка и быть не тоньше 4 точек")
    x, bottom, top, gap = map(np.array, zip(*found))
    edge, upper, fold = (np.polyfit(t(x), v, 2) for v in (bottom, top, gap))
    # закрытое веко: пологая дуга по нижнему веку, внешний уголок опускается вместе с ней
    a, b = np.polyval(edge, t(x[0])), np.polyval(edge, t(x[-1]))
    outer, inner = (a, b) if side == "r" else (b, a)
    outer = (outer + inner) / 2 + 3
    a, b = (outer, inner) if side == "r" else (inner, outer)
    sag = np.polyval(low, t((x0 + x1 - 1) / 2)) + 1 - (a + b) / 2
    return dict(c=float(c), x=[float(v) for v in (xs[0], xs[-1], x0, x1 - 1, x[0], x[-1])], pu=list(up), plo=list(low),
                pe=list(edge), pt=list(upper), pg=list(fold), shut=[float(a), float(b), float(sag)])


def volume():
    """Объём головы по высоте: у глаз полный, к шее и макушке сходит. Через каждые 16 точек."""
    v = np.interp(np.arange(-40, H + 41), [30, 120, 250, 420, 525, 600, 700, 800], [.45, .75, 1, 1, .92, .5, .2, .1])
    return [round(float(x), 5) for x in np.convolve(v, np.ones(61) / 61, "same")[40:-40][::16]]


def icon(layers):
    whole = Image.new("RGBA", (W, H))
    for name, a in layers.items():
        if name != "hair_shadow":
            whole.alpha_composite(Image.fromarray(a))
    ImageDraw.Draw(whole).arc((524, 428, 578, 462), 25, 155, (122, 68, 60, 255), 4)
    face, disc = whole.crop((338, 90, 762, 514)).resize((256, 256), Image.LANCZOS), Image.new("L", (1024, 1024), 0)
    ImageDraw.Draw(disc).ellipse((8, 8, 1016, 1016), fill=255)
    back = Image.new("RGBA", (256, 256), (236, 238, 246, 255))
    back.alpha_composite(face)
    back.putalpha(disc.resize((256, 256), Image.LANCZOS))
    buf = io.BytesIO()
    back.save(buf, "ICO", sizes=[(s, s) for s in (16, 24, 32, 48, 64, 256)], bitmap_format="bmp")
    b = bytearray(buf.getvalue())
    n = struct.unpack_from("<H", b, 4)[0]
    rows = sorted((bytes(b[6 + 16 * i:22 + 16 * i]) for i in range(n)), key=lambda r: r[0] != 64)   # Tauri берёт первую запись: пусть будет крупная
    b[6:6 + 16 * n] = b"".join(rows)
    (APP / "icons").mkdir(exist_ok=True)
    (APP / "icons/icon.ico").write_bytes(b)


def main():
    layers = load()
    boxes = {name: box(a) for name, a in layers.items()}
    eyes = {s: eye(s, layers[f"eyewhite-{s}"], layers[f"eyelash-{s}"]) for s in "rl"}
    out = APP / "ui/layers"
    out.mkdir(parents=True, exist_ok=True)
    for name in ORDER:
        (out / f"{name}.png").unlink(missing_ok=True)
    for name, a in layers.items():
        x0, y0, x1, y1 = boxes[name]
        c = np.pad(a[y0:y1, x0:x1], ((1, 1), (1, 1), (0, 0)))
        if y1 == H:                                        # у нижнего края кадра не подмешивать прозрачность
            c[-1] = c[-2]
        Image.fromarray(c).save(out / f"{name}.png", optimize=True)
    data = dict(order=list(layers), layers=boxes, fy=volume(), eyes=eyes)
    (APP / "ui/rig.json").write_text(json.dumps(data), "utf-8")
    icon(layers)
    print(f"Готово: слоёв {len(layers)}, {sum(p.stat().st_size for p in out.glob('*.png')) // 1024} КБ. Теперь соберите программу: cargo build --release")
    for s, (x, y) in EYES.items():
        x0, y0, x1, y1 = boxes[f"eyewhite-{s}"]
        if abs((x0 + x1) / 2 - x) > 25 or abs((y0 + y1) / 2 - y) > 25:
            print(f"Внимание: глаз eyewhite-{s} стоит в ({(x0 + x1) // 2}, {(y0 + y1) // 2}), а программа ждёт около ({x}, {y}).")
    if abs(boxes["face"][3] - CHIN) > 20:
        print(f"Внимание: подбородок на высоте {boxes['face'][3]}, а программа ждёт около {CHIN}: рот может встать не на место.")


if __name__ == "__main__":
    main()
