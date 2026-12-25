// Avatar behavior in a conversation: who's speaking, where to look, when to nod and what feeling to show.
// Inputs: "call in progress", assistant voice loudness, mic level and assistant words. feel.js picks the feeling from the words.

import { feeling, judge } from './feel.js';

// hold: seconds a feeling lasts after the last cue in the words; then over FADE seconds the face is calm again.
// Values are big on purpose: the face is about 90 px wide on screen, anything weaker is invisible. vivid: darker brows, round: "O" mouth.
export const MOODS = {
  calm: { hold: 0, smile: .12, squint: 0, smirk: 0, arch: 0, sad: 0, lift: 0, awake: 0, vivid: 0, round: 0, tilt: 2.5, turn: 4.5, beat: .85 },
  joy: { hold: 6, smile: 1.6, squint: 1, smirk: 0, arch: 0, sad: 0, lift: .7, awake: 0, vivid: .4, round: 0, tilt: 4.2, turn: 4, beat: 1.1 },
  care: { hold: 12, smile: -.85, squint: 0, smirk: 0, arch: 0, sad: 1.9, lift: .5, awake: 0, vivid: .75, round: 0, tilt: 5, turn: 3, beat: .5 },
  wow: { hold: 2.5, smile: -.5, squint: 0, smirk: 0, arch: 0, sad: 0, lift: 2, awake: 1.05, vivid: .7, round: 1, tilt: 2, turn: 2, beat: .8 },
  sly: { hold: 6, smile: .5, squint: .4, smirk: 1.9, arch: 1.25, sad: 0, lift: 0, awake: -.45, vivid: .7, round: 0, tilt: 3.5, turn: 9, beat: .7 },
  doubt: { hold: 6, smile: -1.2, squint: .45, smirk: -.8, arch: 1.6, sad: -.3, lift: -.4, awake: -.55, vivid: .7, round: 0, tilt: 4, turn: 11, beat: .6 },
};
const FADE = 2;
const near = (rate, dt) => 1 - Math.exp(-dt / rate);

export class Talk {
  constructor(random) {
    this.random = random;
    this.t = 0;
    this.on = false;
    this.state = 'free';                                   // free | listen | think | talk
    this.mood = 'calm';
    this.key = undefined;                                  // last cue in the assistant's words
    this.force = 1;                                        // feeling strength: 1 or .5
    this.told = false;                                     // in this call the assistant sends feeling signs itself
    this.signed = false;                                   // the current feeling came from its sign, not from words
    this.keep = this.waits = false;                        // the sign lasts until the line ends; waits for it to start speaking
    this.loud = this.fast = this.slow = 0;                 // assistant loudness: current, fast and slow average
    this.level = [1, 1];                                   // quietest mic level over the previous and current 3 seconds
    this.best = 0;
    this.at = { voice: -9, spoke: -9, user: -9, from: -9, state: 0, beat: -9, nod: -9, mood: -99, bucket: 0, sign: -99 };
    this.gaze = [0, 0];
    this.until = { gaze: 0, lift: 0, burst: 0, hello: 0 };
    this.next = { aside: 0 };
    this.later = null;                                     // a glance away a bit later: [when, sideways, down, for how many seconds]
    this.nods = [];                                        // nods: [start, end, degrees to lower the head]
    this.heard = this.turn = this.tilt = 0;
    this.lift = 0;
    this.paused = true;
    this.q = { busy: false, state: 'free', gaze: this.gaze, turn: 0, lean: 0, tilt: 0, nod: 0, lift: 0, arch: 0, sad: 0, vivid: 0, round: 0, smile: 0, smirk: 0, squint: 0, awake: 0, press: 0, far: 1, blink: false };
  }

  between(a, b) { return a + (b - a) * this.random(); }

  side() { return this.random() < .5 ? -1 : 1; }

