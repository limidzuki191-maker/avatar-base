// Checks the idle behavior without rendering. Run: node tools/life.test.mjs
import assert from 'node:assert/strict';
import { Life } from '../ui/life.js';
import { feeling } from '../ui/feel.js';

const dice = (seed) => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const FPS = 30;

const all = (p) => [p.yaw, p.pitch, p.roll, p.gx, p.gy, p.brow, p.arch, p.squint, p.blink, p.breath, p.ring, p.body_yaw, p.body_x, p.body_rot,
  ...Object.values(p.mouth), ...p.tail, ...p.back.flat(), ...p.front.flat()];

// 2. Ten minutes with a random mouse: jerks, freezes, far corners.
{
  const r = dice(7), life = new Life(dice(3));
  let look = { x: 500, y: 300 }, blinks = 0, was = 0, prev = null, fast = { back: 0, front: 0, tail: 0 };
  for (let i = 0; i < 600 * FPS; i++) {
    if (r() < .02) look = { x: -3200 + 3900 * r(), y: -1100 + 1800 * r() };
    else if (r() < .3) look = { x: look.x + 60 * (r() - .5), y: look.y + 60 * (r() - .5) };
    const p = life.step(1 / FPS, look);
    assert(all(p).every(Number.isFinite), 'not a number');
    assert(Math.abs(p.yaw) <= 20 && Math.abs(p.pitch) <= 10 && Math.abs(p.roll) <= 6, 'angle limit');
    assert(Math.abs(p.gx) <= 1.1 && Math.abs(p.gy) <= 1.1 && p.blink >= 0 && p.blink <= 1, 'eye limit');
    const far = Math.abs(p.yaw) * .35 + Math.abs(p.body_x) + 1470 * Math.abs(p.body_rot)
      + 150 * Math.abs(Math.sin(p.yaw / 57.3)) + 590 * Math.abs(Math.sin(p.roll / 57.3));
    assert(far < 224, `layer drifts by ${far.toFixed(0)}`);
    const now = structuredClone(p);
    if (prev) for (const k of Object.keys(fast)) {
      const a = now[k].flat(), b = prev[k].flat();
      a.forEach((v, j) => { fast[k] = Math.max(fast[k], Math.abs(v - b[j])); });
    }
    prev = now;
    if (p.blink > .5 && was <= .5) blinks++;
    was = p.blink;
  }
  console.log(`10 minutes: blinks ${blinks}, hair jerk ${fast.back.toFixed(1)}, bangs ${fast.front.toFixed(1)}, ribbon ${fast.tail.toFixed(1)}`);
  assert(blinks > 80 && blinks < 250, `blinks in 10 minutes: ${blinks}`);
  assert(fast.back < 6 && fast.front < 2.5 && fast.tail < 6, 'jerk');
}

// 3. Follows the mouse the right way: eyes first, then head; mouse stops, gaze returns.
for (const [name, x, y] of [['right', 2500, 333], ['left', -2500, 333], ['up', 547, -900], ['down', 547, 1500]]) {
  const life = new Life(dice(5));
  let look = { x: 547, y: 333 };
  for (let i = 0; i < 60; i++) life.step(1 / FPS, look);
  const sx = Math.sign(x - 547), sy = Math.sign(y - 333);
  let eyes = 0, head = 0, p;
  for (let i = 1; i <= 60; i++) {
    look = { x: x + (i % 2) * 10, y };
    p = life.step(1 / FPS, look);
    if (!eyes && (sx ? p.gx * sx : p.gy * sy) > .4) eyes = i;
    if (!head && (sx ? p.yaw * sx / 17 : p.pitch * sy / 8) > .4) head = i;
  }
  assert(eyes && head && eyes < head, `${name}: eyes at frame ${eyes}, head at ${head}`);
  let sum = 0;
  for (let i = 0; i < 12 * FPS; i++) { p = life.step(1 / FPS, look); if (i > 5 * FPS) sum += Math.abs(p.yaw) + Math.abs(p.pitch); }
  assert(sum / (7 * FPS) < 9, `${name}: head did not return after the mouse stopped, average ${(sum / 7 / FPS).toFixed(1)}`);
}

