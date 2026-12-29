// ui/scheme-tour.js: the two animated explanations opened from the "Why two keys?" pop-up.
// These are drawings, not cryptography: points and errors are fixed examples, chosen because
// they are easy to see. The real schemes are in crypto.js and never pass through here.

import { sleep } from './handshake-anim.js';

const $ = id => document.getElementById(id);
const W = 360, H = 210; // size of the drawing, in SVG units
const calm = matchMedia('(prefers-reduced-motion: reduce)');

// ---------- Small drawing and animation tools ----------

let svg = null;
let run = 0; // number of the animation being played: a new one stops the old one

function draw(tag, attrs = {}, text = '') {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  el.textContent = text;
  svg.append(el);
  return el;
}
const move = (el, attrs) => { for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value); };
const line = (a, b, cls) => draw('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: cls });
const dot = (p, cls, r = 5) => draw('circle', { cx: p[0], cy: p[1], r, class: cls });
const label = (p, text, cls = '', dx = 9, dy = -8) => draw('text', { x: p[0] + dx, y: p[1] + dy, class: cls }, text);
const face = (who, x, y, size = 40) => draw('use', { href: `#face-${who}`, x, y, width: size, height: size });

const STOPPED = Symbol('stopped');

// Both end at once, by throwing STOPPED, when another step is opened
async function pause(ms, id) {
  await sleep(calm.matches ? 0 : ms);
  if (id !== run) throw STOPPED;
}
// Calls frame(t) with t going from 0 to 1
async function tween(ms, id, frame) {
  const start = performance.now();
  for (let t = 0; t < 1;) {
    t = calm.matches ? 1 : Math.min(1, (performance.now() - start) / ms);
    frame(t * t * (3 - 2 * t));
    await pause(16, id);
  }
}
const between = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const growLine = async (a, b, cls, ms, id) => {
  const el = line(a, a, cls);
  await tween(ms, id, t => { const [x2, y2] = between(a, b, t); move(el, { x2, y2 }); });
  return el;
};
const slide = (el, a, b, ms, id) => tween(ms, id, t => { const [cx, cy] = between(a, b, t); move(el, { cx, cy }); });

// ---------- X25519: points on a curve ----------

// The curve y² = x³ - 3.5x + 3.4 and the first six multiples of a point on it, worked out in advance
const onScreen = ([x, y]) => [150 + 52 * x, H / 2 - 18.5 * y];
const POINTS = [[3.2, 5], [1.02, 0.94], [-0.77, 2.37], [-2, -1.56], [0.39, -1.45], [1.67, -1.48]].map(onScreen);
const point = n => POINTS[n - 1];
const mirror = ([x, y]) => [x, H - y];

function drawCurve() {
  line([0, H / 2], [W, H / 2], 'axis');
  const top = [];
  for (let x = -2.4; x <= 3.5; x += 0.01) {
    const square = x ** 3 - 3.5 * x + 3.4;
    if (square >= 0) top.push(onScreen([x, Math.sqrt(square)]));
  }
  const path = [...top.toReversed(), ...top.map(mirror)].map(p => p.map(v => v.toFixed(1)).join(' ')).join('L');
  draw('path', { d: `M${path}`, class: 'curve' });
}
const LABEL_AT = { 1: [-17, 5], 4: [-17, 5], 5: [-6, 21], 6: [2, 21] }; // where the number of a point fits best
const numbered = (n, cls = 'plain') => [dot(point(n), cls), label(point(n), n, cls, ...(LABEL_AT[n] ?? []))];

// A jump from one point to another, drawn as an arc
async function hop(from, to, cls, id) {
  const [a, b] = [point(from), point(to)];
  const top = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 34];
  const ball = dot(a, cls, 7);
  await tween(1100, id, t => move(ball, {
    cx: (1 - t) ** 2 * a[0] + 2 * t * (1 - t) * top[0] + t * t * b[0],
    cy: (1 - t) ** 2 * a[1] + 2 * t * (1 - t) * top[1] + t * t * b[1],
  }));
  return ball;
}

