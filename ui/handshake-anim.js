// ui/handshake-anim.js: the animated story of the key exchange.
// It knows nothing about cryptography. app.js calls one function per scene, in order:
//
//   Bob makes two open padlocks (public keys), and keeps their private keys
//   the padlocks fly to Alice
//   Alice makes two secret keys (K₁, K₂) and locks a copy of each in a box (ciphertext)
//   the boxes fly to Bob, who opens them with his private keys
//   both mix their two keys into one
//
// Amber objects belong to X25519, violet ones to ML-KEM. An object moves because its
// position changes and style.css has a transition on it.

const stage = document.getElementById('stage');
const scene = document.getElementById('scene');
const steps = [...document.querySelectorAll('#steps li')];

export const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- Playback: pause and skip ----------

let paused = false;
let skipping = false;

// Like sleep, but it stops while paused and ends at once when skipping.
export async function wait(ms) {
  let left = ms;
  let last = performance.now();
  while (left > 0 && !skipping) {
    await sleep(40);
    const now = performance.now();
    if (!paused) left -= now - last;
    last = now;
  }
}

export function setPaused(on) {
  paused = on;
  for (const a of scene.getAnimations({ subtree: true })) on ? a.pause() : a.play();
}

export function skip() {
  setPaused(false);
  skipping = true;
  scene.classList.add('skip'); // no transitions: every object jumps to its place
}

// ---------- Objects ----------

const NAME = { classic: 'X25519', pq: 'ML-KEM' };
const ROW = { classic: 26, pq: 72 };       // height of each KEM's row, in % of the scene
const PRIVATE_ROW = { classic: 9, pq: 93 };  // keys kept by a person: above and below them
const HOME = { alice: 10, bob: 90 };       // where the people are, from the left
const DESK = { alice: 25, bob: 75 };       // where they put the objects they work on

let tokens = {}; // name -> element

function add(name, icon, look, { left, top, scale = 1 }, label = '') {
  const el = document.createElement('div');
  el.className = `token ${look}`;
  el.innerHTML = `<svg><use href="#i-${icon}"/></svg>`;
  el.append(label);
  Object.assign(el.style, { left: `${left}%`, top: `${top}%`, opacity: 0, scale: .3 });
  scene.append(el);
  el.offsetWidth; // makes the browser apply this first position, so that it can animate from it
  Object.assign(el.style, { opacity: 1, scale });
  tokens[name] = el;
}

function move(name, { left, top, scale }) {
  const el = tokens[name];
  if (left !== undefined) el.style.left = `${left}%`;
  if (top !== undefined) el.style.top = `${top}%`;
  if (scale !== undefined) el.style.scale = scale;
}

function vanish(name) {
  Object.assign(tokens[name].style, { opacity: 0, scale: .3 });
}

const both = fn => ['classic', 'pq'].forEach(fn);

// ---------- Scenes ----------

export function startStory() {
  paused = false;
  skipping = false;
  clearScene();
  stage.classList.remove('compact');
}

export function clearScene() {
  scene.querySelectorAll('.token').forEach(el => el.remove());
  tokens = {};
  scene.classList.remove('skip');
  showStep(0);
}

// The story is over: a smaller scene leaves room for the chat.
export function endStory() {
  stage.classList.add('compact');
  scene.classList.remove('skip');
}

export function showStep(n) {
  steps.forEach((li, i) => li.classList.toggle('on', i < n));
}

export async function makePadlocks() {
  both(k => {
    add(`padlock-${k}`, 'padlock', k, { left: DESK.bob, top: ROW[k] }, NAME[k]);
    add(`private-${k}`, 'key', k, { left: HOME.bob, top: PRIVATE_ROW[k], scale: .7 });
  });
}

export async function sendPadlocks() {
  both(k => move(`padlock-${k}`, { left: DESK.alice + 9 }));
  await wait(1900);
}

export async function lockKeys() {
  both(k => add(`alice-${k}`, 'key', k, { left: DESK.alice - 4, top: ROW[k] }));
  await wait(1500);
  both(k => {
    // A copy of the key goes to the padlock, and together they become a locked box
    add(`copy-${k}`, 'key', k, { left: DESK.alice - 4, top: ROW[k] });
    move(`copy-${k}`, { left: DESK.alice + 9, scale: .5 });
  });
  await wait(1500);
  both(k => {
    vanish(`copy-${k}`);
    vanish(`padlock-${k}`);
    add(`box-${k}`, 'box', k, { left: DESK.alice + 9, top: ROW[k] }, NAME[k]);
    move(`alice-${k}`, { left: HOME.alice, top: PRIVATE_ROW[k], scale: .7 }); // she keeps hers
  });
}

export async function sendBoxes() {
  both(k => move(`box-${k}`, { left: DESK.bob - 9 }));
  await wait(1900);
}

export async function openBoxes() {
  both(k => move(`private-${k}`, { left: DESK.bob - 9, top: ROW[k] }));
  await wait(1900);
  both(k => {
    vanish(`private-${k}`);
    vanish(`box-${k}`);
    add(`bob-${k}`, 'key', k, { left: DESK.bob, top: ROW[k] });
  });
}

export async function mixKeys() {
  both(k => {
    move(`alice-${k}`, { left: DESK.alice, top: 50, scale: 1 });
    move(`bob-${k}`, { left: DESK.bob, top: 50 });
  });
  await wait(1700);
  both(k => { vanish(`alice-${k}`); vanish(`bob-${k}`); });
  add('mixed-alice', 'mixed-key', 'mixed', { left: DESK.alice, top: 50 });
  add('mixed-bob', 'mixed-key', 'mixed', { left: DESK.bob, top: 50 });
}

// A chat message crosses the wire in its own locked box.
export async function flyMessage(from) {
  const to = from === 'alice' ? 'bob' : 'alice';
  const name = `message-${performance.now()}`;
  add(name, 'box', 'message', { left: DESK[from] + (from === 'alice' ? 6 : -6), top: 50 });
  move(name, { left: DESK[to] + (to === 'alice' ? 6 : -6) });
  const el = tokens[name];
  await sleep(900);
  el.remove();
  delete tokens[name];
}
