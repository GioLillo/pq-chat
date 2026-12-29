// app.js: the "face" of PQ Chat. Tells the story of the handshake and wires
// the chat, the attacks and the Inspector to crypto.js.
// You don't need to change it for phases 1-3.

import * as story from './ui/handshake-anim.js';
import { clearCapture, capture, captureLocal, exportCapture } from './ui/inspector.js';
import { checked } from './ui/check-crypto.js';
import { createLane } from './ui/attack-lab.js';
import { setupTours } from './ui/scheme-tour.js';
import { clearStream, addToStream } from './ui/stream.js';

const $ = id => document.getElementById(id);

// C holds the crypto functions: crypto.js normally, mock.js only with ?mock=1.
// It is loaded at startup (bottom of this file) with a dynamic import, so that a CDN
// failure can be shown in the page. A static import would stop this whole file.
const MOCK = new URLSearchParams(location.search).get('mock') === '1';
let C = null;
let attacks = null;   // attacks.js, or the fake ones from mock.js
let session = null; // { K, mode } after the handshake

// ---------- Messages for the user (hints and errors) ----------

// kind: 'todo' | 'err'
function showMessage(kind, title, detail = '') {
  $('message').className = `message ${kind}`;
  $('message-title').textContent = title; // inserted as text, never parsed as HTML
  $('message-detail').textContent = detail;
  $('message').hidden = false;
}
const hideMessage = () => { $('message').hidden = true; };

// Scroll only the panel itself. (scrollIntoView would also move the whole page.)
function scrollToEnd(box) {
  box.scrollTop = box.scrollHeight;
}

// ---------- Chat ----------

const ICON = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;

// Adds a message to the chat of `owner`, and returns it; `from` is its author.
// The ticks on the author's side light up when the other side has decrypted it.
function bubble(owner, from, text) {
  const d = document.createElement('div');
  d.className = `bubble ${from} ${owner === from ? 'me' : 'them'}`;
  d.textContent = text;
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const meta = document.createElement('div');
  meta.className = 'bubble-meta';
  meta.innerHTML = time + (owner === from ? ICON('ticks') : '');
  d.append(meta);
  $(`${owner}-msgs`).append(d);
  scrollToEnd($(`${owner}-msgs`));
  return d;
}

// A centred line in both chats, e.g. when a new session starts.
function notice(text) {
  for (const who of ['alice', 'bob']) {
    if ($(`${who}-msgs`).lastChild?.className === 'notice') continue; // several keys in a row: one line is enough
    const d = document.createElement('div');
    d.className = 'notice';
    d.innerHTML = ICON('check');
    d.append(text);
    $(`${who}-msgs`).append(d);
    scrollToEnd($(`${who}-msgs`));
  }
}

// ---------- The scene and its text ----------

const COMBINER_NAME = { xor: 'XOR', hash: 'keys-only hash', bind: 'ciphertext-binding' };
const COMBINER_FORMULA = { xor: 'K₁ ⊕ K₂', hash: 'H(K₁ ‖ K₂)', bind: 'H(label ‖ K₁ ‖ K₂ ‖ ct₁ ‖ ct₂)' };
// What the page says about the chosen combiner, in one sentence
const COMBINER_TEXT = {
  bind: 'Mixes the two keys and the two locked boxes. If Eve changes a box, the key changes too.',
  xor: 'Just adds the two keys together. If one scheme breaks, the sum can be taken apart.',
  hash: 'Mixes the two keys, but ignores the boxes. A changed box can go unnoticed.',
};
const selectedMode = () => document.querySelector('input[name="combiner"]:checked').value;

// state: 'idle' | 'running' | 'secure' (style.css draws the wire accordingly)
// tech is the small line with the real names, for readers who know the subject.
function setStage(state, title, detail = '', tech = '') {
  $('stage').dataset.state = state;
  $('stage-title').textContent = title;
  $('stage-detail').textContent = detail;
  $('stage-tech').textContent = tech;
}
const eveSays = text => { $('eve-says').textContent = text; };

function showIntro() {
  setStage('idle', 'Alice and Bob need the same secret key',
    'But Eve reads everything they send each other. How can they do it?');
  eveSays('Eve is listening');
}

// While the story plays, Pause and Skip take the place of the main button.
function showPlayback(on) {
  const hadFocus = $('stage').querySelector('.controls').contains(document.activeElement);
  $('btn-handshake').hidden = on;
  $('btn-pause').hidden = $('btn-skip').hidden = !on;
  $('btn-pause').textContent = 'Pause';
  if (hadFocus) $(on ? 'btn-pause' : 'btn-handshake').focus({ preventScroll: true });
}