const CLASSIC = {
  title: 'X25519: jumps on a curve',
  colour: 'c-classic',
  note: 'Simplified: the real curve uses huge whole numbers, so it looks like scattered dots.',
  steps: [
    {
      title: 'Jump along the curve',
      text: 'Everyone knows point 1. Draw a line through two points, see where it meets the curve again, then mirror it: that is the next point.',
      async play(id) {
        drawCurve();
        numbered(1);
        await pause(700, id);
        for (let n = 2; n <= 5; n++) {
          // To go from n-1 to n, add point 1. For n = 2 the line only touches the curve at 1.
          const meets = mirror(point(n));
          const ends = [point(1), point(n - 1), meets].sort((p, q) => p[0] - q[0]);
          const chord = await growLine(ends[2], ends[0], 'guide', 900, id);
          const hit = dot(meets, 'hollow', 4);
          await pause(300, id);
          const drop = await growLine(meets, point(n), 'guide', 600, id);
          numbered(n);
          await pause(600, id);
          [chord, hit, drop].forEach(el => el.remove());
        }
      },
    },
    {
      title: 'The secret is a number',
      text: 'Alice secretly picks 2, Bob picks 3. Each one sends only the point where they stop, never the number.',
      async play(id) {
        drawCurve();
        numbered(1);
        await pause(500, id);
        await hop(1, 2, 'alice', id);
        label(point(2), 'Alice: 2', 'alice', 10, -9);
        await pause(600, id);
        const ball = await hop(1, 2, 'bob', id);
        ball.remove();
        await hop(2, 3, 'bob', id);
        label(point(3), 'Bob: 3', 'bob', -16, -12);
      },
    },
    {
      title: 'Both reach the same point',
      text: 'Alice takes Bob’s point 2 times. Bob takes Alice’s point 3 times. Both end on point 6: that is the shared key.',
      async play(id) {
        drawCurve();
        dot(point(2), 'alice'); dot(point(3), 'bob');
        label(point(2), 'from Alice', 'alice', 10, -9); label(point(3), 'from Bob', 'bob', -20, -12);
        await pause(700, id);
        await hop(3, 6, 'alice', id);
        await pause(500, id);
        const first = await hop(2, 4, 'bob', id);
        first.remove();
        await hop(4, 6, 'bob', id);
        dot(point(6), 'shared', 8);
        label(point(6), '6: shared key', 'shared', 4, 25);
      },
    },
    {
      title: 'Eve cannot count the jumps',
      text: 'She sees both points, but not the numbers. Here she could try them all. In X25519 the number has about 76 digits, and no ordinary computer can find it.',
      async play(id) {
        drawCurve();
        numbered(1);
        dot(point(2), 'alice'); dot(point(3), 'bob');
        label(point(2), '?', 'alice', 9, -8); label(point(3), '?', 'bob', -4, -12);
        face('eve', 312, 88);
        for (let n = 1; n <= 6; n++) {
          const ring = draw('circle', { cx: point(n)[0], cy: point(n)[1], r: 11, class: 'guess' });
          await pause(480, id);
          ring.remove();
        }
        label([300, 82], 'How many jumps?', 'eve', -16, 0).setAttribute('text-anchor', 'middle');
      },
    },
    {
      title: 'A quantum computer could',
      text: 'Shor’s algorithm would find the numbers quickly on a big quantum computer. None exists yet, but messages recorded today could be opened then.',
      async play(id) {
        drawCurve();
        numbered(1);
        dot(point(2), 'alice'); dot(point(3), 'bob');
        const marks = [label(point(2), '?', 'alice', 9, -8), label(point(3), '?', 'bob', -4, -12)];
        face('eve', 312, 88);
        await pause(900, id);
        for (const [i, n] of [[0, 2], [1, 3]]) {
          const ring = draw('circle', { cx: point(n)[0], cy: point(n)[1], r: 60, class: 'guess' });
          await tween(900, id, t => move(ring, { r: 60 - 49 * t }));
          marks[i].textContent = n;
          marks[i].setAttribute('class', 'eve');
          await pause(400, id);
        }
        await hop(3, 6, 'eve', id);
        label(point(6), 'Eve has the key', 'eve', 4, 25);
      },
    },
  ],
};