// 4. Laptop slept for an hour: no exploding springs, no long catch-up.
{
  const life = new Life(dice(9));
  for (let i = 0; i < 90; i++) life.step(1 / FPS, { x: i * 20, y: 0 });
  const p = life.step(3600, { x: -3000, y: 900 });
  assert(all(p).every((v) => Number.isFinite(v) && Math.abs(v) < 80), 'after sleep');
}

// 5. The mouth obeys the voice: opens fast, manages to close on a short M, closes by itself on silence or cutoff.
{
  const life = new Life(dice(13)), after = (ms, v) => { for (let i = 0; i < ms / 10; i++) { if (v && i % 2 === 0) life.say(v); life.step(.01, null); } return life.p.mouth; };
  after(1000);
  assert(after(90, [.8, .1, 1]).open > .6, 'the mouth opens slowly');
  assert(after(70, [0, -.1, .5]).open < .2, 'the mouth does not close in time on M');
  assert(after(200, [.25, .9, 1]).wide > .9, 'the mouth does not stretch on I');
  assert(after(150, [0, 0, 0]).open < .05, 'the mouth stays open over 150 ms in silence');
  after(300, [.8, .1, 1]);
  assert(after(400).open < .05, 'the call dropped but the mouth is open');
}

// 6. Conversation: turns for ten minutes while the mouse thrashes. deaf: mic level not visible.
for (const deaf of [false, true]) {
  const r = dice(21), life = new Life(dice(4)), talk = life.talk, between = (a, b) => a + (b - a) * r();
  const time = {}, right = { user: [0, 0], bot: [0, 0] }, nods = { listen: 0, talk: 0, think: 0 }, jerk = { back: 0, front: 0, tail: 0 };
  const tick = talk.tick;                                  // count every tick: there are two per frame
  let down = 0;
  talk.tick = (dt) => { const q = tick.call(talk, dt); if (q.nod > down) nods[q.state]++; down = q.nod; return q; };
  let clock = 0, frame = 0, eyes = [0, 0], turned = 0, thought = 0, prev = null, beats = 0, snap = 0;
  const step = (who, level, loud) => {
    if (frame % 4 === 0) talk.user(deaf ? 0 : level);
    if (loud !== null) life.say([loud * .6, 0, loud]);
    const p = life.step(1 / 60, { x: -2500 + 3000 * r(), y: -900 + 1500 * r() }), s = talk.state;
    clock += 1 / 60;
    time[s] = (time[s] || 0) + 1 / 60;
    if (who) { right[who][1]++; if (s === (who === 'bot' ? 'talk' : 'listen')) right[who][0]++; }
    if (s === 'talk') { eyes[1]++; if (Math.hypot(...talk.gaze) < 6) eyes[0]++; }
    if (Math.abs(p.yaw) > 13) turned++;                    // the head only goes this far when following the mouse
    assert(all(p).every(Number.isFinite), 'не число');
    assert(Math.abs(p.yaw) <= 20 && Math.abs(p.pitch) <= 10 && Math.abs(p.roll) <= 6 && Math.abs(p.gx) <= 2.1 && Math.abs(p.gy) <= 2.1, 'limit');
    if (frame++ % 2 === 0) {
      const now = structuredClone(p);
      if (prev) snap = Math.max(snap, Math.abs(now.pitch - prev.pitch), Math.abs(now.yaw - prev.yaw), Math.abs(now.roll - prev.roll));
      if (prev) for (const k of Object.keys(jerk)) { const b = prev[k].flat(); now[k].flat().forEach((v, j) => { jerk[k] = Math.max(jerk[k], Math.abs(v - b[j])); }); }
      prev = now;
    }
  };
  const turn = (who, sec) => {                             // 4–5 syllables a second, pauses between phrases
    for (let t = 0, rest = between(1.5, 3), gap = 0; t < sec; t += 1 / 60) {
      if ((rest -= 1 / 60) < 0) { gap = between(.2, .5); rest = gap + between(1.5, 3); }
      gap -= 1 / 60;
      const syllable = gap > 0 ? 0 : Math.abs(Math.sin(t * 14)) * (.6 + .4 * Math.sin(t * 3.1));
      step(who, who === 'user' ? .004 + .25 * syllable : .004, who === 'bot' && gap <= 0 ? .25 + .75 * syllable : null);
    }
  };
  life.talk.call(true);
  for (let n = 0; clock < 600; n++) {
    turn('user', between(3, 10));
    const was = time.think || 0;
    for (let t = between(.9, 2.2); t > 0; t -= 1 / 60) step(null, .004, null);
    if ((time.think || 0) > was) thought++;
    turn('bot', between(4, 16));
    beats = n + 1;
  }
  const share = (a) => a[0] / a[1], per = (n, s) => n / (time[s] / 60);
  console.log(`conversation${deaf ? ' without mic level' : ''}: assistant speaking recognized ${(100 * share(right.bot)).toFixed(0)}%, person speaking ${(100 * share(right.user)).toFixed(0)}%,`
    + ` thought ${thought} of ${beats}; looks at the person while speaking ${(100 * share(eyes)).toFixed(0)}%, nods per minute: speaking ${per(nods.talk, 'talk').toFixed(0)}, listening ${per(nods.listen, 'listen').toFixed(0)};`
    + ` turned far away ${(100 * turned / frame).toFixed(1)}% of the time, head moves up to ${snap.toFixed(1)}° per 1/30 s, jerks ${jerk.back.toFixed(1)}/${jerk.front.toFixed(1)}/${jerk.tail.toFixed(1)}`);
  assert(snap < 1.6, 'the head jerks');
  // without mic level the person is heard only via assistant silence, i.e. late
  assert(share(right.bot) > .97 && share(right.user) > (deaf ? .7 : .85), 'did not tell who is speaking');
  assert(deaf || thought > beats * .9, 'does not think before answering');
  assert(share(eyes) > .7, 'does not look at the person while speaking');
  assert(per(nods.talk, 'talk') > 12 && per(nods.talk, 'talk') < 60 && per(nods.listen, 'listen') > 6 && per(nods.listen, 'listen') < 30, 'too few or too many nods');
  assert(turned / frame < .03, 'distracted by the mouse');
  assert(jerk.back < 6 && jerk.front < 2.5 && jerk.tail < 6, 'рывок');
  life.talk.call(false);
  let yaw = 0;
  for (let i = 0; i < 240; i++) yaw = life.step(1 / 60, { x: -2500 + (i % 2) * 20, y: 300 }).yaw;
  assert(life.talk.state === 'free' && yaw < -8, 'did not return to the mouse after the call');
}

