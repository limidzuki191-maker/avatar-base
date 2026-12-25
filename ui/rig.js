// Drawing the avatar in WebGL2: frame pixel → layer pixel.
// Coordinates: 1080×1440, y down.

import { BOX, Mouth } from './mouth.js';

const W = 1080, H = 1440, STEP = 16, PAD = 224;           // step 8 costs four times more and looks the same

const VERTEX = `#version 300 es
precision highp float; precision highp int;
const float CX = 553., NECK_Y = 620., HEAD_X = .35, HALF_PI = 1.5707963;
in vec2 aPos;
uniform vec4 uView;                      // visible rectangle: x, y, width, height
uniform int uKind;                       // 0 body, 1 neck, 2 everything that moves with the head
uniform int uDepth;                      // 1 bangs, 2 eyes, 3 ears, 4 hair and ribbon, 5 face
uniform bool uRibbon;
uniform float uFY[91];                   // head volume by height, step 16
uniform vec2 uDeg;                       // head turn and nod in degrees
uniform float uRoll, uBreath, uJaw;      // uJaw: how far the chin drops
uniform vec4 uBody;                      // body: turn, tilt (rad), shift, roll (rad)
uniform vec3 uBack[6], uFront[3], uTail;
out vec2 vSrc;

float sm(float a) { a = clamp(a, 0., 1.); return a * a * (3. - 2. * a); }
float fy(float y) { float t = clamp(y / 16., 0., 89.999); int i = int(t); return mix(uFY[i], uFY[i + 1], fract(t)); }
float sideHair(float x) { return sm((abs(x - CX) - 70.) / 80.); }
float bell(float v) { return exp(-v * v); }
// polyline: 0 at n.x, then v.x, v.y, v.z at n.y, n.z, n.w
float bend(float y, vec4 n, vec3 v) {
  return y < n.y ? v.x * clamp((y - n.x) / (n.y - n.x), 0., 1.)
    : y < n.z ? mix(v.x, v.y, (y - n.y) / (n.z - n.y)) : mix(v.y, v.z, clamp((y - n.z) / (n.w - n.z), 0., 1.));
}
float depth(vec2 p) {
  float z = 135. * cos(HALF_PI * clamp(abs(p.x - CX) / 230., 0., 1.)) * fy(p.y), low = 35. * sm((p.y - 200.) / 250.);
  if (uDepth == 1) { float s = sideHair(p.x); return z + 14. * (1. - s) - low * s; }
  if (uDepth == 2) return z + 4.;
  if (uDepth == 3) return z - 18.;
  if (uDepth == 4) return z - low;
  if (uDepth == 5) return z + 26. * bell((p.x - 547.) / 22.) * bell((p.y - 400.) / 35.);
  return z;
}
vec2 turn(vec2 p, vec2 a) {
  float z = depth(p);
  return vec2(z * sin(a.x) - (p.x - CX) * (1. - cos(a.x)), z * sin(a.y) - (p.y - 330.) * (1. - cos(a.y)));
}
vec2 bodyTurn(vec2 p, vec2 a) {
  float u = abs(p.x - CX), k = sm((p.y - 590.) / 130.);
  float collar = 100. * cos(HALF_PI * clamp(u / 115., 0., 1.));
  float chest = 125. * cos(HALF_PI * clamp(u / 400., 0., 1.)) * mix(1., .35, clamp((p.y - 900.) / 540., 0., 1.));
  float z = mix(collar, chest, k);
  return vec2(z * sin(a.x) - (p.x - CX) * (1. - cos(a.x)), z * sin(a.y) * .5);
}
float near(float x, float c) { return bell((x - c) / 65.) + 1e-9 / (1. + abs(x - c)); }
float swayBack(vec2 p) {
  float c[6] = float[6](300., 400., 480., 620., 700., 790.), sum = 0., dx = 0.;
  for (int i = 0; i < 6; i++) { float w = near(p.x, c[i]); sum += w; dx += w * bend(p.y, vec4(330., 480., 630., 780.), uBack[i]); }
  return dx / sum;
}
vec2 sway(vec2 p) {
  vec2 d = vec2(0.);
  if (uDepth == 4) d.x = swayBack(p);
  if (uDepth == 1) {
    float c[3] = float[3](420., 553., 690.), sum = 0., s = sideHair(p.x);
    for (int i = 0; i < 3; i++) { float w = near(p.x, c[i]); sum += w; d.x += w * bend(p.y, vec4(150., 270., 390., 520.), uFront[i]); }
    d.x = mix(d.x / sum, swayBack(p), s);
  }
  if (uRibbon) {
    d.x += bend(p.y, vec4(480., 600., 720., 840.), uTail);
    d.y += uTail.x * .25 * (p.x - 750.) / 120. * (1. - sm((p.y - 360.) / 100.));
  }
  return d;
}
vec2 bodyMove(vec2 p) {
  float k = sm((1440. - p.y) / 820.), a = uBody.w * k, c = cos(a), s = sin(a);
  vec2 r = vec2(p.x - CX, p.y - 1500.);
  return vec2(r.x * c - r.y * s - r.x + uBody.z * k, r.x * s + r.y * c - r.y - 5. * uBreath * sm((1440. - p.y) / 700.));
}
vec2 backmap(vec2 q) {
  vec2 p = q - bodyMove(q - bodyMove(q)), s = p;
  if (uKind == 0) {
    for (int i = 0; i < 3; i++) s = p - bodyTurn(s, uBody.xy);
    return s;
  }
  vec2 head = radians(uDeg);
  float w = uKind == 1 ? clamp((590. - p.y) / 160., 0., 1.) : 1., a = uRoll * w;
  p -= vec2(uDeg.x * HEAD_X * w + CX, uDeg.y * .4 * w + NECK_Y);
  p = s = vec2(CX + p.x * cos(a) + p.y * sin(a), NECK_Y - p.x * sin(a) + p.y * cos(a));
  for (int i = 0; i < 3; i++) {
    if (uKind == 1) {
      float n = clamp((590. - s.y) / 160., 0., 1.);
      vec2 up = vec2(bodyTurn(vec2(s.x, 560.), vec2(head.x, 0.)).x, 14. * sin(head.y));
      s = p - mix(bodyTurn(vec2(s.x, 560.), uBody.xy), up, n);
    } else s = p - turn(s, head) - sway(s);
  }
  s.y -= uJaw * sm((s.y - 462.) / 50.);
  return s;
}
void main() {
  vSrc = backmap(aPos);
  vec2 c = (aPos - uView.xy) / uView.zw * 2. - 1.;
  gl_Position = vec4(c.x, -c.y, 0., 1.);
}`;

