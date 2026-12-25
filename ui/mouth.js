// The avatar's mouth: drawn with curves, same coordinates as the 1080×1440 drawing.
// open 0…1; wide −1 narrow (O, U) … 1 wide (I, E); smile −1…1 corners down or up; smirk: one corner higher (smirk) or, if negative, lower (unconvinced).

export const BOX = [496, 426, 606, 506];
const K = 3, CX = 551, N = 48;
// Mouth colors. Change these for a different skin tone.
const LIP = '224,172,156', LOWER = '228,172,155', FOLD = '196,146,129', EDGE = '118,72,63', INSIDE = ['#3b1b1e', '#743f40'], TONGUE = '196,104,98', SHINE = '218,134,124';
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const mix = (a, b, t) => a + (b - a) * clamp(t, 0, 1);
// lip line color from middle to corner: in the middle it almost melts into the lip
const INK = [[0, 202, 155, 140], [.3, 142, 103, 94], [.62, 105, 71, 60], [.95, 55, 32, 27], [1, 55, 32, 27]];

function ink(t, dark) {
  const i = INK.findIndex((k) => k[0] >= t), b = INK[Math.max(i, 1)], a = INK[Math.max(i, 1) - 1], k = (t - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map((j) => Math.round(mix(mix(a[j], b[j], k), [0, 62, 35, 30][j], dark)));
}

export class Mouth {
  constructor() {
    this.canvas = new OffscreenCanvas((BOX[2] - BOX[0]) * K, (BOX[3] - BOX[1]) * K);
    this.c = this.canvas.getContext('2d');
    this.key = '';
  }

  // Returns true if the picture changed.
  draw({ open, wide, smile, smirk = 0 }) {
    const key = [open, wide, smile, smirk].map((v) => Math.round(v * 60)).join();
    if (key === this.key) return false;
    this.key = key;
    const { c } = this, narrow = Math.max(-wide, 0), broad = Math.max(wide, 0);
    const half = 32 * (1 + .13 * broad + .1 * Math.max(smile, 0) - .5 * narrow) * (1 - .14 * open);
    const up = 454.5 - open * (5.5 - 2.5 * broad + 3 * narrow) + .6 * smile, low = 454.6 + open * (26 - 7 * broad) + .6 * smile;
    // corners: high on a wide mouth, mid-height for O and U so it makes an oval, not a scoop
    const corner = mix(451.8 - 4.6 * smile + 3 * open * (1 - .6 * broad), mix(up, low, .4), narrow * 1.5 * clamp(open * 6, 0, 1));
    // lip edge: t from −1 (left corner) to 1; a narrow mouth has rounder edges
    const edge = (t, y, power) => corner + (y - corner) * (1 - Math.abs(t) ** power) ** (1 / (1.35 + .5 * narrow + .35 * open));
    const line = (y, power, shift = 0) => Array.from({ length: N + 1 }, (_, i) => {
      const t = -Math.cos(Math.PI * i / N);
      return [CX + half * t, edge(t, y, power) + shift - smirk * (1 + .6 * open) * (2.2 * t + 2.2 * Math.max(t, 0) ** 2), Math.abs(t)];
    });
    const top = line(up, 2.4 + broad), bottom = line(low, 2.1 + .5 * broad);
    const trace = (pts, first = true) => pts.forEach(([x, y], i) => (first && !i ? c.moveTo(x, y) : c.lineTo(x, y)));
    const stroke = (pts, width, color) => {                 // line of varying width and color
      for (let i = 0; i < pts.length - 1; i++) {
        const t = (pts[i][2] + pts[i + 1][2]) / 2;
        c.strokeStyle = color(t);
        c.lineWidth = width(t);
        c.beginPath();
        c.moveTo(pts[i][0], pts[i][1]);
        c.lineTo(pts[i + 1][0], pts[i + 1][1]);
        c.stroke();
      }
    };
    const blob = (x, y, rx, ry, rgb, alpha) => {            // soft spot
      c.save();
      c.translate(x, y);
      c.scale(rx, ry);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, `rgba(${rgb},${alpha})`);
      g.addColorStop(.55, `rgba(${rgb},${alpha * .75})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      c.fillStyle = g;
      c.fillRect(-1, -1, 2, 2);
      c.restore();
    };

    c.setTransform(K, 0, 0, K, 0, 0);
    c.clearRect(0, 0, BOX[2] - BOX[0], BOX[3] - BOX[1]);
    c.translate(-BOX[0], -BOX[1]);
    c.lineCap = c.lineJoin = 'round';
    blob(CX, up - 1, half * .5, 4, LIP, .45);
    const under = low + 13.4 - 4 * open;                    // crease under the lower lip; the lip tint narrows toward it
    for (const [k, w] of [[.2, .66], [.45, .5], [.7, .36]]) blob(CX, mix(low, under, k), half * w, 4.2, LOWER, .42 + .16 * Math.min(open * 2, 1));
    blob(CX, under + .4, half * .34, 1.7, FOLD, .6);

    if (open > .02) {
      c.save();
      c.beginPath();
      trace(top);
      trace(bottom.slice().reverse(), false);
      c.closePath();
      const g = c.createLinearGradient(0, up, 0, low);
      g.addColorStop(0, INSIDE[0]);
      g.addColorStop(1, INSIDE[1]);
      c.fillStyle = g;
      c.fill();
      c.clip();
      const tall = low - up;
      if (tall > 5) {                                      // tongue
        blob(CX, low + 1, half * .7, tall * .5, TONGUE, .95);
        blob(CX, low - tall * .12, half * .34, tall * .2, SHINE, .5);
      }
      const teeth = Math.min(tall * .42, 5.6) * clamp(1 - narrow * 2.2, 0, 1);
      if (teeth > .6) {
        c.beginPath();
        trace(top);
        trace(line(up, 2.4 + broad, teeth).reverse(), false);
        c.closePath();
        const side = c.createLinearGradient(CX - half, 0, CX + half, 0);   // teeth fade into shadow toward the corners
        for (const [at, color] of [[0, '#b99a92'], [.25, '#eadbd2'], [.5, '#f3e7df'], [.75, '#eadbd2'], [1, '#b99a92']]) side.addColorStop(at, color);
        c.fillStyle = side;
        c.fill();
        c.beginPath();                                     // lip shadow on the teeth
        trace(line(up, 2.4 + broad, 1.4));
        c.lineWidth = 1.8;
        c.strokeStyle = 'rgba(120,70,66,.3)';
        c.stroke();
      }
      c.restore();
      stroke(bottom, (t) => mix(1.5, .9, t), () => `rgba(${EDGE},${clamp(open * 7, 0, .95)})`);
    }
    const dark = clamp(open * 3, 0, .8);                    // the line thickens toward the corners, but the very tip stays sharp
    stroke(top, (t) => mix(1.3, 2.7, t ** 1.4) * mix(1, .3, (t - .88) / .12) - .3 * dark, (t) => `rgb(${ink(t, dark)})`);
    return true;
  }
}