// 7. Audio through speakers: the mic hears the assistant. After its line the avatar must not think the person spoke.
{
  const life = new Life(dice(8)), talk = life.talk, states = new Set();
  talk.call(true);
  const step = (level, loud) => { talk.user(level); if (loud) life.say([.5, 0, loud]); life.step(1 / 60, null); states.add(talk.state); };
  for (let n = 0; n < 5; n++) {
    for (let i = 0; i < 300; i++) step(.02 + .2 * Math.abs(Math.sin(i / 4)), .3 + .6 * Math.abs(Math.sin(i / 4)));
    for (let i = 0; i < 240; i++) step(i < 12 ? .1 : .004, 0);
  }
  assert(states.has('talk') && !states.has('think'), 'assistant echo taken for the person');
}

// 8. A call is on but everyone is silent: no nodding at nothing, no freezing.
{
  const life = new Life(dice(31)), talk = life.talk, rolls = [];
  let nods = 0, down = 0;
  talk.call(true);
  for (let i = 0; i < 60 * 60; i++) {
    if (i % 4 === 0) talk.user(.003);
    const p = life.step(1 / 60, null);
    if (i > 300) { if (talk.q.nod > down) nods++; rolls.push(p.roll); }
    down = talk.q.nod;
  }
  assert(nods === 0, `nods in silence: ${nods}`);
  assert(Math.max(...rolls) - Math.min(...rolls) > 4, 'frozen at one tilt');
}