const FRAGMENT = `#version 300 es
precision highp float; precision highp int;
in vec2 vSrc;
uniform sampler2D uTex, uMask;           // mask: R face, G bangs, B eye whites
uniform vec4 uBox;                       // layer rectangle: x0, y0, x1, y1
uniform vec3 uMode;                      // mask G weight for lashes showing through; frame scale; 1 = drawing the mask
uniform int uPart;                       // 1 earring, 2 eyebrow, 3 iris, 4 eye white, 5 lashes, 6 hair shadow, 7 chin shadow
uniform vec3 uArg;                       // gaze x and y, or brow shift and skew, or earring angle, or squint; blink
uniform float uC, uLeft, uAwake;         // eye center; 1 = left; how much wider the eye is than usual, and the brow darker
uniform vec4 uEx, uPu, uPlo;
uniform vec3 uPe, uPt, uPg, uShut;
uniform vec2 uLine;
out vec4 color;
const vec3 SHADE = vec3(1. - 204. / 238., 1. - 161. / 207., 1. - 145. / 192.);

float sm(float a) { a = clamp(a, 0., 1.); return a * a * (3. - 2. * a); }
float on(float v) { return clamp(v / 1.5 + .5, 0., 1.); }
float p3(vec4 k, float x) { float t = (x - uC) / 40.; return ((k.x * t + k.y) * t + k.z) * t + k.w; }
float p2(vec3 k, float x) { float t = (x - uC) / 40.; return (k.x * t + k.y) * t + k.z; }
vec2 gx, gy;
vec4 pick(vec2 c) {                      // c is the pixel position in the frame
  c.y = min(c.y, 1439.);
  if (any(lessThan(c, uBox.xy - 1.5)) || any(greaterThan(c, uBox.zw + .5))) return vec4(0.);
  vec2 size = uBox.zw - uBox.xy + 2.;
  return textureGrad(uTex, (c - uBox.xy + 1.5) / size, gx / size, gy / size);
}
void main() {
  gx = dFdx(vSrc) * .65; gy = dFdy(vSrc) * .65;          // a bit sharper than normal minification: closest to the reference, no shimmer
  vec2 c = vSrc - .5;
  if (any(lessThan(c, uBox.xy - 45.)) || any(greaterThan(c, uBox.zw + 45.))) { color = vec4(uPart > 5 ? 1. : 0.); return; }   // far from the layer
  vec4 mask = texelFetch(uMask, ivec2(gl_FragCoord.xy), 0);
  float blink = uArg.z;
  if (uPart >= 3 && uPart <= 5) { float low = p3(uPlo, uC); c.y = low + min(c.y - low, 0.) / (1. + uAwake) + max(c.y - low, 0.); }   // the eye opens upward from the lower lid
  if (uPart == 1) {
    vec2 r = c - vec2((uBox.x + uBox.z) / 2., uBox.y + 5.);
    float a = uArg.x;
    c += (vec2(r.x * cos(a) + r.y * sin(a), r.y * cos(a) - r.x * sin(a)) - r) * sm(r.y / 10.);
  } else if (uPart == 2) {                 // worried brows: the hooked end by the nose bridge rises and straightens, the outer end drops
    float t = (c.x - uBox.x) / (uBox.z - uBox.x);
    t = uLeft > .5 ? t : 1. - t;
    c.y += uArg.x + uArg.y * (8. * exp(-6. * t) + 1. - 6. * t) - blink * 3.;
  } else if (uPart == 3) c -= uArg.xy * vec2(7., 3.);
  if ((uPart == 4 || uPart == 5) && blink + uArg.x > 0.) {
    float n = (c.x * 2. - uEx.x - uEx.y) / (uEx.y - uEx.x), rise = uArg.x * 8. * max(1. - n * n, 0.) * (1. - blink);   // a smile lifts the lower lid in an arc
    float x = c.x, y = c.y, xw = clamp(x, uEx.x, uEx.y), xe = clamp(x, uLine.x, uLine.y);
    float e = p2(uPe, xe), top = p2(uPt, xe), gap = p2(uPg, clamp(x, uLine.x - 8. * uLeft, uLine.y + 8. * (1. - uLeft)));
    float t = clamp((x - uEx.z) / (uEx.w - uEx.z), 0., 1.);
    float d = max(mix(uShut.x, uShut.y, t) + uShut.z * 4. * t * (1. - t) - e, 0.) * blink;
    if (uPart == 4) {
      float u = p3(uPu, xw), line = u - 2. + (e - u + 1.) * min(blink * 4., 1.) + d;
      color = pick(c) * on(y - line) * (1. - sm((blink - .8) / .2));
      if (uArg.x > 0.) color *= on(p3(uPlo, xw) - rise - y);
    } else {
      float shut = sm((blink - .45) / .5), yy = e + (y - d - e) / (1. - .3 * blink);
      float yc = y - 2.5 * blink, ym = top - (y - d - e) * .9;
      color = pick(vec2(x, yy)) * on(yy - gap) * on(e + 2. - yy) * (1. - shut * on(top - yy));
      color += pick(vec2(x, yc)) * on(gap - yc) * (1. - .35 * blink) * (1. - color.a);
      color += pick(vec2(x, y + rise)) * on(y + rise - e - 2.) * (1. - sm((blink - .5) / .4)) * (1. - color.a);
      color += pick(vec2(x, ym)) * on(ym - gap) * on(top - ym) * shut * (1. - color.a);
    }
  } else color = pick(c);
  if (uMode.z > 0.) { color = vec4(color.a); return; }
  if (uPart == 2) color.rgb *= 1. - uAwake * .5;
  if (uPart == 3) color *= mask.b;
  if (uPart == 6) color = vec4(1. - color.a * mask.r * SHADE, 1.);
  if (uPart == 7) color = vec4(1. - color.a * texture(uMask, (gl_FragCoord.xy + vec2(0., 32. * uMode.y)) / vec2(textureSize(uMask, 0))).r * SHADE, 1.);
  if (uMode.x > 0.) color *= max(uMode.x * mask.g, uPart == 2 ? uAwake : 0.);
}`;

