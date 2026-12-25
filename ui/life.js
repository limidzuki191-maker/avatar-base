// The avatar's idle life: where it looks, when it blinks, how body, hair, ribbon and earrings follow the head.
// Springs and physics are computed on the fly. Test: tools/life.test.mjs.

import { Talk } from './talk.js';

const DT = 1 / 120, RAD = Math.PI / 180;
const EYES = { x: 547, y: 333 }, FAR = 900;                // eyes in the drawing and the "distance" to the screen, same units
const BLINK = [0, .35, .85, 1, 1, .92, .68, .4, .19, .06, 0];   // closes fast, opens softly; 1/30 s steps
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);

class Spring {
  constructor(hz, damping) {
    const w = 2 * Math.PI * hz;
    Object.assign(this, { k: w * w, c: 2 * damping * w, pos: 0, vel: 0 });
  }

  to(target) {
    this.vel += (this.k * (target - this.pos) - this.c * this.vel) * DT;
    this.pos += this.vel * DT;
    return this.pos;
  }
}

// Three nodes of a strand: the lower the node, the softer and later it reacts to head motion.
class Chain {
  constructor(hz, damping, gain, limit) {
    this.nodes = [1.35, 1.1, .9].map((f) => new Spring(hz * f, damping));
    this.gain = gain;
    this.limit = limit;
  }

  at(k, x) {
    return this.limit * (k + 1.3) / 3.3 * Math.tanh((this.nodes[k].to(x) - x) * this.gain / this.limit);
  }
}

export class Life {
  constructor(random = Math.random) {
    this.random = random;
    this.t = this.left = 0;
    this.s = {
      yaw: new Spring(1.5, .62), pitch: new Spring(1.6, .6), roll: new Spring(1.2, .65),
      gx: new Spring(6, .8), gy: new Spring(6, .8), brow: new Spring(3, .6), smile: new Spring(1.5, .8), open: new Spring(11, .9), wide: new Spring(9, .9),
      nod: new Spring(1.9, .62), arch: new Spring(3, .65), squint: new Spring(1.8, .9), awake: new Spring(3, .8), smirk: new Spring(1.6, .85), sad: new Spring(1.8, .85), vivid: new Spring(1.8, .95),
      body_yaw: new Spring(.9, .75), body_pitch: new Spring(.9, .75), body_x: new Spring(.9, .75), body_rot: new Spring(.9, .75),
      hang: new Spring(.9, .45), ring: new Spring(2, .09),
    };
    this.back = [[1, .2], [1.3, .25], [1.45, .28], [1.2, .22], [1.1, .18], [1.35, .2]].map(([hz, d]) => new Chain(hz, d + .12, .9, 30));
    this.front = [1.6, 1.85, 1.7].map((hz) => new Chain(hz, .4, .45, 8));
    this.tail = new Chain(1, .3, .8, 18);
    this.p = {
      yaw: 0, pitch: 0, roll: 0, gx: 0, gy: 0, brow: 0, arch: 0, sad: 0, vivid: 0, squint: 0, awake: 0, blink: 0, breath: 0, ring: 0, body_yaw: 0, body_pitch: 0, body_x: 0, body_rot: 0,
      mouth: { open: 0, wide: 0, smile: 0, smirk: 0 },
      back: Array.from({ length: 6 }, () => [0, 0, 0]), front: Array.from({ length: 3 }, () => [0, 0, 0]), tail: [0, 0, 0],
    };
    this.mouse = null;
    this.moved = -99;                                      // when the mouse last moved
    this.aim = [0, 0];                                     // where the eyes look: sideways and down, degrees
    this.goal = [0, 0];                                    // where the head decided to turn
    this.head = [0, 0];                                    // the same, but lagging
    this.dart = [0, 0];                                    // tiny eye darts
    this.mood = 'user';                                    // mouse | user | aside
    this.tilt = this.lift = 0;
    this.next = { look: 1, dart: 1, tilt: 3, brow: 14, blink: 1.6, lift: 0 };
    this.blinked = this.said = -9;
    this.voice = [0, 0, 0];
    this.talk = new Talk(random);
    this.sly = 0;                                          // a sly eyebrow at rest, now and then
  }