// 9. Feeling from words: negation, others' feelings and lookalikes don't fool it, a longer cue beats a shorter one.
for (const [text, want] of [
  ['Я так рада тебя слышать', 'joy'], ['я не рада этому', null], ['он сказал что очень рад', null], ['Радиус круга, радио и район', null],
  ['Мне очень жаль', 'care'], ['не переживай так', 'care'], ['ужасно вкусно', null], ['на горе лежал снег', null], ['ужасно рада', 'joy'],
  ['Ого, вот это да', 'wow'], ['не верю своим ушам', 'wow'], ['я ему не верю', 'doubt'], ['совсем не удивительно', null],
  ['кто бы сомневался', 'sly'], ['я сомневаюсь', 'doubt'], ['без сомнения', null], ['уж больно быстро', 'doubt'],
  ['жаль, что так вышло, но я рада, что ты цел', 'joy'], ['к сожалению, не знаю', 'doubt'], ['завтра в десять встреча', null], ['', null],
]) assert.equal(feeling(text)?.[0] ?? null, want, `"${text}"`);

// 10. The face follows the assistant's words: changes within a second, holds, returns to calm.
{
  const FACE = {
    joy: ['я так рада', (p) => p.mouth.smile > 1.2 && p.squint > .7 && p.sad < .1], care: ['мне очень жаль', (p) => p.mouth.smile < -.5 && p.sad > 1.4 && p.vivid > .5 && p.squint < .1],
    wow: ['ничего себе', (p) => p.brow > 1.4 && p.awake > .9 && p.mouth.wide < -.5], sly: ['кто бы сомневался', (p) => p.mouth.smirk > 1.4 && p.arch > .8], doubt: ['я сомневаюсь', (p) => p.arch > .8 && p.mouth.smile < -.7 && p.mouth.smirk < -.5 && p.awake < 0],
  };
  const calm = (p) => Math.abs(p.mouth.smile - .12) < .15 && p.sad < .1 && p.vivid < .05 && Math.abs(p.mouth.smirk) < .1 && p.squint < .1;
  const life = new Life(dice(17)), talk = life.talk;
  const say = (sec, text) => { for (let i = 0; i < sec * 60; i++) { if (i % 6 === 0 && text !== undefined) talk.hear(text); if (i % 4 === 0) talk.user(.004); life.say([.3, 0, .4 + .3 * Math.sin(i / 3)]); life.step(1 / 60, null); } return structuredClone(life.p); };
  talk.call(true);
  assert(calm(say(6)), 'the face is not calm without words');
  for (const [name, [text, right]] of Object.entries(FACE)) {
    const p = say(1, `ну что же ${text}`);
    assert(right(p), `${name}: ${JSON.stringify([p.mouth, p.brow, p.arch, p.sad, p.squint, p.awake])}`);
    assert(calm(say(16, `ну что же ${text} а теперь по делу`)), `${name}: the face did not calm down`);
    say(.2, '');
  }
  assert(FACE.care[1](say(1, 'ты молодец но мне так жаль')), 'joy right before sadness stayed on the face');
  // everyday words: "отлично" gives a light smile, after "жаль" none at all, "к сожалению" kills joy
  assert(FACE.care[1](say(1, 'мне так жаль спасибо что рассказал ты молодец')), 'a polite word caused a smile in a sad talk');
  say(16, '');
  const light = say(1, 'отлично завтра в десять');
  assert(light.mouth.smile > .5 && light.mouth.smile < 1.1, `smile from a polite word ${light.mouth.smile.toFixed(2)}`);
  say(8, '');
  assert(FACE.joy[1](say(1, 'я так рада')) && say(1, 'я так рада но к сожалению не смогу').mouth.smile < 0, 'smiles at "к сожалению"');
  say(16, '');
  // the person replied, the assistant goes on: old joy doesn't carry into the new reply, sympathy stays
  for (const [text, stays] of [['мне очень жаль', true], ['я так рада', false]]) {
    say(1, text); say(.1, '');
    for (let i = 0; i < 180; i++) { if (i % 4 === 0) talk.user(.15); life.step(1 / 60, null); }
    assert(stays || life.p.mouth.smile < .3, 'the person has talked for three seconds and the old smile is still there');
    const p = say(2.4);
    assert(stays ? p.sad > 1.2 : p.mouth.smile < .3, `${text}: in the new reply mouth corners ${p.mouth.smile.toFixed(2)}, brows ${p.sad.toFixed(2)}`);
  }
}