  // Call started or ended: either way, a short warm smile and a nod.
  call(on) {
    if (on === this.on) return;
    this.on = on;
    this.at.spoke = this.at.user = this.at.from = -9;
    this.mood = 'calm';
    this.key = undefined;
    this.told = this.keep = this.waits = false;
    this.best = 0;
    this.level = [1, 1];
    this.until.burst = this.until.hello = this.t + (on ? 2.6 : 1.8);
    this.raise(.9, on ? 1.6 : .8);
    this.nod(on ? .35 : .15);
  }

  // Assistant voice: [open, width, loudness].
  voice(v) {
    this.loud = v[2];
    this.at.voice = this.t;
  }

  // Assistant words while the phrase is still playing. Without the network (no vosk/feel.bin) the word list is used: an everyday word ("отлично",
  // "спасибо") doesn't override a strong feeling: no smiling in a sad talk. "К сожалению" (unfortunately) always removes the smile.
  hear(text, z, end) {
    if (this.told) return;                                 // it knows best what it feels
    if (z?.length) {                                       // the network scored the whole phrase
      const got = judge(text, z, end), { t, at } = this;
      if (!got) return;
      const [mood, force] = got, smile = mood === 'joy' || mood === 'sly', { hold } = MOODS[this.mood];
      if (mood === 'calm') { if (this.mood !== 'care') at.mood = Math.min(at.mood, t - hold * this.force); }   // matter-of-fact phrase: the previous feeling fades
      else if (mood === this.mood) { this.force = Math.max(this.force, force); at.mood = Math.max(at.mood, t - 2.2); }   // same feeling: keep it without twitching the brows
      else if (!(smile && force < 1 && this.mood === 'care')) this.feel(mood, force);   // "thanks for telling me" in a sad talk is no reason to smile
      return;
    }
    const cue = feeling(text), key = cue?.join(), was = this.key;
    this.key = key;
    if (!cue || key === was) return;
    const [mood, force] = cue, smiling = this.mood === 'joy' || this.mood === 'sly';
    if (force < this.force && this.mood !== 'calm' && !(mood === 'care' && smiling)) return;
    this.feel(mood, force);
  }

  // A sign from the assistant itself (src/face.rs): a feeling name. From now on words aren't needed for feelings.
  show(mood) {
    if (!Object.hasOwn(MOODS, mood)) return;
    const { t, at } = this, { hold } = MOODS[this.mood];
    this.told = true;
    this.keep = mood !== 'calm';
    if (mood === 'calm') at.mood = Math.min(at.mood, t - hold * this.force);               // fades smoothly instead of cutting out
    else if (mood === this.mood && this.signed) at.mood = Math.max(at.mood, t - hold);     // same sign again: the face doesn't twitch
    else {
      this.feel(mood, 1);
      at.sign = t;
      this.signed = this.keep = true;
      this.waits = this.on && this.state !== 'talk';
    }
  }

  feel(mood, force) {
    if (mood !== this.mood && (this.state === 'talk' || this.state === 'free')) {
      this.tilt = this.side() * this.between(.6, 1) * MOODS[mood].tilt;
      this.turn = this.side() * this.between(.75, 1) * MOODS[mood].turn;
    }
    this.mood = mood;
    this.signed = this.keep = false;
    this.force = force;
    this.at.mood = this.t;
    this.until.burst = 0;
  }

  // Mic level 0…1. The threshold adapts to the room's quiet.
  user(level) {
    const { t, at } = this;
    this.best = Math.max(this.best, level);
    this.level[1] = Math.min(this.level[1], level);
    if (t - at.bucket > 3) { at.bucket = t; this.level = [this.level[1], 1]; }
    if (t - at.spoke < .35) return;                        // while the assistant is playing, the mic may pick it up from the speakers
    if (level < Math.max(.003, Math.min(...this.level) * 3 + .003)) return;   // noise-canceling headsets give exactly 0 in silence
    if (t - at.user > 1.3) at.from = t;                    // a new line, not a pause between words
    at.user = t;
  }