  // Mouth shape from the voice: open, width, loudness (src/voice.rs).
  say(v) {
    this.voice = v;
    this.said = this.t;
    this.talk.voice(v);
  }

  // Head and eyes are nearly still: the window can redraw less often.
  get calm() {
    const { yaw, pitch, roll, gx, gy } = this.s;
    return !this.p.blink && this.p.mouth.open < .02 && Math.abs(yaw.vel) + Math.abs(pitch.vel) + Math.abs(roll.vel) + Math.abs(this.s.nod.vel) < 3 && Math.abs(gx.vel) + Math.abs(gy.vel) < .8;
  }

  between(a, b) { return a + (b - a) * this.random(); }

  wave(cycles, phase = 0) { return Math.sin(2 * Math.PI * cycles * this.t / 10 + phase); }

  // look is the mouse in drawing coordinates, or null. Returns the values for Rig.draw.
  step(dt, look) {
    if (look && (!this.mouse || Math.hypot(look.x - this.mouse.x, look.y - this.mouse.y) > 6)) {
      if (this.mouse) {
        this.moved = this.t;
        if (this.mood !== 'mouse') this.next.look = Math.min(this.next.look, this.t + this.between(.12, .35));   // doesn't notice instantly
      }
      this.mouse = { x: look.x, y: look.y };
    }
    for (this.left = Math.min(this.left + dt, .1); this.left >= DT; this.left -= DT) this.tick();
    return this.p;
  }

  choose() {
    const { t, mouse, next } = this, was = this.aim, before = this.mood;
    if (mouse && t - this.moved < 3) {
      this.mood = 'mouse';
      this.aim = [Math.atan2(mouse.x - EYES.x, FAR) / RAD, Math.atan2(mouse.y - EYES.y, FAR) / RAD];
      next.look = t + this.between(.1, .25);
      if (before !== 'mouse' && this.random() < .5) { this.lift = this.between(.3, .6); next.lift = t + .5; }   // noticed
    } else if (before === 'user' && this.random() < .45) {
      this.mood = 'aside';
      this.aim = [this.between(12, 28) * (this.random() < .5 ? -1 : 1), this.between(-10, 8)];
      next.look = t + this.between(.7, 1.9);
    } else {
      this.mood = 'user';
      this.aim = [this.between(-2, 2), this.between(-1.5, 1.5)];
      next.look = t + this.between(2, 6);
    }
    const shift = Math.hypot(this.aim[0] - was[0], this.aim[1] - was[1]);
    if (shift > 14 && t - this.blinked > 1.2 && this.random() < .4) next.blink = t;
    // only the eyes follow small mouse moves; the head stays calm
    if (this.mood !== 'mouse' || Math.hypot(this.aim[0] - this.goal[0], this.aim[1] - this.goal[1]) > 5) this.goal = this.aim;
  }