// 10a. The assistant's own signs: they beat words until the call ends, unknown names don't break the face, a new call starts fresh.
{
  const life = new Life(dice(19)), talk = life.talk;
  const say = (sec, text) => { for (let i = 0; i < sec * 60; i++) { if (i % 6 === 0 && text !== undefined) talk.hear(text); life.say([.3, 0, .5]); life.step(1 / 60, null); } return life.p; };
  talk.call(true); say(3);
  talk.show('toString'); talk.show('zzz');
  assert(talk.mood === 'calm' && !talk.told, 'unknown sign accepted');
  talk.show('care');
  assert(say(1, 'я так рада').sad > 1.4, 'words overrode the assistant sign');
  talk.show('calm');
  assert(Math.abs(say(3, 'ничего себе').mouth.smile - .12) < .15, 'the "calm" sign did not calm the face');
  talk.call(false); talk.call(true);
  assert(say(3, 'ничего себе').awake > .9, 'words do not work in a new call without signs');
  talk.call(false);
  // a sign arriving while the assistant is silent shows in full, not as an echo
  talk.call(true);
  for (let i = 0; i < 60 * 6; i++) { if (i % 4 === 0) talk.user(.004); life.step(1 / 60, null); }
  assert(talk.state === 'listen', 'not listening');
  for (const [name, right] of [['joy', (p) => p.mouth.smile > 1.2], ['care', (p) => p.sad > 1.5], ['wow', (p) => p.brow > 1.4], ['sly', (p) => p.mouth.smirk > 1.4], ['doubt', (p) => p.arch > .8 && p.mouth.smile < -.7]]) {
    talk.show(name);
    for (let i = 0; i < 72; i++) life.step(1 / 60, null);
    assert(right(life.p), `sign ${name} shows weakly during silence: ${JSON.stringify(life.p.mouth)}`);
  }
  talk.call(false);
  // sign 5 s before the voice, 12 s line: the feeling waited for speech, lasted to its end, then faded
  talk.call(true);
  const go = (sec, bot) => { let least = 9, jump = 0, was = life.p.mouth.smile; for (let i = 0; i < sec * 60; i++) { if (i % 4 === 0) talk.user(.004); if (bot) life.say([.3, 0, .5]); const s = life.step(1 / 60, null).mouth.smile; least = Math.min(least, s); jump = Math.max(jump, Math.abs(s - was)); was = s; } return { least, jump, last: was }; };
  go(6); talk.show('joy'); go(1);
  assert(go(4).least > .9, 'the sign faded before the voice came');
  assert(go(12, true).least > .8, 'the feeling did not last to the end of the line');
  assert(go(5).last < .35, 'the feeling did not fade after the line');
  // the same sign three times doesn't jolt the face; "calm" calms smoothly, within three seconds
  go(2, true); talk.show('joy'); go(8, true);              // after 8 seconds the feeling has softened
  for (let n = 0; n < 3; n++) { talk.show('joy'); assert(go(.8, true).jump < .03, 'repeating the same sign jolted the face'); }
  talk.show('calm');
  const down = go(3, true);
  assert(down.jump < .06 && down.last < .35, `"calm": jump ${down.jump.toFixed(3)}, left ${down.last.toFixed(2)}`);
  talk.call(false);
  // no call, texting: shows the feeling, calms down and follows the mouse again
  const wait = (sec) => { for (let i = 0; i < sec * 60; i++) life.step(1 / 60, { x: 2500 + (i % 2) * 20, y: 300 }); return life.p; };
  wait(5);
  talk.show('care');
  const p = wait(1.5);
  assert(p.sad > 1.4 && p.mouth.smile < -.5 && Math.abs(p.yaw) < 9, 'the sign is not shown while texting');
  assert(wait(20).yaw > 8 && Math.abs(life.p.sad) < .1, 'did not return to the mouse after the sign');
}