  nod(delay = 0, twice = true) {
    if (this.t - this.at.nod < 1.4) return;                // two nods never overlap
    this.at.nod = this.t + delay;
    const from = this.t + delay;
    this.nods.push([from, from + .26, this.between(4.6, 5.6)]);
    if (twice) this.nods.push([from + .6, from + .82, this.between(3, 3.8)]);
  }

  raise(how, time) {
    this.lift = how;
    this.until.lift = this.t + time;
  }

  aside(a, b, time) {
    this.gaze = [a, b];
    this.until.gaze = this.t + time;
  }

  enter(state) {
    const { t, at, next } = this;
    this.state = state;
    at.state = t;
    this.gaze = [0, 0];
    this.until.gaze = 0;
    this.later = null;
    if (state === 'talk') {
      this.tilt = this.between(-1, 1) * MOODS[this.mood].tilt;
      this.turn = this.side() * this.between(.5, 1) * MOODS[this.mood].turn;
      this.raise(.45, .4);
      if (this.random() < .3) this.aside(this.side() * this.between(10, 18), this.between(-8, 4), this.between(.4, .8));
      next.aside = t + this.between(3.5, 7);
      this.heard = 0;
    } else if (state === 'think') {                        // nod "got it", look away, come back
      const yes = this.random() < .5;
      if (yes) this.nod(0, false);
      this.later = [t + (yes ? .5 : .1), this.side() * this.between(24, 34), this.between(-24, -15), this.between(1, 1.8)];   // up and aside, or the thinking doesn't read
      this.tilt = this.between(-2, 2);
      this.turn = 0;
    } else if (state === 'listen') {
      // the avatar doesn't know the person's words, so the old feeling fades; sympathy stays: the talk may still be sad
      if (this.mood !== 'care') at.mood = Math.min(at.mood, t - MOODS[this.mood].hold * this.force);
      this.tilt = this.side() * this.between(3.4, 5.4);
      this.turn = this.between(-2, 2);
      next.aside = t + this.between(6, 11);
      this.heard = 0;
    }
  }