// ---------- ML-KEM: points of a grid, and errors ----------

const ORIGIN = [92, 158], U = [42, -13], V = [6, -32];
const grid = (i, j) => [ORIGIN[0] + i * U[0] + j * V[0], ORIGIN[1] + i * U[1] + j * V[1]];
const SECRET = grid(3, 1);
const PUSHED = [SECRET[0] + 13, SECRET[1] + 10]; // the secret point plus a small error

function gridPoints() {
  const all = [];
  for (let i = -3; i <= 8; i++) for (let j = -5; j <= 8; j++) {
    const p = grid(i, j);
    if (p[0] > 6 && p[0] < W - 6 && p[1] > 6 && p[1] < H - 6) all.push(p);
  }
  return all.sort((p, q) => Math.hypot(p[0] - ORIGIN[0], p[1] - ORIGIN[1]) - Math.hypot(q[0] - ORIGIN[0], q[1] - ORIGIN[1]));
}
const drawGrid = () => gridPoints().forEach(p => dot(p, 'grid', 3.5));
const cross = p => draw('path', { d: `M${p[0] - 5} ${p[1] - 5}l10 10m0-10l-10 10`, class: 'cross' });

async function guesses(count, id) {
  const near = gridPoints().filter(p => Math.hypot(p[0] - PUSHED[0], p[1] - PUSHED[1]) < 75);
  for (let n = 0; n < count; n++) {
    const p = near[(n * 5 + 2) % near.length];
    const ring = draw('circle', { cx: p[0], cy: p[1], r: 11, class: 'guess' });
    await pause(420, id);
    ring.remove();
  }
}

// One error per bit, between -1 and 1. The slider stretches all of them.
const ERRORS = [0.12, -0.55, 0.31, 0.78, -0.2, 0.05, -0.93, 0.44, -0.35, 0.62, -0.08, 0.25, -0.7, 1, 0.18, -0.48, 0.36, -0.15, 0.85, -0.28, 0.52, -0.02, -0.62, 0.4];

const LATTICE = {
  title: 'ML-KEM-768: errors on a grid',
  colour: 'c-pq',
  note: 'Simplified: the real grid has more than a thousand dimensions, not two.',
  steps: [
    {
      title: 'Two arrows make a grid',
      text: 'Follow the arrows as many times as you like, forwards or backwards. The points you can reach form a lattice.',
      async play(id) {
        dot(ORIGIN, 'plain', 6);
        await growLine(ORIGIN, grid(1, 0), 'arrow', 700, id);
        await growLine(ORIGIN, grid(0, 1), 'arrow', 700, id);
        for (const p of gridPoints()) { dot(p, 'grid', 3.5); await pause(35, id); }
      },
    },
    {
      title: 'Hide the secret with an error',
      text: 'Bob picks a secret point, then pushes it slightly off the grid. He publishes only the new position.',
      async play(id) {
        drawGrid();
        await pause(500, id);
        const secret = dot(SECRET, 'bob', 7);
        const name = label(SECRET, 'secret', 'bob', -22, -14);
        await pause(1200, id);
        const moving = dot(SECRET, 'plain', 5);
        await slide(moving, SECRET, PUSHED, 1000, id);
        moving.remove();
        cross(PUSHED);
        label(PUSHED, 'public', '', 9, 17);
        await pause(1000, id);
        await tween(700, id, t => { move(secret, { opacity: 1 - t }); move(name, { opacity: 1 - t }); });
      },
    },
    {
      title: 'Which point was it?',
      text: 'In this drawing you can see the nearest point. In ML-KEM-768 the secret is made of 768 numbers, and nobody knows a fast way to find them.',
      async play(id) {
        drawGrid();
        cross(PUSHED);
        face('eve', 312, 88);
        await guesses(9, id);
        label([318, 82], 'Which one?', 'eve', 0, 0).setAttribute('text-anchor', 'middle');
      },
    },
    {
      title: 'Bob can still read it',
      text: 'Alice sends each bit as a place on a circle: 0 at the top, 1 at the bottom. Bob’s private key removes almost all the error, and he takes the nearest side. Move the slider to change the error.',
      slider: true,
      async play() { drawCircle(Number($('tour-error').value)); },
    },
    {
      title: 'Quantum computers do not help',
      text: 'Shor’s algorithm does not work on this problem, and no fast quantum method is known. This is not a proof: it is the result of years of attempts.',
      async play(id) {
        drawGrid();
        cross(PUSHED);
        face('eve', 312, 88);
        await guesses(12, id);
        label([318, 82], 'Still no key', 'eve', 0, 0).setAttribute('text-anchor', 'middle');
      },
    },
  ],
};