const kindOf = (n) => (n === 'body' ? 0 : n === 'neck' ? 1 : 2);
const depthOf = (n) => (/^(front_hair|hair_shadow)$/.test(n) ? 1 : /^(eye|irides)/.test(n) ? 2 : /^ear/.test(n) ? 3
  : /^(back_hair|locks|ribbon)$/.test(n) ? 4 : /^(face|mouth)$/.test(n) ? 5 : 0);
const partOf = (n) => (n.startsWith('earring') ? 1 : n.startsWith('eyebrow') ? 2 : n.startsWith('irides') ? 3
  : n.startsWith('eyewhite') ? 4 : n.startsWith('eyelash') ? 5 : n === 'hair_shadow' ? 6 : 0);
const LASHES = ['eyelash-r', 'eyelash-l', 'eyebrow-r', 'eyebrow-l'];
const RAD = Math.PI / 180;

export class Rig {
  static async load(gl, base) {
    if (!gl) throw new Error('WebGL2 is not available');
    const data = await (await fetch(base + 'rig.json')).json();
    const images = await Promise.all(data.order.map(async (n) => createImageBitmap(
      await (await fetch(`${base}layers/${n}.png`)).blob(), { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' })));
    return new Rig(gl, data, images);
  }

  constructor(gl, data, images) {
    this.gl = gl;
    this.data = data;
    const program = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, text);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(program, s);
    }
    gl.bindAttribLocation(program, 0, 'aPos');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    this.u = {};
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const name = gl.getActiveUniform(program, i).name;
      this.u[name.replace('[0]', '')] = gl.getUniformLocation(program, name);
    }
    gl.uniform1i(this.u.uTex, 0);
    gl.uniform1i(this.u.uMask, 1);
    gl.uniform1fv(this.u.uFY, data.fy);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    this.layers = {};
    data.order.forEach((n, i) => { this.layers[n] = { box: data.layers[n], tex: this.texture(images[i]), ...this.grid(data.layers[n]) }; });
    this.mouth = new Mouth();
    this.layers.mouth = { box: BOX, tex: gl.createTexture(), ...this.grid(BOX) };
    this.mask = { tex: gl.createTexture(), fbo: gl.createFramebuffer(), w: 0, h: 0 };
  }

  texture(image, t = this.gl.createTexture()) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    image.close?.();
    return t;
  }