$('btn-pause').addEventListener('click', () => {
  const pause = $('btn-pause').textContent === 'Pause';
  story.setPaused(pause);
  $('btn-pause').textContent = pause ? 'Resume' : 'Pause';
});
$('btn-skip').addEventListener('click', () => story.skip());

// ---------- Tabs ----------

const tabs = [...document.querySelectorAll('#tabs [role="tab"]')];

function selectTab(tab) {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute('aria-selected', on);
    t.tabIndex = on ? 0 : -1; // Tab enters the bar once, arrows move inside it
    $(t.getAttribute('aria-controls')).hidden = !on;
  }
}

$('tabs').addEventListener('click', e => {
  const tab = e.target.closest('[role="tab"]');
  if (tab) selectTab(tab);
});
$('tabs').addEventListener('keydown', e => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const next = tabs[(tabs.indexOf(document.activeElement) + step + tabs.length) % tabs.length];
  selectTab(next);
  next.focus();
});

// ---------- Errors ----------

// Which phase of the project each function belongs to.
const PHASE = {
  makeOracle: '5', attackXor: '5', attackHash: '5', // these three are in attacks.js
  pqKeygen: '1a', pqEncaps: '1a', pqDecaps: '1a',
  classicKeygen: '1b', classicEncaps: '1b', classicDecaps: '1b',
  combine: '2',
  demEncrypt: '3', demDecrypt: '3',
};

// Unfinished functions throw "TODO: name": show a friendly next step, not a crash.
function showError(err) {
  const name = /^TODO: (\w+)/.exec(err.message)?.[1];
  if (name) {
    const phase = PHASE[name] ? `Phase ${PHASE[name]}: ` : '';
    showMessage('todo', `${phase}implement ${name} in ${PHASE[name] === '5' ? 'attacks.js' : 'crypto.js'}`, 'The TODO comments above the function describe what it must return.');
  } else {
    showMessage('err', 'Error:', err.message);
    console.error(err);
  }
}

// ---------- Handshake (phases 1-2) ----------

const READ_MS = 3000; // time to read the text of a scene
const MIX_TEXT = {
  bind: 'If one kind of padlock is ever broken, the other still protects them.',
  xor: 'This combiner is weak on purpose: see the attacks below.',
  hash: 'This combiner is weak on purpose: see the attacks below.',
};