// The circle of the slider step. error: 0 to 100.
function drawCircle(error) {
  svg.replaceChildren();
  const centre = [W / 2, H / 2];
  draw('circle', { cx: centre[0], cy: centre[1], r: 62, class: 'ring' });
  line([centre[0] - 100, centre[1]], [centre[0] + 100, centre[1]], 'guide');
  label([centre[0], 18], 'Bob reads 0', '', 0, 0).setAttribute('text-anchor', 'middle');
  label([centre[0], H - 8], 'Bob reads 1', '', 0, 0).setAttribute('text-anchor', 'middle');
  let wrong = 0;
  ERRORS.forEach((e, i) => {
    const bit = i % 2;
    const off = e * error * 1.6; // degrees away from the right place
    const misread = Math.abs(off) > 90;
    if (misread) wrong++;
    const angle = (bit * 180 + off - 90) * Math.PI / 180;
    const r = 51 + (i * 7) % 22;
    dot([centre[0] + r * Math.cos(angle), centre[1] + r * Math.sin(angle)], misread ? 'eve' : bit ? 'one' : 'zero', 4.5);
  });
  $('tour-result').textContent =
    wrong ? `Too much error: Bob misreads ${wrong} of ${ERRORS.length} bits.`
    : error < 12 ? 'Too little error: Bob reads everything, but Eve can find the secret.'
    : `A good amount: Bob reads all ${ERRORS.length} bits, and the secret stays hidden.`;
}

// ---------- The dialog ----------

let tour = null;
let step = 0;

async function showStep(n) {
  step = n;
  const { title, text, slider, play } = tour.steps[n];
  $('tour-step').textContent = title;
  $('tour-text').textContent = text;
  $('tour-slider').hidden = !slider;
  $('tour-replay').hidden = Boolean(slider);
  $('tour-back').disabled = n === 0;
  $('tour-next').textContent = n === tour.steps.length - 1 ? 'Done' : 'Next';
  $('tour-count').textContent = `${n + 1} of ${tour.steps.length}`;
  svg.replaceChildren();
  const id = ++run;
  try { await play(id); } catch (e) { if (e !== STOPPED) throw e; }
}

function openTour(which) {
  tour = which;
  $('tour-title').textContent = tour.title;
  $('tour-title').className = tour.colour;
  $('tour-note').textContent = tour.note;
  svg.setAttribute('class', `tour-drawing ${tour.colour}`);
  $('tour').showModal();
  showStep(0);
  $('tour-next').focus();
}

export function setupTours() {
  svg = $('tour-svg');
  $('open-classic').addEventListener('click', () => openTour(CLASSIC));
  $('open-pq').addEventListener('click', () => openTour(LATTICE));
  $('tour-back').addEventListener('click', () => {
    showStep(step - 1);
    if (step === 0) $('tour-next').focus(); // Back is now disabled
  });
  $('tour-next').addEventListener('click', () => {
    if (step < tour.steps.length - 1) showStep(step + 1); else $('tour').close();
  });
  $('tour-replay').addEventListener('click', () => showStep(step));
  $('tour-error').addEventListener('input', e => drawCircle(Number(e.target.value)));
  $('tour').addEventListener('close', () => { run++; }); // stops the animation
}