  tick(dt) {
    const t = (this.t += dt), { at, until, next, q } = this;
    const loud = t - at.voice < .1 ? this.loud : 0;
    this.fast += (loud - this.fast) * near(.035, dt);
    this.slow += (loud - this.slow) * near(.45, dt);
    if (loud > .12) at.spoke = t;
    // mic level not visible at all (some headsets): assume the person talks when the assistant is silent
    const deaf = this.best < .0005, heard = !deaf && t - at.user < .5;
    const voiced = t - at.spoke < (!deaf && at.from > at.spoke ? .3 : 1.4);   // a pause between assistant phrases isn't the end yet; but if the person starts talking, listen right away
    const talking = deaf ? t - at.spoke > 1.6 : heard;
    const done = !deaf && at.user - at.from > 1 && at.spoke < at.user && t - at.user > 1.1 && t - at.user < 6;   // finished talking, not just catching a breath
    const state = !this.on ? 'free' : voiced ? 'talk' : done ? 'think' : 'listen';
    if (state !== this.state) this.enter(state);
    if (state === 'talk') this.waits = false;
    // the assistant's sign waits up to 8 s for its voice and doesn't age while it speaks
    if (this.keep && (state === 'talk' || this.waits && t - at.sign < 8)) at.mood = Math.max(at.mood, t - MOODS[this.mood].hold);
    if (t - at.mood > MOODS[this.mood].hold * this.force + FADE) this.mood = 'calm';

    q.blink = false;
    const m = MOODS[this.mood];
    if (state === 'talk') {
      const quiet = t - at.spoke > .18;
      if (quiet && !this.paused) {                         // pause between phrases: blink, change the head tilt
        if (this.random() < .5) q.blink = true;
        if (this.random() < .5) this.tilt = this.between(-1, 1) * m.tilt;
      }
      this.paused = quiet;
      if (this.fast - this.slow > .14 && t - at.beat > .42) {   // stressed syllable: a light nod, sometimes brows
        at.beat = t;
        if (this.random() < .5) {
          this.nods.push([t, t + .16, this.between(2.4, 4.6) * m.beat * (.5 + .6 * this.fast)]);
          if (this.mood !== 'sly' && this.mood !== 'doubt') this.turn = this.between(-1, 1) * m.turn;   // these two look sideways
        }
        if (this.random() < .22) this.raise(this.between(.4, .8), this.between(.3, .55));
      }
      if (t > next.aside) { this.aside(this.side() * this.between(10, 20), this.between(-7, 5), this.between(.45, .9)); next.aside = t + this.between(3.5, 7); }
    } else if (state === 'listen') {
      if (talking) this.heard += dt;
      const pause = !deaf && t - at.user > .22 && this.heard > 2.2;   // well-timed nod: the person finished a thought
      if ((pause || this.heard > 4.5) && t - at.nod > 4) {
        this.nod(0, this.random() < .7);
        this.heard = 0;
      }
      if (talking && t - at.from < .1 && t > until.lift) this.raise(.6, .7);   // "oh, you're talking"
      if (t > next.aside) { this.aside(this.side() * this.between(8, 14), this.between(-4, 6), this.between(.35, .7)); next.aside = t + this.between(7, 13); if (this.random() < .5) this.tilt = this.side() * this.between(3.4, 5.4); }
    }
    this.nods = this.nods.filter((n) => n[1] > t);
    q.nod = this.nods.reduce((sum, n) => sum + (n[0] <= t ? n[2] : 0), 0);
    if (this.later && t >= this.later[0]) { this.aside(...this.later.slice(1)); this.later = null; }
    if (t > until.gaze) this.gaze = [0, 0];
    if (t > until.lift) this.lift = 0;

    // face: full feeling while speaking, only an echo while listening
    const sign = this.signed && this.mood !== 'calm', think = state === 'think' && !sign;   // a sign always shows in full: while the assistant is silent, and without a call
    const full = state === 'talk' || sign, part = full ? 1 : state === 'listen' ? .4 : 0, warm = t < until.burst ? 1 : 0;
    const power = Math.min((m.hold * this.force + FADE - (t - at.mood)) / FADE, 1) * this.force * (this.signed && t - at.sign > m.hold ? .6 : 1), rest = MOODS.calm;   // the feeling softens over a long line
    const show = (key) => (m === rest ? rest[key] : rest[key] + (m[key] - rest[key]) * power) * part;
    const lift = Math.max(show('lift'), state === 'listen' ? .3 : -1);
    q.busy = state !== 'free' || sign;
    q.state = state;
    q.gaze = this.gaze;
    q.turn += (this.turn - q.turn) * near(.3, dt);         // turn and tilt change smoothly, no jerks
    q.tilt += (this.tilt - q.tilt) * near(.4, dt);
    q.lean = state === 'listen' ? 2.5 : 0;
    q.lift = (this.lift ? Math.max(this.lift, lift) : lift) - (think ? .85 : 0);
    q.press = think ? 1 : 0;                             // lips pressed
    q.far = think ? 1.6 : 1;                             // eyes go farther than usual
    const wide = show('awake');                            // a squint doesn't pop open from raised brows
    q.awake = Math.max(state === 'listen' ? .6 : state === 'talk' ? .15 : 0, wide < 0 ? 0 : this.lift, t < until.hello ? 1 : 0) + wide;
    q.arch = full ? show('arch') * (t - at.mood < 2.2 || this.lift ? 1 : .6) : 0;
    q.sad = show('sad');
    q.vivid = show('vivid');
    q.round = full ? show('round') : 0;
    q.smile = think ? -.5 : Math.max(show('smile') + (state === 'listen' && !sign ? .12 : 0), warm ? .95 : -2);
    q.squint = Math.max(show('squint'), warm * .4);
    q.smirk = show('smirk');
    return q;
  }
}