async function handshake() {
  clearCapture();
  clearStream();
  hideMessage();
  session = null; // the old key is gone: no chat until the new one is ready
  enableChat(false);
  $('combiners').disabled = true;
  story.startStory();
  showPlayback(true);
  eveSays('Eve is listening');
  const mode = selectedMode();
  let n = 0;
  // Shows the text of the next scene
  const scene = (title, detail, tech) => {
    story.showStep(++n);
    setStage('running', title, detail, tech);
  };
  try {
    // 1) Bob generates both key pairs and publishes the public keys
    //    (ML-KEM first, so that the TODO hints follow the order of the phases)
    const bobPQ = C.pqKeygen();
    const bobClassic = C.classicKeygen();
    capture({
      src: 'Bob', dst: 'Alice', type: 'KeyShare', title: 'Key Share', info: 'KeyShare: pk₁, pk₂',
      parts: [
        { name: 'X25519 public key (pk₁)', bytes: bobClassic.pk, kem: 'classic' },
        { name: 'ML-KEM-768 public key (pk₂)', bytes: bobPQ.pk, kem: 'pq' },
      ],
    });
    scene('Bob makes two padlocks', 'Only he has the keys that open them.', 'KeyGen: X25519 and ML-KEM-768');
    await story.makePadlocks();
    await story.wait(READ_MS);
    scene('He sends the open padlocks to Alice', 'Eve sees them too, but a padlock only helps to lock things.',
      `Public keys: pk₁ ${bobClassic.pk.length} bytes, pk₂ ${bobPQ.pk.length} bytes`);
    eveSays('Two open padlocks…');
    await story.sendPadlocks();
    await story.wait(READ_MS / 2);

    // 2) Alice encapsulates under both
    const a2 = C.pqEncaps(bobPQ.pk);
    const a1 = C.classicEncaps(bobClassic.pk);
    capture({
      src: 'Alice', dst: 'Bob', type: 'Encaps', title: 'Encapsulation', info: 'Encaps: ct₁, ct₂',
      parts: [
        { name: 'X25519 ciphertext (ct₁)', bytes: a1.ct, kem: 'classic' },
        { name: 'ML-KEM-768 ciphertext (ct₂)', bytes: a2.ct, kem: 'pq' },
      ],
    });
    scene('Alice makes two secret keys', 'She locks a copy of each one in a box, using Bob’s padlocks.', 'Encaps: (K₁, ct₁) and (K₂, ct₂)');
    await story.lockKeys();
    await story.wait(READ_MS / 2);
    scene('The locked boxes travel to Bob', 'Eve can copy them, but she cannot open them.',
      `Ciphertexts: ct₁ ${a1.ct.length} bytes, ct₂ ${a2.ct.length} bytes`);
    eveSays('Locked boxes. No key!');
    await story.sendBoxes();
    await story.wait(READ_MS / 2);

    // 3) Bob decapsulates
    const K2bob = C.pqDecaps(bobPQ.sk, a2.ct);
    const K1bob = C.classicDecaps(bobClassic.sk, a1.ct);

    scene('Bob opens both boxes', 'Now he has the same two secret keys as Alice.', 'Decaps: K₁ and K₂');
    await story.openBoxes();
    await story.wait(READ_MS / 2);

    // 4) Both combine
    const Kalice = C.combine(mode, a1.K, a2.K, a1.ct, a2.ct);
    const Kbob = C.combine(mode, K1bob, K2bob, a1.ct, a2.ct);
    if (!C.equal(Kalice, Kbob)) throw new Error('Alice and Bob have different keys!');
    captureLocal({
      src: 'Local', dst: '–', proto: 'PQHS', type: 'KeyDerived', title: 'Key Derived', info: `KeyDerived: ${COMBINER_NAME[mode]}`,
      rows: [`Combiner: ${COMBINER_NAME[mode]} (${mode})`, `Session key K, first 8 bytes: ${C.toHex(Kalice, 8)}`],
    });

    scene('They mix the two keys into one', MIX_TEXT[mode],
      `K = ${COMBINER_FORMULA[mode]}`);
    await story.mixKeys();
    await story.wait(READ_MS);

    session = { K: Kalice, mode };
      enableChat(true);
    story.endStory();
    setStage('secure', 'Alice and Bob share a secret key', 'It never crossed the wire. Now it can encrypt their messages.', `Combiner: ${COMBINER_NAME[mode]}`);
    eveSays('Eve has no key');
    notice('New shared key');
    $('btn-handshake').textContent = 'Make a new key';
  } catch (e) {
    session = null;
    enableChat(false);
    story.clearScene();
    setStage('idle', 'The key exchange stopped', 'The message below says why.');
    eveSays('Eve is listening');
    showError(e);
  } finally {
    $('combiners').disabled = false;
    showPlayback(false);
  }
}

// ---------- Messages (phase 3) ----------

const GCM_TAG = 16; // AES-GCM appends a 16-byte tag to the ciphertext

async function send(from, to) {
  const input = $(`${from}-input`);
  const text = input.value.trim();
  if (!text || !session) return;
  const current = session; // a new handshake may replace the session while we wait
  try {
    const packet = await C.demEncrypt(current.K, text);
    if (session !== current) return;
    input.value = ''; // only now: if encryption fails, the text is not lost
    const sent = bubble(from, from, text);
    const [src, dst] = from === 'alice' ? ['Alice', 'Bob'] : ['Bob', 'Alice'];
    const captured = capture({
      src, dst, type: 'Message', title: 'Encrypted Message', info: 'Message: iv, ciphertext‖tag (AES-256-GCM)',
      parts: [
        { name: 'IV', bytes: packet.iv },
        { name: 'Ciphertext‖tag', bytes: packet.c, split: packet.c?.length >= GCM_TAG ? [
          { name: 'Ciphertext', bytes: packet.c.length - GCM_TAG },
          { name: 'Authentication tag', bytes: GCM_TAG },
        ] : undefined },
      ],
    });
    addToStream(captured, packet.c);
    await story.flyMessage(from);
    const received = await C.demDecrypt(current.K, packet);
    bubble(to, from, received);
    sent.classList.add('read');
    hideMessage();
  } catch (e) {
    showError(e);
  }
}

function enableChat(on) {
  $('chat').classList.toggle('locked', !on);
  for (const who of ['alice', 'bob']) {
    $(`${who}-input`).disabled = !on;
    $(`${who}-form`).querySelector('button').disabled = !on;
  }
}