  // The mesh around a layer is a multiple of STEP from zero: matching hair on different layers bends identically.
  grid([bx0, by0, bx1, by1]) {
    const gl = this.gl, down = (v) => Math.floor(Math.max(v, 0) / STEP) * STEP;
    const x0 = down(bx0 - PAD), y0 = down(by0 - PAD);
    const nx = Math.ceil((Math.min(bx1 + PAD, W) - x0) / STEP), ny = Math.ceil((Math.min(by1 + PAD, H) - y0) / STEP);
    const pos = new Float32Array((nx + 1) * (ny + 1) * 2), index = new Uint16Array(nx * ny * 6);
    for (let j = 0, k = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { pos[k++] = x0 + i * STEP; pos[k++] = y0 + j * STEP; }
    for (let j = 0, k = 0; j < ny; j++) for (let i = 0; i < nx; i++, k += 6) {
      const a = j * (nx + 1) + i, b = a + nx + 1;
      index.set([a, a + 1, b, b, a + 1, b + 1], k);
    }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    return { vao, count: index.length };
  }

  resizeMask(w, h) {
    const gl = this.gl, m = this.mask;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, m.tex);
    if (m.w === w && m.h === h) return;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, m.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, m.tex, 0);
    m.w = w;
    m.h = h;
  }

  layer(n, p, part = partOf(n)) {
    const { gl, u } = this, l = this.layers[n], left = n.endsWith('-l');
    gl.uniform1i(u.uKind, kindOf(n));
    gl.uniform1i(u.uDepth, depthOf(n));
    gl.uniform1i(u.uRibbon, n === 'ribbon' ? 1 : 0);
    gl.uniform1i(u.uPart, part);
    // a layer image has one empty pixel around it, while the mouth image fills its whole rectangle
    n === 'mouth' ? gl.uniform4f(u.uBox, l.box[0] + 1, l.box[1] + 1, l.box[2] - 1, l.box[3] - 1) : gl.uniform4fv(u.uBox, l.box);
    gl.uniform1f(u.uJaw, n === 'face' && p.mouth ? p.mouth.open * 5 : 0);
    if (part === 1) gl.uniform3f(u.uArg, p.ring, 0, 0);
    if (part === 2) gl.uniform3f(u.uArg, p.brow * (left ? 9 : 4) + (p.arch || 0) * (left ? 8 : -4), p.sad || 0, p.blink);
    if (part === 2) { gl.uniform1f(u.uAwake, (p.vivid || 0) * .75); gl.uniform1f(u.uLeft, left ? 1 : 0); }
    if (part === 3) gl.uniform3f(u.uArg, p.gx, p.gy, 0);
    if (part === 4 || part === 5) gl.uniform3f(u.uArg, p.squint || 0, 0, p.blink);
    if (part >= 3 && part <= 5) {
      const e = this.data.eyes[left ? 'l' : 'r'];
      gl.uniform1f(u.uAwake, (p.awake || 0) * .32 * Math.min(1, 40 / (e.plo[3] - e.pu[3])) * (1 - p.blink));   // a big eye opens no wider than a small one; a closed one is always normal
      gl.uniform1f(u.uC, e.c);
      gl.uniform1f(u.uLeft, left ? 1 : 0);
      gl.uniform4fv(u.uEx, e.x.slice(0, 4));
      gl.uniform2fv(u.uLine, e.x.slice(4));
      gl.uniform4fv(u.uPu, e.pu);
      gl.uniform4fv(u.uPlo, e.plo);
      gl.uniform3fv(u.uPe, e.pe);
      gl.uniform3fv(u.uPt, e.pt);
      gl.uniform3fv(u.uPg, e.pg);
      gl.uniform3fv(u.uShut, e.shut);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, l.tex);
    gl.bindVertexArray(l.vao);
    gl.drawElements(gl.TRIANGLES, l.count, gl.UNSIGNED_SHORT, 0);
  }

  // p: head and body angles in degrees, body roll in radians; also p.mouth for mouth.js,
  // p.arch: one brow above the other, p.sad: worried brows, p.vivid: brows darker and visible through bangs, p.squint: smiling eyes, p.awake: wider eyes.
  draw(p, view, bg) {
    const { gl, u } = this, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, scale = h / view.h;
    if (p.mouth && this.mouth.draw(p.mouth)) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      this.texture(this.mouth.canvas, this.layers.mouth.tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }
    this.resizeMask(w, h);
    gl.viewport(0, 0, w, h);
    gl.uniform4f(u.uView, view.x, view.y, view.w, view.h);
    gl.uniform2f(u.uDeg, p.yaw, p.pitch);
    gl.uniform1f(u.uRoll, p.roll * RAD);
    gl.uniform1f(u.uBreath, p.breath);
    gl.uniform4f(u.uBody, p.body_yaw * RAD, p.body_pitch * RAD, p.body_x, p.body_rot);
    gl.uniform3fv(u.uBack, p.back.flat());
    gl.uniform3fv(u.uFront, p.front.flat());
    gl.uniform3fv(u.uTail, p.tail);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.mask.fbo);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);                  // drawing into the mask, so it can't be read right now
    gl.clearColor(0, 0, 0, 0);
    gl.colorMask(true, true, true, true);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.uniform3f(u.uMode, 0, scale, 1);
    gl.colorMask(true, false, false, false);
    this.layer('face', p);
    gl.colorMask(false, true, false, false);
    this.layer('front_hair', p);
    gl.colorMask(false, false, true, false);
    this.layer('eyewhite-r', p);
    this.layer('eyewhite-l', p);
    gl.colorMask(true, true, true, true);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.mask.tex);
    gl.clearColor(...(bg || [0, 0, 0]), bg ? 1 : 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform3f(u.uMode, 0, scale, 0);
    const over = () => gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const shade = () => gl.blendFuncSeparate(gl.ZERO, gl.SRC_COLOR, gl.ZERO, gl.ONE);   // shadow darkens color, leaves alpha alone
    for (const n of this.data.order) {
      n === 'hair_shadow' ? shade() : over();
      this.layer(n, p);
      if (n === 'neck') { shade(); this.layer(n, p, 7); }
      if (n === 'face' && p.mouth) this.layer('mouth', p);
    }
    over();
    gl.uniform3f(u.uMode, .22, scale, 0);                 // lashes and brows show faintly through the bangs; with a strong feeling the brows show clearly
    for (const n of LASHES) this.layer(n, p);
  }
}