// 10b. Network verdicts: sure feelings show at once, weak ones at phrase end, matter-of-fact calms, no smile on a hint of sadness.
{
  const Z = (name, v) => ['calm', 'joy', 'care', 'wow', 'sly', 'doubt'].map((n) => (n === name ? v : 0)), life = new Life(dice(27)), talk = life.talk;
  const say = (sec) => { for (let i = 0; i < sec * 60; i++) { life.say([.3, 0, .5]); life.step(1 / 60, null); } return life.p; };
  talk.call(true); say(3);
  talk.hear('вот так вот', Z('wow', 1.2), false); assert(talk.mood === 'calm', 'an unsure guess shown mid-phrase');
  talk.hear('вот так вот', Z('wow', 1.2), true); assert(talk.mood === 'wow', 'the most likely feeling not shown at phrase end');
  talk.hear('вот так вот', Z('care', 5), false); assert(say(1.2).sad > 1.4, 'confident sympathy not shown');
  talk.hear('вот так вот', Z('joy', 1.9), true); assert(talk.mood === 'care', 'weak joy overrode sympathy');
  talk.hear('вот так вот', Z('joy', 6), false); assert(say(1.2).mouth.smile > 1.2, 'strong joy not shown');
  talk.hear('вот так вот', Z('calm', 5), true); assert(say(3.2).mouth.smile < .35, 'the smile did not fade after a matter-of-fact phrase');
  const mix = Z('joy', 3); mix[2] = 1.5; talk.hear('вот так вот', mix, true); assert(talk.mood === 'calm', 'a smile despite a hint of sadness');
}

// 11. No random smiles: while words aren't recognized and after sad words the avatar listens and nods seriously.
for (const [sad, most] of [[false, .45], [true, .2]]) {
  const life = new Life(dice(23)), talk = life.talk;
  let top = -9, nods = 0, down = 0;
  talk.call(true);
  for (let i = 0; i < 60 * 300; i++) {
    const t = i / 60 % 14, bot = t < 5;                    // the assistant talks 5 seconds, the person 9
    if (sad && i % 60 === 0) talk.hear(bot ? 'мне очень жаль' : '');
    if (i % 4 === 0) talk.user(!bot && t % 3 < 2.4 ? .1 + .05 * Math.sin(i) : .004);
    if (bot) life.say([.3, 0, .6]);
    life.step(1 / 60, null);
    if (i > 300) top = Math.max(top, life.p.mouth.smile);
    if (talk.state === 'listen' && talk.q.nod > down) nods++;
    down = talk.q.nod;
  }
  assert(top < most && nods > 20, `smile for no reason: ${top.toFixed(2)}, nods ${nods}`);
}
console.log('feelings from words ok');
console.log('life ok');