// ---------- Attacks (phase 5) ----------
// The logic is in attacks.js, the picture in ui/attack-lab.js. Every run plays the same
// attack against two combiners at once: the weak one it was made for, and the safe one.
// Each lane makes a key of its own, so the chat is not touched.

const ATTACKS = {
  attackXor: {
    label: 'Attack A', weak: 'xor', needsSk1: true,
    working: 'The amber half is no secret to her. Is the rest enough?',
    broken: 'XOR just adds the two keys, so Bob’s answers let her take the sum apart.',
    held: 'The boxes are mixed in too, so Bob’s answers tell her nothing about this key.',
  },
  attackHash: {
    label: 'Attack B', weak: 'hash', needsSk1: false,
    working: 'Did the combiner notice that the box was changed?',
    broken: 'The combiner never looked at the box: a changed one gives the same key.',
    held: 'The combiner looks at the box too: change it, and a different key comes out.',
  },
};
const selectedAttack = () => document.querySelector('input[name="attack"]:checked').value;
let lanes = []; // [{ mode, lane }]

// A function counts as missing while its code still contains the TODO throw line.
const isMissing = name => /^\s*throw new Error\(['"`]TODO/m.test(attacks[name]);

function showAttack() {
  const name = selectedAttack();
  const { weak, needsSk1 } = ATTACKS[name];
  lanes = [weak, 'bind'].map(mode => ({ mode, lane: createLane(mode, { eveOpensAmber: needsSk1 }) }));
  $('lanes').replaceChildren(...lanes.map(({ lane }) => lane.el));
  const missing = ['makeOracle', name].filter(isMissing);
  for (const { lane } of lanes) {
    if (missing.length) lane.note('Coming soon', `Missing in attacks.js: ${missing.join(', ')}`);
  }
  $('btn-attack').disabled = missing.length > 0;
}

// The same steps as the handshake, without the story: used to make a key to attack.
function makeTarget(mode) {
  const bobPQ = C.pqKeygen(), bobClassic = C.classicKeygen();
  const a2 = C.pqEncaps(bobPQ.pk), a1 = C.classicEncaps(bobClassic.pk);
  return { K: C.combine(mode, a1.K, a2.K, a1.ct, a2.ct), mode, bobClassic, bobPQ, a1, a2 };
}

async function runAttack() {
  const name = selectedAttack();
  const inputs = [$('btn-attack'), ...document.querySelectorAll('input[name="attack"]')];
  inputs.forEach(el => { el.disabled = true; });
  await Promise.all(lanes.map(({ mode, lane }) => attackLane(name, mode, lane)));
  inputs.forEach(el => { el.disabled = false; });
  $('btn-attack').textContent = 'Run it again';
  if (document.activeElement === document.body) $('btn-attack').focus({ preventScroll: true });
}

async function attackLane(name, mode, lane) {
  const { label, needsSk1, weak, working, broken, held } = ATTACKS[name];
  const about = `${label} on ${COMBINER_NAME[mode]}`;
  try {
    lane.reset();
    const { K, bobClassic, bobPQ, a1, a2 } = makeTarget(mode);
    await lane.start(K);

    // Everything is passed as a copy: attack code may modify bytes in place
    const copy = bytes => bytes.slice();
    const challenge = () => ({ ct1: copy(a1.ct), ct2: copy(a2.ct) });
    const eve = { mode, pk1: copy(bobClassic.pk), pk2: copy(bobPQ.pk), ...challenge() };
    if (needsSk1) eve.sk1 = copy(bobClassic.sk);

    const answer = attacks.makeOracle({ mode, sk1: copy(bobClassic.sk), sk2: copy(bobPQ.sk) }, challenge());
    let queries = 0;
    // Eve gets the oracle through this wrapper, which shows each query and answer
    const oracle = async (ct1, ct2) => {
      const n = ++queries;
      capture({
        src: 'Eve', dst: 'Bob', type: 'OracleQuery', title: 'Query', info: `${about}, query ${n}: ct₁, ct₂`,
        parts: [
          { name: 'X25519 ciphertext (ct₁)', bytes: ct1, kem: 'classic' },
          { name: 'ML-KEM-768 ciphertext (ct₂)', bytes: ct2, kem: 'pq' },
        ],
      });
      await lane.query();
      const key = await answer(copy(ct1), copy(ct2));
      capture({
        src: 'Bob', dst: 'Eve', type: 'OracleAnswer', title: key === null ? 'Refused' : 'Answer',
        info: `${about}, answer ${n}: ${key === null ? 'refused' : 'K for that query'}`,
        parts: key === null ? [] : [{ name: 'Key', bytes: key }],
      });
      await lane.answer(key === null);
      return key;
    };

    const guess = await attacks[name](eve, oracle);
    if (guess !== null && !(guess instanceof Uint8Array)) {
      throw new Error(`${name} must return a Uint8Array or null.`);
    }
    const recovered = guess !== null && C.equal(guess, K);
    // The explanations describe the expected results. Anything else gets a neutral sentence.
    const expected = recovered === (mode === weak);
    const why = expected ? (recovered ? broken : held) : guess === null ? 'She gave up without a guess.'
      : recovered ? 'Her guess is the shared key.' : 'Her guess is not the shared key.';
    await lane.verdict(K, guess, recovered, working, `${why}${MOCK ? ' (Simulated)' : ''}`);
  } catch (e) {
    lane.stopped(e.message); // an error in the code is not a failed attack
    console.error(e);
  }
}

$('btn-attack').addEventListener('click', runAttack);
document.querySelectorAll('input[name="attack"]').forEach(el => el.addEventListener('change', showAttack));

// ---------- Startup ----------

$('btn-handshake').addEventListener('click', handshake);
$('alice-form').addEventListener('submit', e => { e.preventDefault(); send('alice', 'bob'); });
$('bob-form').addEventListener('submit', e => { e.preventDefault(); send('bob', 'alice'); });
// Downloads the captured packets as a JSON file
$('btn-export').addEventListener('click', () => {
  const capture = {
    application: 'PQ Chat',
    exportedAt: new Date().toISOString(),
    mock: MOCK, // true: random bytes, no real cryptography
    packets: exportCapture(),
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(capture, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = MOCK ? 'pq-chat-capture-mock.json' : 'pq-chat-capture.json';
  link.click();
  URL.revokeObjectURL(url);
});
// Expanded, the dock fills the whole screen. The browser may refuse full screen (iPhones do):
// the dock then fills the window. The whole page goes full screen, so the "i" dialogs still work.
function expandDock(on) {
  document.body.classList.toggle('dock-expanded', on);
  $('btn-expand').setAttribute('aria-pressed', on);
  $('btn-expand').textContent = on ? 'Collapse' : 'Expand';
  if (on) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen();
}
$('btn-expand').addEventListener('click', () => expandDock(!document.body.classList.contains('dock-expanded')));
// In full screen the browser handles Esc itself, and only tells us afterwards
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) expandDock(false); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !document.querySelector('dialog[open]')) expandDock(false);
});

