// Соединяет рисование (rig.js), поведение (life.js) и окно (src/main.rs). Без окна работает и в обычном браузере.
import { Rig } from './rig.js';
import { Life } from './life.js';

const VIEWS = { bust: { x: 0, y: -12, w: 1080, h: 997 }, waist: { x: 0, y: -12, w: 1080, h: 1452 } };
const canvas = document.querySelector('canvas'), tauri = window.__TAURI__?.core;
const call = (name, args) => tauri?.invoke(name, args).catch(console.error);
const life = new Life(), spot = new Uint8Array(5 * 5 * 4);
let rig, view = VIEWS.bust, mouse = null, over = false, dragging = false, hidden = false, last = 0;

function frame(now) {
  if (hidden) return;
  requestAnimationFrame(frame);
  if (now - last < (life.calm ? 30 : 12)) return;          // в покое 30 кадров в секунду, в движении 60
  const w = Math.round(innerWidth * devicePixelRatio), h = Math.round(innerHeight * devicePixelRatio);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  rig.draw(life.step((now - last) / 1000, mouse && { x: view.x + mouse[0] / innerWidth * view.w, y: view.y + mouse[1] / innerHeight * view.h }), view);
  last = now;
  if (mouse) touch();
}

// Мышь на самом аватаре или рядом? Рядом клики должны проходить в программы под ней.
function touch() {
  const [x, y] = mouse, k = canvas.width / innerWidth, gl = rig.gl;
  let now = false;
  if (x >= 0 && y >= 0 && x < innerWidth && y < innerHeight) {
    spot.fill(0);
    gl.readPixels(Math.round(x * k) - 2, canvas.height - Math.round(y * k) - 3, 5, 5, gl.RGBA, gl.UNSIGNED_BYTE, spot);
    now = spot.some((v, i) => i % 4 === 3 && v > 60);
  }
  if (now !== over && !dragging) call('hit', { over: (over = now) });
}

function drag(on) {
  if (dragging !== on) call('drag', { on: (dragging = on) });
}

canvas.onpointerdown = (e) => { if (e.button === 0) { canvas.setPointerCapture(e.pointerId); drag(true); } };
canvas.onpointerup = canvas.onpointercancel = () => drag(false);
canvas.ondblclick = () => call('chat');
oncontextmenu = (e) => { e.preventDefault(); call('menu'); };
// видеокарта сбросилась (сон, драйвер): проще всего начать заново
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); hidden = true; setTimeout(() => location.reload(), 1500); });

function start() {
  last = performance.now() - 33;
  requestAnimationFrame(frame);
}

try {
  rig = await Rig.load(canvas.getContext('webgl2', { antialias: false, powerPreference: 'low-power' }), './');
  start();
} catch (e) {
  document.body.textContent = 'Аватар не смог нарисоваться: ' + e.message;
}
if (tauri) {
  const to = new tauri.Channel();
  to.onmessage = (m) => {
    if (m.m) mouse = m.m;
    if (m.view) view = VIEWS[m.view];
    if (m.v) life.say(m.v);
    if ('call' in m) life.talk.call(m.call);
    if ('u' in m) life.talk.user(m.u);
    if ('said' in m) life.talk.hear(m.said, m.z, m.end);
    if ('feel' in m) { life.talk.show(m.feel); call('shown', { hidden }); }   // подтверждение для того, кто прислал знак
    if ('hidden' in m && hidden !== m.hidden) { hidden = m.hidden; if (!hidden) start(); }
  };
  requestAnimationFrame(() => requestAnimationFrame(() => call('ready', { to })));   // окно показываем уже с рисунком
} else onmousemove = (e) => { mouse = [e.clientX, e.clientY]; };