  tick() {
    this.t += DT;
    const { t, s, p, next } = this, q = this.talk.tick(DT);
    if (q.busy) {                                          // talking beats the mouse: look at the person
      if (this.mood !== 'talk') { this.mood = 'talk'; next.look = 0; }
      this.aim = this.goal = q.gaze;
    } else if (t >= next.look) this.choose();
    if (t >= next.dart) { this.dart = [this.between(-.07, .07), this.between(-.05, .05)]; next.dart = t + this.between(.5, 1.7); }
    if (t >= next.tilt) { this.tilt = this.between(-2.2, 2.2); next.tilt = t + this.between(4, 9); }
    if (t >= next.brow) { this.sly = this.between(.6, 1); next.lift = t + this.between(.7, 1.3); next.brow = t + this.between(14, 32); }
    if (t >= next.lift) this.lift = this.sly = 0;
    if (q.blink && t - this.blinked > 1) next.blink = t;
    if (t >= next.blink) {
      this.blinked = t;
      next.blink = t + (this.random() < .12 ? .42 : clamp(2.2 - 2.4 * Math.log(1 - this.random()), 2.2, 7) * (q.state === 'listen' ? 1.3 : 1));   // now and then twice in a row
    }

    const lazy = q.busy ? .26 : .16;                       // the head is unhurried during a conversation
    for (const i of [0, 1]) this.head[i] += (this.goal[i] - this.head[i]) * (1 - Math.exp(-DT / lazy));
    const side = 17 * Math.tanh(this.head[0] / 38) + (q.busy ? q.turn : 0), eyes = q.busy ? 1.7 : 1;   // in a conversation the eyes go aside farther than the head
    p.yaw = clamp(s.yaw.to(side) + .7 * this.wave(3, 1) + .35 * this.wave(7), -20, 20);
    p.pitch = clamp(s.pitch.to(8 * Math.tanh(this.head[1] / 35) + q.lean) + s.nod.to(q.nod) + .5 * this.wave(2, 2) + .5 * this.wave(3), -10, 10);
    p.roll = clamp(s.roll.to(side * .2 + (q.busy ? q.tilt : this.tilt)) + .4 * this.wave(2), -6, 6);
    // the eyes cover what the head hasn't turned to yet, so the gaze doesn't drift with it
    p.gx = s.gx.to(.95 * eyes ** .5 * Math.tanh((this.aim[0] * eyes - p.yaw * 1.9) / 35) * q.far + this.dart[0]);
    p.gy = s.gy.to(.9 * eyes ** .5 * Math.tanh((this.aim[1] * eyes - p.pitch * 2.2) / 30) * q.far + this.dart[1]);
    const own = q.busy ? 0 : 1;
    p.brow = s.brow.to(Math.max(q.lift, this.lift * own) + Math.min(q.lift, 0));
    p.arch = Math.max(s.arch.to(Math.max(q.arch, this.sly * own)), 0);
    p.squint = clamp(s.squint.to(q.squint), 0, 1);
    p.sad = s.sad.to(q.sad);
    p.vivid = clamp(s.vivid.to(q.vivid), 0, 1);
    p.awake = clamp(s.awake.to(q.busy ? q.awake : Math.max(q.awake, this.lift)), -1, 1.5);
    p.mouth.smile = s.smile.to(q.busy ? q.smile : Math.max(q.smile, this.lift * .5 + this.sly * .3));   // in a conversation the corners can go down too
    p.mouth.smirk = s.smirk.to(q.busy ? q.smirk : this.sly * .7);
    const [open, wide, loud] = t - this.said < .25 ? this.voice : [0, 0, 0];   // the voice cut out: the mouth closes by itself
    p.mouth.open = clamp(s.open.to(Math.max(open * (.7 + .4 * loud), loud < .1 ? q.round * .35 : 0)), 0, 1);   // surprise keeps the mouth open even in a pause
    p.mouth.wide = clamp(s.wide.to(wide * 1.4 - q.press * .25 - q.round * .8), -1, 1);
    p.breath = this.wave(3, -1.2);
    const f = (t - this.blinked) * 30, i = Math.floor(f);
    p.blink = i < BLINK.length - 1 ? BLINK[i] + (BLINK[i + 1] - BLINK[i]) * (f - i) : 0;
    this.physics(p.yaw, p.pitch, p.roll);
  }

  // Everything that follows the head: the body is heavier and later, hair and ribbon on springs, earrings hang plumb.
  physics(yaw, pitch, roll) {
    const { p, s } = this, a = roll * RAD;
    p.body_yaw = s.body_yaw.to(yaw * .5);
    p.body_pitch = s.body_pitch.to(pitch * .4);
    p.body_x = s.body_x.to(yaw * .7);
    p.body_rot = s.body_rot.to((roll * .2 + yaw * .04) * RAD);
    const x = yaw * .35 + p.body_x + 1100 * Math.sin(p.body_rot) + 46 * Math.sin(yaw * RAD) + 290 * Math.sin(a);
    const hang = s.hang.to(Math.sin(a));
    for (let k = 0; k < 3; k++) {
      for (let z = 0; z < 6; z++) p.back[z][k] = this.back[z].at(k, x) + hang * 75 * (k + 1) + (k + 1) * .9 * this.wave(4, -k * 1.1 - z * .8);
      for (let z = 0; z < 3; z++) p.front[z][k] = this.front[z].at(k, x) + (k + 1) * .45 * this.wave(5, -k - z * 1.3);
      p.tail[k] = this.tail.at(k, x) + (k + 1) * 1.3 * this.wave(6, -k * 1.3);
    }
    p.ring = clamp(-a * .9 - .012 * (s.ring.to(x) - x), -.35, .35);
  }
}