setupTours(); // the animated explanations inside "Why two keys?"

// The small "i" buttons. Esc and "Got it" close a dialog by themselves; here, a click outside.
for (const button of document.querySelectorAll('[data-dialog]')) {
  button.addEventListener('click', () => $(button.dataset.dialog).showModal());
}
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', e => {
    const box = dialog.getBoundingClientRect();
    const inside = e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
    if (e.target === dialog && !inside) dialog.close();
  });
}

function explainCombiner() {
  const formula = document.createElement('code');
  formula.textContent = COMBINER_FORMULA[selectedMode()].replaceAll(' ‖ ', '‖');
  $('combiner-detail').replaceChildren(COMBINER_TEXT[selectedMode()], formula);
}

$('combiners').addEventListener('change', () => {
  explainCombiner();
  // The current key keeps the combiner it was made with
  if (session) $('stage-tech').textContent = selectedMode() === session.mode
    ? `Combiner: ${COMBINER_NAME[session.mode]}`
    : `This key still uses ${COMBINER_NAME[session.mode]}. Make a new key to switch.`;
});

explainCombiner();
showIntro();
$('mock-banner').hidden = !MOCK;

// Loads a module, or returns null and explains the problem in the message bar.
async function load(file) {
  try {
    return await import(file);
  } catch (e) {
    console.error(e);
    showMessage('err', `${file.slice(2)} could not be loaded.`, e instanceof SyntaxError
      ? `Syntax error: ${e.message}. The browser console (F12) shows the line.`
      : 'Check your connection (the libraries come from a CDN) and the browser console (F12).');
    return null;
  }
}

const cryptoModule = await load(MOCK ? './mock.js' : './crypto.js');
if (cryptoModule) {
  C = checked(cryptoModule);
  if (!C.librariesLoaded) showMessage('err', 'The libraries are incomplete.', 'Check the imports at the top of crypto.js.');
  attacks = MOCK ? C.mockAttacks : await load('./attacks.js');
}
$('btn-handshake').disabled = !C?.librariesLoaded;
if (C && attacks) showAttack();
