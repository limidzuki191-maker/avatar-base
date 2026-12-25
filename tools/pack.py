# Puts the character into the program: character/*.png (layers on a shared 1080×1440 canvas) → ui/layers, ui/rig.json, icons/icon.ico.
# How to draw the layers: docs/character.md. Rebuild the program after running this.
import io
import json
import struct
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

APP = Path(__file__).resolve().parent.parent
W, H = 1080, 1440
ORDER = ("back_hair", "neck", "body", "ribbon", "locks", "ears-r", "ears-l", "earring-r", "earring-l", "face", "hair_shadow",
         "eyewhite-r", "irides-r", "eyewhite-l", "irides-l", "eyelash-r", "eyelash-l", "eyebrow-r", "eyebrow-l", "front_hair")   # bottom to top
MAY_SKIP = {"back_hair", "neck", "body", "ribbon", "locks", "ears-r", "ears-l", "earring-r", "earring-l", "hair_shadow"}
EYES = {"r": (468, 336), "l": (632, 336)}                  # where the program expects the eyes
CHIN = 527


def load():
    layers, wrong = {}, []
    for name in ORDER:
        file = APP / f"character/{name}.png"
        if not file.exists():
            if name not in MAY_SKIP:
                wrong.append(f"missing layer {name}.png; the face cannot come alive without it")
            continue
        image = Image.open(file).convert("RGBA")
        if image.size != (W, H):
            wrong.append(f"{name}.png is {image.width}×{image.height}, but it must be the full {W}×{H} canvas")
        elif image.getchannel("A").getextrema()[1] > 8:
            layers[name] = np.asarray(image)
        elif name not in MAY_SKIP:
            wrong.append(f"{name}.png is empty")
    if wrong:
        raise SystemExit("The character is not ready:\n- " + "\n- ".join(wrong))
    return layers


def box(a):
    ys, xs = np.nonzero(a[..., 3] > 8)
    return [int(v) for v in (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)]


def eye(side, white, lash):
    """Eyelid curves from the eye white and lash drawings; they drive blinking, squinting and widening. t = (x − eye center) / 40."""
    solid = white[..., 3] > 128
    xs = np.nonzero(solid.sum(0) > 2)[0]
    if not len(xs):
        raise SystemExit(f"eyewhite-{side}: the eye white is too transparent or too small")
    c = (xs[0] + xs[-1]) / 2
    t = lambda x: (np.asarray(x) - c) / 40
    up = np.polyfit(t(xs), solid[:, xs].argmax(0), 3)
    low = np.polyfit(t(xs), H - solid[::-1, xs].argmax(0), 3)
    x0, _, x1, _ = box(lash)
    found = []                                             # column, bottom and top of the lash line, gap under the eyelid crease
    for x in range(max(xs[0], x0), min(xs[-1] + 1, x1)):
        a, b = np.polyval(up, t(x)), np.polyval(low, t(x))
        if b - a < 12:                                     # upper and lower lines merge at the corners
            continue
        ys = np.nonzero(lash[:, x, 3] > 128)[0]
        ys = ys[ys < (a + b) / 2]
        runs = np.split(ys, np.nonzero(np.diff(ys) > 1)[0] + 1)
        if len(runs[-1]) >= 4:
            found.append((x, runs[-1][-1] + 1, runs[-1][0], (runs[-2][-1] + runs[-1][0]) / 2 if len(runs) > 1 else runs[-1][0] - 5))
    if len(found) < 12:
        raise SystemExit(f"eyelash-{side}: no upper lash line found. It must follow the top edge of the eye white and be at least 4 pixels thick")
    x, bottom, top, gap = map(np.array, zip(*found))
    edge, upper, fold = (np.polyfit(t(x), v, 2) for v in (bottom, top, gap))
    # closed lid: a shallow arc along the lower lid; the outer corner drops with it
    a, b = np.polyval(edge, t(x[0])), np.polyval(edge, t(x[-1]))
    outer, inner = (a, b) if side == "r" else (b, a)
    outer = (outer + inner) / 2 + 3
    a, b = (outer, inner) if side == "r" else (inner, outer)
    sag = np.polyval(low, t((x0 + x1 - 1) / 2)) + 1 - (a + b) / 2
    return dict(c=float(c), x=[float(v) for v in (xs[0], xs[-1], x0, x1 - 1, x[0], x[-1])], pu=list(up), plo=list(low),
                pe=list(edge), pt=list(upper), pg=list(fold), shut=[float(a), float(b), float(sag)])


def volume():
    """Head volume by height: full at the eyes, fading toward the neck and crown. One value every 16 pixels."""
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
    rows = sorted((bytes(b[6 + 16 * i:22 + 16 * i]) for i in range(n)), key=lambda r: r[0] != 64)   # Tauri takes the first entry, so make it a large one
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
        if y1 == H:                                        # don't blend in transparency at the bottom edge of the frame
            c[-1] = c[-2]
        Image.fromarray(c).save(out / f"{name}.png", optimize=True)
    data = dict(order=list(layers), layers=boxes, fy=volume(), eyes=eyes)
    (APP / "ui/rig.json").write_text(json.dumps(data), "utf-8")
    icon(layers)
    print(f"Done: {len(layers)} layers, {sum(p.stat().st_size for p in out.glob('*.png')) // 1024} KB. Now build the program: cargo build --release")
    for s, (x, y) in EYES.items():
        x0, y0, x1, y1 = boxes[f"eyewhite-{s}"]
        if abs((x0 + x1) / 2 - x) > 25 or abs((y0 + y1) / 2 - y) > 25:
            print(f"Warning: eye eyewhite-{s} is at ({(x0 + x1) // 2}, {(y0 + y1) // 2}), but the program expects about ({x}, {y}).")
    if abs(boxes["face"][3] - CHIN) > 20:
        print(f"Warning: the chin is at height {boxes['face'][3]}, but the program expects about {CHIN}: the mouth may be misplaced.")


if __name__ == "__main__":
    main()
