// Поведение аватара в разговоре: кто говорит, куда ему смотреть, когда кивнуть и с каким чувством на лице.
// На входе «идёт звонок», громкость голоса помощника, уровень микрофона и слова помощника. Чувство по словам выбирает feel.js.

import { feeling, judge } from './feel.js';

// hold — сколько секунд чувство держится после последней подсказки в словах; потом за FADE секунд лицо снова спокойное.
// Величины крупные нарочно: лицо на экране около 90 точек в ширину, слабее не видно. vivid — брови темнее, round — рот буквой «о».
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
    this.key = undefined;                                  // последняя подсказка в словах помощника
    this.force = 1;                                        // сила чувства: 1 или .5
    this.told = false;                                     // в этом звонке помощник сам подаёт знаки о чувстве
    this.signed = false;                                   // нынешнее чувство пришло его знаком, а не из слов
    this.keep = this.waits = false;                        // знак держится до конца реплики; ждёт, пока он заговорит
    this.loud = this.fast = this.slow = 0;                 // громкость помощника: сейчас, быстрая и медленная средняя
    this.level = [1, 1];                                   // самый тихий уровень микрофона за прошлые и эти 3 секунды
    this.best = 0;
    this.at = { voice: -9, spoke: -9, user: -9, from: -9, state: 0, beat: -9, nod: -9, mood: -99, bucket: 0, sign: -99 };
    this.gaze = [0, 0];
    this.until = { gaze: 0, lift: 0, burst: 0, hello: 0 };
    this.next = { aside: 0 };
    this.later = null;                                     // взгляд, который аватар отведёт чуть позже: [когда, вбок, вниз, на сколько секунд]
    this.nods = [];                                        // кивки: [начало, конец, на сколько градусов опустить голову]
    this.heard = this.turn = this.tilt = 0;
    this.lift = 0;
    this.paused = true;
    this.q = { busy: false, state: 'free', gaze: this.gaze, turn: 0, lean: 0, tilt: 0, nod: 0, lift: 0, arch: 0, sad: 0, vivid: 0, round: 0, smile: 0, smirk: 0, squint: 0, awake: 0, press: 0, far: 1, blink: false };
  }

  between(a, b) { return a + (b - a) * this.random(); }

  side() { return this.random() < .5 ? -1 : 1; }

  // Звонок начался или кончился: в обоих случаях короткая тёплая улыбка и кивок.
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

  // Голос помощника: [открытие, ширина, громкость].
  voice(v) {
    this.loud = v[2];
    this.at.voice = this.t;
  }

  // Слова помощника, пока фраза ещё звучит. Без сети (нет vosk/feel.bin) чувство ищется по списку слов: расхожее слово («отлично»,
  // «спасибо») сильное чувство не перебивает: в грустном разговоре улыбке не место. «К сожалению» улыбку убирает всегда.
  hear(text, z, end) {
    if (this.told) return;                                 // он сам знает лучше, что чувствует
    if (z?.length) {                                       // сеть оценила фразу целиком
      const got = judge(text, z, end), { t, at } = this;
      if (!got) return;
      const [mood, force] = got, smile = mood === 'joy' || mood === 'sly', { hold } = MOODS[this.mood];
      if (mood === 'calm') { if (this.mood !== 'care') at.mood = Math.min(at.mood, t - hold * this.force); }   // деловая фраза: прежнее чувство сходит
      else if (mood === this.mood) { this.force = Math.max(this.force, force); at.mood = Math.max(at.mood, t - 2.2); }   // то же чувство: держим, не дёргая брови
      else if (!(smile && force < 1 && this.mood === 'care')) this.feel(mood, force);   // «спасибо, что рассказал» в грустном разговоре не улыбка
      return;
    }
    const cue = feeling(text), key = cue?.join(), was = this.key;
    this.key = key;
    if (!cue || key === was) return;
    const [mood, force] = cue, smiling = this.mood === 'joy' || this.mood === 'sly';
    if (force < this.force && this.mood !== 'calm' && !(mood === 'care' && smiling)) return;
    this.feel(mood, force);
  }

  // Знак от самого помощника (src/face.rs): имя чувства. С этой минуты слова для чувства больше не нужны.
  show(mood) {
    if (!Object.hasOwn(MOODS, mood)) return;
    const { t, at } = this, { hold } = MOODS[this.mood];
    this.told = true;
    this.keep = mood !== 'calm';
    if (mood === 'calm') at.mood = Math.min(at.mood, t - hold * this.force);               // сходит плавно, а не гаснет разом
    else if (mood === this.mood && this.signed) at.mood = Math.max(at.mood, t - hold);     // тот же знак ещё раз: лицо не дёргается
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

  // Уровень микрофона 0…1. Порог подстраивается под тишину в комнате.
  user(level) {
    const { t, at } = this;
    this.best = Math.max(this.best, level);
    this.level[1] = Math.min(this.level[1], level);
    if (t - at.bucket > 3) { at.bucket = t; this.level = [this.level[1], 1]; }
    if (t - at.spoke < .35) return;                        // пока звучит помощник, микрофон может слышать его же из колонок
    if (level < Math.max(.003, Math.min(...this.level) * 3 + .003)) return;   // наушники с шумодавом в тишине дают ровно 0
    if (t - at.user > 1.3) at.from = t;                    // новая реплика, а не пауза между словами
    at.user = t;
  }

  nod(delay = 0, twice = true) {
    if (this.t - this.at.nod < 1.4) return;                // два кивка не накладываются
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
    } else if (state === 'think') {                        // кивнул «понял», отвёл взгляд, вернулся
      const yes = this.random() < .5;
      if (yes) this.nod(0, false);
      this.later = [t + (yes ? .5 : .1), this.side() * this.between(24, 34), this.between(-24, -15), this.between(1, 1.8)];   // вверх и вбок, иначе раздумья не видно
      this.tilt = this.between(-2, 2);
      this.turn = 0;
    } else if (state === 'listen') {
      // слов человека аватар не знает, поэтому прежнее чувство сходит; сочувствие держится: разговор мог остаться грустным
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
    // уровень микрофона совсем не виден (бывает у гарнитур): считаем, что человек говорит, когда помощник молчит
    const deaf = this.best < .0005, heard = !deaf && t - at.user < .5;
    const voiced = t - at.spoke < (!deaf && at.from > at.spoke ? .3 : 1.4);   // пауза между фразами помощника ещё не конец; но если заговорил человек, слушаем сразу
    const talking = deaf ? t - at.spoke > 1.6 : heard;
    const done = !deaf && at.user - at.from > 1 && at.spoke < at.user && t - at.user > 1.1 && t - at.user < 6;   // договорил, а не перевёл дух
    const state = !this.on ? 'free' : voiced ? 'talk' : done ? 'think' : 'listen';
    if (state !== this.state) this.enter(state);
    if (state === 'talk') this.waits = false;
    // знак помощника ждёт его голоса до 8 секунд и не стареет, пока он говорит
    if (this.keep && (state === 'talk' || this.waits && t - at.sign < 8)) at.mood = Math.max(at.mood, t - MOODS[this.mood].hold);
    if (t - at.mood > MOODS[this.mood].hold * this.force + FADE) this.mood = 'calm';

    q.blink = false;
    const m = MOODS[this.mood];
    if (state === 'talk') {
      const quiet = t - at.spoke > .18;
      if (quiet && !this.paused) {                         // пауза между фразами: моргнуть, сменить наклон
        if (this.random() < .5) q.blink = true;
        if (this.random() < .5) this.tilt = this.between(-1, 1) * m.tilt;
      }
      this.paused = quiet;
      if (this.fast - this.slow > .14 && t - at.beat > .42) {   // ударный слог: лёгкий кивок, иногда брови
        at.beat = t;
        if (this.random() < .5) {
          this.nods.push([t, t + .16, this.between(2.4, 4.6) * m.beat * (.5 + .6 * this.fast)]);
          if (this.mood !== 'sly' && this.mood !== 'doubt') this.turn = this.between(-1, 1) * m.turn;   // эти двое смотрят искоса
        }
        if (this.random() < .22) this.raise(this.between(.4, .8), this.between(.3, .55));
      }
      if (t > next.aside) { this.aside(this.side() * this.between(10, 20), this.between(-7, 5), this.between(.45, .9)); next.aside = t + this.between(3.5, 7); }
    } else if (state === 'listen') {
      if (talking) this.heard += dt;
      const pause = !deaf && t - at.user > .22 && this.heard > 2.2;   // кивок к месту: человек договорил мысль
      if ((pause || this.heard > 4.5) && t - at.nod > 4) {
        this.nod(0, this.random() < .7);
        this.heard = 0;
      }
      if (talking && t - at.from < .1 && t > until.lift) this.raise(.6, .7);   // «внимание, ты заговорил»
      if (t > next.aside) { this.aside(this.side() * this.between(8, 14), this.between(-4, 6), this.between(.35, .7)); next.aside = t + this.between(7, 13); if (this.random() < .5) this.tilt = this.side() * this.between(3.4, 5.4); }
    }
    this.nods = this.nods.filter((n) => n[1] > t);
    q.nod = this.nods.reduce((sum, n) => sum + (n[0] <= t ? n[2] : 0), 0);
    if (this.later && t >= this.later[0]) { this.aside(...this.later.slice(1)); this.later = null; }
    if (t > until.gaze) this.gaze = [0, 0];
    if (t > until.lift) this.lift = 0;

    // лицо: во время речи чувство видно полностью, пока слушает — только отголосок
    const sign = this.signed && this.mood !== 'calm', think = state === 'think' && !sign;   // знак виден полностью всегда: и пока помощник молчит, и без звонка
    const full = state === 'talk' || sign, part = full ? 1 : state === 'listen' ? .4 : 0, warm = t < until.burst ? 1 : 0;
    const power = Math.min((m.hold * this.force + FADE - (t - at.mood)) / FADE, 1) * this.force * (this.signed && t - at.sign > m.hold ? .6 : 1), rest = MOODS.calm;   // в долгой реплике чувство мягче
    const show = (key) => (m === rest ? rest[key] : rest[key] + (m[key] - rest[key]) * power) * part;
    const lift = Math.max(show('lift'), state === 'listen' ? .3 : -1);
    q.busy = state !== 'free' || sign;
    q.state = state;
    q.gaze = this.gaze;
    q.turn += (this.turn - q.turn) * near(.3, dt);         // поворот и наклон меняются плавно, без рывка
    q.tilt += (this.tilt - q.tilt) * near(.4, dt);
    q.lean = state === 'listen' ? 2.5 : 0;
    q.lift = (this.lift ? Math.max(this.lift, lift) : lift) - (think ? .85 : 0);
    q.press = think ? 1 : 0;                             // губы поджаты
    q.far = think ? 1.6 : 1;                             // глаза уходят дальше обычного
    const wide = show('awake');                            // прищур от вскинутых бровей не распахивается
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
